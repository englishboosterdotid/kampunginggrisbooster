/**
 * One place for "tell a human something broke".
 *
 * Cloudflare logs are useful for debugging but nobody watches them in real time.
 * When `ALERT_WEBHOOK_URL` is configured, every failure event is POSTed as a small
 * JSON payload that Slack, Discord, or a custom Worker can understand.
 *
 * Alerting is always fire-and-forget: a broken webhook must never turn into a
 * broken page, and it must never add latency to the response being reported.
 */
export type AlertEnv = Record<string, unknown> | undefined;
export type WaitUntil = ((promise: Promise<unknown>) => void) | undefined;

export function alertFailure(
  env: AlertEnv,
  waitUntil: WaitUntil,
  payload: Record<string, unknown>,
) {
  const url = typeof env?.ALERT_WEBHOOK_URL === 'string' ? env.ALERT_WEBHOOK_URL : '';
  if (!url) return;

  const body = JSON.stringify({
    text: `[English Booster] ${payload.event} — ${payload.path ?? '/api/health'}`,
    ...payload,
  });

  const send = fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  }).catch(() => {
    /* An alert that fails to send must not become a second error. */
  });

  if (waitUntil) waitUntil(send);
}
