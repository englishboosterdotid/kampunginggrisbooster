// SEO audit over a running site. Usage: npm run seo:audit [baseUrl]
const base = process.argv[2] ?? 'http://localhost:4321';

const paths = [
  '/',
  '/program',
  '/program/speaking-intensive',
  '/program/ielts-preparation',
  '/tentang',
  '/kontak',
  '/pendaftaran',
  '/galeri',
  '/blog',
  '/blog/panduan-ielts-untuk-pemula',
  '/kebijakan-privasi',
  '/404',
];

const strip = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`${name}="([^"]*)"`, 'i'));
  return m ? m[1] : null;
};

const issues = [];
const seenTitles = new Map();
const seenDesc = new Map();

for (const p of paths) {
  const url = base + p;
  const res = await fetch(url);
  const html = await res.text();
  const row = { path: p, status: res.status };

  const head = html.slice(0, html.indexOf('</head>'));
  const title = strip(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  row.title = title;
  row.titleLen = title.length;

  const descTag = head.match(/<meta[^>]+name="description"[^>]*>/i)?.[0] ?? '';
  const desc = strip(attr(descTag, 'content'));
  row.descLen = desc.length;

  const canon = head.match(/<link[^>]+rel="canonical"[^>]*>/i)?.[0] ?? '';
  row.canonical = attr(canon, 'href');

  row.lang = attr(head.match(/<html[^>]*>/i)?.[0] ?? '', 'lang');
  row.h1 = (html.match(/<h1[\s>]/gi) ?? []).length;

  const og = {};
  for (const m of head.matchAll(/<meta[^>]+property="og:([^"]+)"[^>]*>/gi)) {
    og[m[1]] = attr(m[0], 'content');
  }
  row.og = ['title', 'description', 'image', 'url', 'type'].filter((k) => !og[k]);
  row.ogImage = og.image ?? null;

  row.twitter = /name="twitter:card"/i.test(head);
  row.robots = attr(head.match(/<meta[^>]+name="robots"[^>]*>/i)?.[0] ?? '', 'content');

  // JSON-LD
  const blocks = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)];
  row.ld = blocks.length;
  row.ldBad = [];
  row.ldTypes = [];
  for (const b of blocks) {
    try {
      const parsed = JSON.parse(b[1]);
      const walk = (node) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node['@type']) row.ldTypes.push([].concat(node['@type']).join('+'));
        Object.values(node).forEach(walk);
      };
      walk(parsed);
    } catch {
      row.ldBad.push(b[1].slice(0, 40));
    }
  }

  // images without alt
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  row.imgTotal = imgs.length;
  row.imgNoAlt = imgs.filter((t) => !/\balt=/.test(t)).length;
  row.imgEmptyAlt = imgs.filter((t) => /\balt=""/.test(t)).length;

  // social preview image must actually resolve
  const ogImgPath = (og.image ?? '').replace(/^https?:\/\/[^/]+/, '');
  if (ogImgPath) {
    const probe = await fetch(base + ogImgPath, { method: 'GET' });
    if (!probe.ok) issues.push(`${p}: og:image ${ogImgPath} → ${probe.status}`);
  }

  // headings
  row.h2 = (html.match(/<h2[\s>]/gi) ?? []).length;

  // internal links
  row.links = new Set([...html.matchAll(/href="(\/[^"#?]*)/g)].map((m) => m[1])).size;

  if (row.status !== 200 && p !== '/404') issues.push(`${p}: status ${row.status}`);
  if (!title) issues.push(`${p}: missing <title>`);
  if (row.titleLen > 62) issues.push(`${p}: title ${row.titleLen} chars (>62)`);
  if (row.titleLen < 20) issues.push(`${p}: title only ${row.titleLen} chars`);
  if (!desc) issues.push(`${p}: missing meta description`);
  if (row.descLen > 165) issues.push(`${p}: description ${row.descLen} chars (>165)`);
  if (row.descLen < 70) issues.push(`${p}: description only ${row.descLen} chars`);
  if (!row.canonical) issues.push(`${p}: missing canonical`);
  if (row.h1 !== 1) issues.push(`${p}: ${row.h1} <h1> (expected 1)`);
  if (row.og.length) issues.push(`${p}: missing og:${row.og.join(', og:')}`);
  if (!row.twitter) issues.push(`${p}: missing twitter:card`);
  if (row.ldBad.length) issues.push(`${p}: invalid JSON-LD (${row.ldBad.length})`);
  if (row.imgNoAlt) issues.push(`${p}: ${row.imgNoAlt} <img> without alt`);

  if (title && seenTitles.has(title)) issues.push(`${p}: duplicate title with ${seenTitles.get(title)}`);
  else if (title) seenTitles.set(title, p);
  if (desc && seenDesc.has(desc)) issues.push(`${p}: duplicate description with ${seenDesc.get(desc)}`);
  else if (desc) seenDesc.set(desc, p);

  console.log(
    `${String(row.status).padEnd(3)} ${p.padEnd(42)} t=${String(row.titleLen).padStart(3)} d=${String(row.descLen).padStart(3)} h1=${row.h1} ld=${row.ld} img=${row.imgTotal}(noAlt ${row.imgNoAlt})`,
  );
  console.log(`     T: ${title}`);
  console.log(`     D: ${desc.slice(0, 150)}`);
  console.log(`     LD: ${[...new Set(row.ldTypes)].join(' | ')}`);
}

// sitemap + robots
for (const f of ['/sitemap.xml', '/robots.txt']) {
  const r = await fetch(base + f);
  const t = await r.text();
  console.log(`\n${f}: ${r.status} (${t.length} bytes)`);
  if (f === '/sitemap.xml') {
    const locs = [...t.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    console.log(`  urls: ${locs.length}`);
    const dupes = locs.filter((l, i) => locs.indexOf(l) !== i);
    if (dupes.length) console.log(`  DUPLICATE locs: ${dupes.length}`);
  } else {
    console.log(t.split('\n').slice(0, 8).map((l) => '  ' + l).join('\n'));
  }
}

console.log('\n===== ISSUES =====');
if (!issues.length) console.log('none');
else issues.forEach((i) => console.log('• ' + i));
