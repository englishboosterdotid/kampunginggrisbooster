/**
 * Midtrans integration (Snap — hosted payment page).
 *
 * Snap is used instead of Core API / VT-Direct on purpose: the customer types
 * card details on Midtrans' page, so no PAN ever reaches this server and the
 * project stays out of PCI-DSS scope.
 *
 * Two things in here are security-critical and easy to get wrong:
 *
 * 1. `signature_key` verification. Midtrans hashes the **raw string** values of
 *    `order_id + status_code + gross_amount + ServerKey` with SHA-512. If any
 *    value is normalised (e.g. "195000.00" parsed to a float and re-stringified
 *    as "195000"), the hash will not match and every notification is rejected.
 *
 * 2. Idempotency. Midtrans retries a notification up to 5 times (2 min, 10 min,
 *    30 min, 90 min, 210 min), so the same event arrives repeatedly. Handlers
 *    must update in place, never append or double-count.
 */

export type MidtransEnv = {
  midtrans_server_key?: string;
  midtrans_client_key?: string;
  midtrans_is_production?: string;
  MIDTRANS_SERVER_KEY?: string;
  MIDTRANS_CLIENT_KEY?: string;
  MIDTRANS_IS_PRODUCTION?: string;
};

/** Resolved, validated config. */
export type MidtransConfig = {
  serverKey: string;
  clientKey: string;
  isProduction: boolean;
  configured: boolean;
  /** Diagnostik aman untuk admin/health: hanya boolean, bukan nilai key. */
  serverKeyPresent: boolean;
  clientKeyPresent: boolean;
  placeholder: boolean;
  /** Snap.js script URL for the current environment. */
  snapJsUrl: string;
  /** Snap API base for the current environment. */
  apiBase: string;
};

export function midtransConfig(env: MidtransEnv): MidtransConfig {
  const serverKey = (env.midtrans_server_key || env.MIDTRANS_SERVER_KEY || '').trim();
  const clientKey = (env.midtrans_client_key || env.MIDTRANS_CLIENT_KEY || '').trim();
  const productionRaw = (env.midtrans_is_production || env.MIDTRANS_IS_PRODUCTION || '0').trim().toLowerCase();
  const isProduction = productionRaw === '1' || productionRaw === 'true' || productionRaw === 'production';

  // Placeholders are treated as "not configured" so the UI does not show a
  // false green badge, matching how ImageKit credentials are handled.
  const looksPlaceholder = /x{8,}/i.test(serverKey) || /your[_-]?midtrans/i.test(serverKey);

  return {
    serverKey,
    clientKey,
    isProduction,
    configured: Boolean(serverKey && clientKey) && !looksPlaceholder,
    serverKeyPresent: Boolean(serverKey),
    clientKeyPresent: Boolean(clientKey),
    placeholder: looksPlaceholder,
    snapJsUrl: isProduction
      ? 'https://app.midtrans.com/snap/snap.js'
      : 'https://app.sandbox.midtrans.com/snap/snap.js',
    apiBase: isProduction
      ? 'https://app.midtrans.com/snap/v1'
      : 'https://app.sandbox.midtrans.com/snap/v1',
  };
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * SHA-512 of the concatenation, lowercase hex.
 * Order and lack of separators are both mandatory.
 */
export async function signatureKey(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  serverKey: string,
): Promise<string> {
  const input = `${orderId}${statusCode}${grossAmount}${serverKey}`;
  const digest = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(input));
  return toHex(digest);
}

/** Length-independent constant-time comparison. */
export function timingSafeEqual(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/* ------------------------------------------------------------------ */
/* Notification payload                                                */
/* ------------------------------------------------------------------ */

export type MidtransNotification = {
  order_id: string;
  status_code: string;
  /** Keep as the raw string — do not coerce to number. */
  gross_amount: string;
  signature_key: string;
  transaction_status: string;
  fraud_status?: string;
  transaction_id?: string;
  payment_type?: string;
  status_message?: string;
  transaction_time?: string;
  settlement_time?: string;
  currency?: string;
};

/**
 * Whether a verified notification means "money received".
 *
 * Per Midtrans: success = `settlement`, or `capture` for card payments, AND
 * `fraud_status` must be `accept` when the field is present (some low-risk
 * methods omit it entirely).
 */
export function isPaid(n: MidtransNotification): boolean {
  const okStatus = n.transaction_status === 'settlement' || n.transaction_status === 'capture';
  if (!okStatus) return false;
  if (n.fraud_status && n.fraud_status !== 'accept') return false;
  return true;
}

/** Maps a Midtrans notification to our internal payment status. */
export function mapStatus(n: MidtransNotification): 'pending' | 'paid' | 'failed' | 'expired' | 'refunded' {
  if (isPaid(n)) return 'paid';

  switch (n.transaction_status) {
    case 'pending':
    case 'authorize':
    case 'capture':
      // Capture yang belum paid berarti fraud challenge/review.
      return n.fraud_status === 'deny' ? 'failed' : 'pending';
    case 'expire':
      return 'expired';
    case 'refund':
    case 'partial_refund':
    case 'chargeback':
    case 'partial_chargeback':
      return 'refunded';
    // deny | cancel | failure
    default:
      return 'failed';
  }
}

/**
 * Verifies a notification body.
 *
 * Returns the parsed payload only when the signature matches. A caller must
 * never update a payment record based on an unverified body.
 */
export async function verifyNotification(
  raw: string,
  serverKey: string,
): Promise<{ ok: true; data: MidtransNotification } | { ok: false; reason: string }> {
  let data: MidtransNotification;

  try {
    data = JSON.parse(raw) as MidtransNotification;
  } catch {
    return { ok: false, reason: 'Body bukan JSON.' };
  }

  const required = ['order_id', 'status_code', 'gross_amount', 'signature_key'] as const;
  for (const field of required) {
    if (typeof data[field] !== 'string' || !data[field]) {
      return { ok: false, reason: `Field ${field} tidak ada.` };
    }
  }

  if (!serverKey) {
    return { ok: false, reason: 'Server key belum dikonfigurasi.' };
  }

  const expected = await signatureKey(
    data.order_id,
    data.status_code,
    data.gross_amount,
    serverKey,
  );

  if (!timingSafeEqual(expected, data.signature_key)) {
    return { ok: false, reason: 'Signature tidak cocok.' };
  }

  return { ok: true, data };
}

/* ------------------------------------------------------------------ */
/* Snap transaction creation                                           */
/* ------------------------------------------------------------------ */

export type SnapItem = {
  id: string;
  name: string;
  price: number;
  quantity: number;
};

export type CreateSnapInput = {
  orderId: string;
  grossAmount: number;
  items: SnapItem[];
  customer: { name: string; email?: string; phone?: string };
  finishUrl?: string;
  /** Per-transaction webhook URL (Midtrans X-Override-Notification). */
  notificationUrl?: string;
  expiryMinutes?: number;
};

/**
 * Creates a Snap transaction and returns the token + redirect URL.
 *
 * The sum of `items[].price * quantity` MUST equal `grossAmount`, otherwise
 * Midtrans rejects the request with a 4xx. That is asserted here rather than
 * trusted, because a mismatch produces a confusing failure at checkout.
 */
export async function createSnapTransaction(
  config: MidtransConfig,
  input: CreateSnapInput,
): Promise<{ ok: true; token: string; redirectUrl: string } | { ok: false; error: string }> {
  if (!config.configured) {
    return { ok: false, error: 'Pembayaran online belum tersedia. Silakan transfer manual dan unggah bukti pembayaran.' };
  }

  const itemSum = input.items.reduce((acc, i) => acc + i.price * i.quantity, 0);
  if (itemSum !== input.grossAmount) {
    return {
      ok: false,
      error: 'Pembayaran online belum bisa dibuat. Silakan transfer manual dan unggah bukti pembayaran.',
    };
  }

  const auth = btoa(`${config.serverKey}:`);

  // A shared Midtrans account has one dashboard notification URL. Overriding
  // it per transaction keeps this app's webhook separate from other apps.
  const notificationUrl = input.notificationUrl?.trim();
  const isLocal = notificationUrl
    ? ['localhost', '127.0.0.1'].includes(new URL(notificationUrl).hostname)
    : true;

  const body: Record<string, unknown> = {
    transaction_details: {
      order_id: input.orderId,
      gross_amount: input.grossAmount,
    },
    item_details: input.items,
    customer_details: {
      first_name: input.customer.name.slice(0, 50),
      email: input.customer.email || undefined,
      phone: input.customer.phone || undefined,
    },
    credit_card: { secure: true },
  };

  if (input.finishUrl) {
    body.callbacks = { finish: input.finishUrl };
  }

  if (input.expiryMinutes) {
    body.expiry = { unit: 'minutes', duration: input.expiryMinutes };
  }

  try {
    const res = await fetch(`${config.apiBase}/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Basic ${auth}`,
        ...(notificationUrl && !isLocal
          ? { 'X-Override-Notification': notificationUrl }
          : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });

    const json = (await res.json().catch(() => ({}))) as {
      token?: string;
      redirect_url?: string;
      error_messages?: string[];
    };

    if (!res.ok || !json.token) {
      return {
        ok: false,
        error: 'Pembayaran online belum bisa dibuat. Silakan coba lagi atau transfer manual dan unggah bukti pembayaran.',
      };
    }

    return { ok: true, token: json.token, redirectUrl: json.redirect_url ?? '' };
  } catch (err) {
    return { ok: false, error: 'Pembayaran online belum bisa dibuat. Silakan coba lagi atau transfer manual dan unggah bukti pembayaran.' };
  }
}

/* ------------------------------------------------------------------ */
/* Order ids                                                           */
/* ------------------------------------------------------------------ */

/**
 * Builds an order id.
 *
 * Midtrans allows alphanumerics, `-`, `_`, `~`, `.` and caps length at 50, and
 * an order id can only be used **once** — so the timestamp plus randomness is
 * what makes retries safe.
 */
export function makeOrderId(prefix = 'EB'): string {
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14); // YYYYMMDDHHmmss
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
  return `${prefix}-${stamp}-${rand}`.slice(0, 50);
}

/** Rupiah formatting for display. */
export function formatRupiah(amount: number): string {
  return 'Rp' + Math.round(amount).toLocaleString('id-ID');
}
