/**
 * Menu Dokumen panel operasional English Booster + SAIL Academy Pare.
 *
 * Penyimpanan: isi berkas dipecah menjadi chunk base64 di D1
 * (ops_document_chunks), metadata di ops_documents. Tidak ada berkas
 * internal di folder publik/static; berkas hanya keluar lewat API yang
 * memeriksa login (internal/terbatas) atau akses='publik' (endpoint publik).
 * Upload/ganti/hapus hanya owner/admin; baca untuk owner/admin/finance/tutor.
 */
import { audit, OpsError, type OpsDb, type OpsUser } from './ops';

export const DOC_MAX_BYTES = 10 * 1024 * 1024; // 10 MB per berkas
const CHUNK_BYTES = 384 * 1024; // -> ±512 KB base64 per baris D1

export const DOC_BRANDS = ['English Booster', 'SAIL Academy Pare', 'English Booster & SAIL'] as const;
export const DOC_CATEGORIES = [
  'Brosur & Flyer', 'Proposal', 'Kebijakan', 'SOP', 'WhatsApp', 'CRM',
  'Setup Channel', 'Kurikulum', 'Konten', 'Acuan', 'Admin Panel', 'Riset',
  'Mitra', 'Lainnya',
] as const;
export const DOC_ACCESS = ['publik', 'terbatas', 'internal'] as const;
export type DocAccess = (typeof DOC_ACCESS)[number];

/** Ekstensi yang diizinkan -> MIME yang dipakai saat menyajikan berkas.
 *  HTML/SVG/eksekutabel sengaja ditolak agar tidak menjadi vektor XSS. */
const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  zip: 'application/zip',
};
export const DOC_ACCEPT = Object.keys(MIME_BY_EXT).map((e) => `.${e}`).join(',');

export type DocRow = {
  id: number;
  slug: string;
  title: string;
  brand: string;
  category: string;
  access: DocAccess;
  filename: string;
  mime: string;
  size_bytes: number;
  sha256: string;
  version_date: string;
  public_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

const DDL = [
  `CREATE TABLE IF NOT EXISTS ops_documents (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     slug TEXT NOT NULL UNIQUE,
     title TEXT NOT NULL,
     brand TEXT NOT NULL DEFAULT 'English Booster & SAIL',
     category TEXT NOT NULL DEFAULT 'Lainnya',
     access TEXT NOT NULL DEFAULT 'internal',
     filename TEXT NOT NULL,
     mime TEXT NOT NULL,
     size_bytes INTEGER NOT NULL DEFAULT 0,
     sha256 TEXT NOT NULL DEFAULT '',
     version_date TEXT NOT NULL DEFAULT '',
     public_url TEXT,
     notes TEXT,
     created_by INTEGER,
     updated_by INTEGER,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_document_chunks (
     document_id INTEGER NOT NULL,
     idx INTEGER NOT NULL,
     data TEXT NOT NULL,
     PRIMARY KEY (document_id, idx)
   )`,
];

let ensuring: Promise<void> | null = null;
export async function ensureDocuments(db: OpsDb): Promise<void> {
  if (!ensuring) {
    ensuring = (async () => {
      for (const sql of DDL) await db.prepare(sql).run();
    })().catch((err) => {
      ensuring = null;
      throw err;
    });
  }
  return ensuring;
}

export function canReadDocuments(role: string): boolean {
  return ['owner', 'admin', 'finance', 'tutor'].includes(role);
}
export function canWriteDocuments(role: string): boolean {
  return role === 'owner' || role === 'admin';
}
export function assertDocRead(user: OpsUser) {
  if (!canReadDocuments(user.role)) throw new OpsError(403, 'Role Anda tidak punya akses ke menu Dokumen.');
}
export function assertDocWrite(user: OpsUser) {
  if (!canWriteDocuments(user.role)) throw new OpsError(403, 'Hanya owner/admin yang bisa mengunggah, mengganti, atau menghapus dokumen.');
}

/* ------------------------------------------------------------------ */
/* Validasi berkas                                                     */
/* ------------------------------------------------------------------ */

function extOf(filename: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(filename.trim());
  return m ? m[1].toLowerCase() : '';
}

export function sanitizeFilename(name: string): string {
  const base = String(name || 'dokumen').split(/[\\/]/).pop() || 'dokumen';
  return base.replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 160) || 'dokumen';
}

function magicOk(ext: string, bytes: Uint8Array): boolean {
  const head = (n: number) => String.fromCharCode(...bytes.slice(0, n));
  switch (ext) {
    case 'pdf': return head(4) === '%PDF';
    case 'png': return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    case 'jpg': case 'jpeg': return bytes[0] === 0xff && bytes[1] === 0xd8;
    case 'webp': return head(4) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
    case 'xlsx': case 'docx': case 'pptx': case 'zip':
      return bytes[0] === 0x50 && bytes[1] === 0x4b; // PK zip container
    case 'md': case 'txt': case 'csv':
      // Teks polos: tolak bila ada NUL di 8 KB pertama (indikasi biner).
      return !bytes.slice(0, 8192).includes(0);
    default: return false;
  }
}

export type ValidatedFile = { filename: string; mime: string; bytes: Uint8Array; sha256: string };

export async function validateUpload(file: File): Promise<ValidatedFile> {
  const filename = sanitizeFilename(file.name);
  const ext = extOf(filename);
  const mime = MIME_BY_EXT[ext];
  if (!mime) {
    throw new OpsError(422, `Tipe berkas .${ext || '?'} tidak diizinkan. Gunakan: ${Object.keys(MIME_BY_EXT).join(', ')}.`);
  }
  if (!file.size) throw new OpsError(422, 'Berkas kosong.');
  if (file.size > DOC_MAX_BYTES) {
    throw new OpsError(422, `Berkas terlalu besar (${(file.size / 1048576).toFixed(1)} MB). Maksimum 10 MB per dokumen.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!magicOk(ext, bytes)) {
    throw new OpsError(422, 'Isi berkas tidak cocok dengan ekstensinya. Periksa berkas lalu coba lagi.');
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const sha256 = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return { filename, mime, bytes, sha256 };
}

/* ------------------------------------------------------------------ */
/* Metadata dari form                                                  */
/* ------------------------------------------------------------------ */

export type DocMeta = {
  title: string; brand: string; category: string; access: DocAccess;
  version_date: string; notes: string | null;
};

export function parseMeta(form: FormData, fallbackTitle = ''): DocMeta {
  const get = (k: string) => String(form.get(k) ?? '').trim();
  const title = (get('title') || fallbackTitle).slice(0, 200);
  if (!title) throw new OpsError(422, 'Judul dokumen wajib diisi.');
  const brand = get('brand');
  const category = get('category');
  const access = get('access') as DocAccess;
  const version = get('version_date');
  return {
    title,
    brand: (DOC_BRANDS as readonly string[]).includes(brand) ? brand : 'English Booster & SAIL',
    category: (DOC_CATEGORIES as readonly string[]).includes(category) ? category : 'Lainnya',
    access: (DOC_ACCESS as readonly string[]).includes(access) ? access : 'internal',
    version_date: /^\d{4}-\d{2}-\d{2}$/.test(version) ? version : new Date().toISOString().slice(0, 10),
    notes: get('notes').slice(0, 1000) || null,
  };
}

function slugify(title: string): string {
  const base = title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'dokumen';
  return base;
}

/* ------------------------------------------------------------------ */
/* Chunk encode/decode                                                 */
/* ------------------------------------------------------------------ */

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function storeChunks(db: OpsDb, docId: number, bytes: Uint8Array) {
  await db.prepare(`DELETE FROM ops_document_chunks WHERE document_id = ?`).bind(docId).run();
  const stmts: ReturnType<OpsDb['prepare']>[] = [];
  for (let idx = 0, off = 0; off < bytes.length; idx++, off += CHUNK_BYTES) {
    stmts.push(
      db.prepare(`INSERT INTO ops_document_chunks (document_id, idx, data) VALUES (?, ?, ?)`)
        .bind(docId, idx, bytesToBase64(bytes.subarray(off, off + CHUNK_BYTES))),
    );
  }
  // D1 batch: satu transaksi, jadi dokumen tidak pernah setengah terisi.
  await db.batch(stmts);
}

export async function readDocumentBytes(db: OpsDb, docId: number): Promise<Uint8Array | null> {
  const { results } = await db
    .prepare(`SELECT data FROM ops_document_chunks WHERE document_id = ? ORDER BY idx ASC`)
    .bind(docId)
    .all<{ data: string }>();
  if (!results?.length) return null;
  const parts = results.map((r) => base64ToBytes(r.data));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

/* ------------------------------------------------------------------ */
/* CRUD                                                                */
/* ------------------------------------------------------------------ */

const COLS = `id, slug, title, brand, category, access, filename, mime, size_bytes,
  sha256, version_date, public_url, notes, created_at, updated_at`;

export async function listDocuments(db: OpsDb): Promise<DocRow[]> {
  const { results } = await db
    .prepare(`SELECT ${COLS} FROM ops_documents ORDER BY brand ASC, category ASC, title ASC`)
    .all<DocRow>();
  return results ?? [];
}

export async function getDocument(db: OpsDb, id: number): Promise<DocRow | null> {
  return db.prepare(`SELECT ${COLS} FROM ops_documents WHERE id = ? LIMIT 1`).bind(id).first<DocRow>();
}

export async function getPublicDocument(db: OpsDb, slug: string): Promise<DocRow | null> {
  try {
    return await db
      .prepare(`SELECT ${COLS} FROM ops_documents WHERE slug = ? AND access = 'publik' LIMIT 1`)
      .bind(slug)
      .first<DocRow>();
  } catch {
    return null; // tabel belum dibuat -> anggap tidak ada, jangan migrasi dari request publik
  }
}

export async function createDocument(
  db: OpsDb, user: OpsUser, meta: DocMeta, file: ValidatedFile,
): Promise<DocRow> {
  let slug = slugify(meta.title);
  const taken = await db.prepare(`SELECT id FROM ops_documents WHERE slug = ?`).bind(slug).first();
  if (taken) slug = `${slug}-${Date.now().toString(36)}`;
  const res = await db
    .prepare(
      `INSERT INTO ops_documents
         (slug, title, brand, category, access, filename, mime, size_bytes, sha256,
          version_date, public_url, notes, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    )
    .bind(slug, meta.title, meta.brand, meta.category, meta.access, file.filename,
      file.mime, file.bytes.length, file.sha256, meta.version_date, meta.notes, user.id, user.id)
    .run();
  const id = Number(res.meta.last_row_id);
  await storeChunks(db, id, file.bytes);
  await audit(db, user, 'document_create', 'documents', id, {
    title: meta.title, filename: file.filename, size_bytes: file.bytes.length, sha256: file.sha256, access: meta.access,
  });
  return (await getDocument(db, id)) as DocRow;
}

export async function updateDocument(
  db: OpsDb, user: OpsUser, id: number, meta: DocMeta, file: ValidatedFile | null,
): Promise<DocRow> {
  const existing = await getDocument(db, id);
  if (!existing) throw new OpsError(404, 'Dokumen tidak ditemukan.');
  if (file) {
    // Berkas diganti: link publik statis lama tidak lagi mewakili isi baru,
    // jadi kosongkan agar salin-link memakai endpoint publik dokumen ini.
    await db
      .prepare(
        `UPDATE ops_documents SET title = ?, brand = ?, category = ?, access = ?,
           filename = ?, mime = ?, size_bytes = ?, sha256 = ?, version_date = ?,
           public_url = NULL, notes = ?, updated_by = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .bind(meta.title, meta.brand, meta.category, meta.access, file.filename, file.mime,
        file.bytes.length, file.sha256, meta.version_date, meta.notes, user.id, id)
      .run();
    await storeChunks(db, id, file.bytes);
  } else {
    await db
      .prepare(
        `UPDATE ops_documents SET title = ?, brand = ?, category = ?, access = ?,
           version_date = ?, notes = ?, updated_by = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .bind(meta.title, meta.brand, meta.category, meta.access, meta.version_date, meta.notes, user.id, id)
      .run();
  }
  await audit(db, user, file ? 'document_replace' : 'document_update', 'documents', id, {
    title: meta.title, filename: file?.filename ?? existing.filename,
    sha256: file?.sha256 ?? existing.sha256, access: meta.access,
  });
  return (await getDocument(db, id)) as DocRow;
}

export async function deleteDocument(db: OpsDb, user: OpsUser, id: number) {
  const existing = await getDocument(db, id);
  if (!existing) throw new OpsError(404, 'Dokumen tidak ditemukan.');
  await db.batch([
    db.prepare(`DELETE FROM ops_document_chunks WHERE document_id = ?`).bind(id),
    db.prepare(`DELETE FROM ops_documents WHERE id = ?`).bind(id),
  ]);
  await audit(db, user, 'document_delete', 'documents', id, {
    title: existing.title, filename: existing.filename, sha256: existing.sha256,
  });
}

/** Respons berkas: inline untuk pratinjau, attachment untuk unduh. */
export function documentFileResponse(doc: DocRow, bytes: Uint8Array, download: boolean, isPublic: boolean) {
  const filename = sanitizeFilename(doc.filename);
  return new Response(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, {
    status: 200,
    headers: {
      'content-type': doc.mime,
      'content-length': String(bytes.length),
      'content-disposition': `${download ? 'attachment' : 'inline'}; filename="${filename}"`,
      'cache-control': isPublic ? 'public, max-age=300' : 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "sandbox; default-src 'none'",
    },
  });
}
