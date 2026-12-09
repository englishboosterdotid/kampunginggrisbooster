#!/usr/bin/env node
/**
 * Attach the custom domain to Cloudflare Pages by creating the DNS records.
 *
 * The domain was already added to the Pages project, but Cloudflare cannot
 * finish provisioning it until the CNAME records exist. Creating them needs a
 * token with `Zone -> DNS: Edit`, which the deploy token does not have.
 *
 * Usage:
 *   node scripts/setup-domain.mjs          # create the records
 *   node scripts/setup-domain.mjs --check  # only print current state
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const ENV_FILE = path.join(ROOT, '.env.cloudflare');

const DOMAIN = 'kampunginggrisbooster.com';
const PROJECT = 'english-booster';
const CHECK_ONLY = process.argv.includes('--check');

function loadEnv() {
  if (!fs.existsSync(ENV_FILE)) {
    console.error(`✖ ${ENV_FILE} not found.`);
    process.exit(1);
  }
  const out = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const i = trimmed.indexOf('=');
    if (i === -1) continue;
    out[trimmed.slice(0, i).trim()] = trimmed
      .slice(i + 1)
      .trim()
      .replace(/^["']|["']$/g, '');
  }
  return out;
}

const env = loadEnv();
const TOKEN = env.CLOUDFLARE_API_TOKEN;
const ACCOUNT = env.CLOUDFLARE_ACCOUNT_ID;

if (!TOKEN || !ACCOUNT) {
  console.error('✖ CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set in .env.cloudflare');
  process.exit(1);
}

async function api(endpoint, init = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${endpoint}`, {
    ...init,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', ...init.headers },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok && body.success, status: res.status, errors: body.errors, result: body.result };
}

function explainPermission() {
  console.error(`
✖ The token cannot read or write DNS records.

Add this permission to the API token, then re-run:

    Zone  →  DNS  →  Edit        (resource: ${DOMAIN})

Token: https://dash.cloudflare.com/profile/api-tokens
`);
}

const zoneRes = await api(`/zones?name=${DOMAIN}`);
const zone = zoneRes.result?.[0];
if (!zone) {
  console.error(`✖ Zone ${DOMAIN} not readable with this token. Add "Zone → Zone: Read" too.`);
  process.exit(1);
}

console.log(`Zone : ${zone.name}  (${zone.status})`);
console.log(`NS   : ${(zone.name_servers ?? []).join(', ')}`);

const target = `english-booster-1jv.pages.dev`;

const existing = await api(`/zones/${zone.id}/dns_records?per_page=200`);
if (!existing.ok) {
  explainPermission();
  process.exit(1);
}

const records = existing.result ?? [];
console.log(`\nCurrent DNS records: ${records.length}`);
for (const r of records) {
  console.log(`  ${r.type.padEnd(6)} ${r.name.padEnd(36)} -> ${r.content}`);
}

const wanted = [
  { name: DOMAIN, type: 'CNAME', content: target, proxied: true },
  { name: `www.${DOMAIN}`, type: 'CNAME', content: target, proxied: true },
];

console.log('');
for (const w of wanted) {
  const match = records.find(
    (r) => r.name === w.name && (r.type === 'CNAME' || r.type === 'A' || r.type === 'AAAA')
  );

  if (match && match.content === w.content) {
    console.log(`✔ ${w.name} already points to ${w.content}`);
    continue;
  }

  if (CHECK_ONLY) {
    console.log(`… ${w.name} needs ${w.type} -> ${w.content}`);
    continue;
  }

  if (match) {
    const upd = await api(`/zones/${zone.id}/dns_records/${match.id}`, {
      method: 'PUT',
      body: JSON.stringify(w),
    });
    console.log(
      upd.ok
        ? `✔ updated ${w.name} (${match.type} ${match.content} → ${w.type} ${w.content})`
        : `✖ failed to update ${w.name}: ${JSON.stringify(upd.errors)}`
    );
  } else {
    const add = await api(`/zones/${zone.id}/dns_records`, {
      method: 'POST',
      body: JSON.stringify(w),
    });
    console.log(
      add.ok ? `✔ created ${w.type} ${w.name} -> ${w.content}` : `✖ failed to create ${w.name}: ${JSON.stringify(add.errors)}`
    );
  }
}

// Domain status on the Pages project
const dom = await api(`/accounts/${ACCOUNT}/pages/projects/${PROJECT}/domains`);
if (dom.ok) {
  console.log('\nPages domain status:');
  for (const d of dom.result ?? []) {
    console.log(`  ${d.name}  ${d.status}  (verification: ${d.verification_data?.status ?? 'n/a'})`);
  }
}

if (!CHECK_ONLY) {
  console.log(`
Done. Cloudflare now issues the certificate automatically — this usually takes
1–5 minutes. Watch progress at:

  https://dash.cloudflare.com/${ACCOUNT}/pages/view/${PROJECT}/domains
`);
}
