/**
 * AI blog-post generator.
 *
 * Design notes:
 * - The model is asked for **JSON only**, but models are unreliable at that, so
 *   `parseModelJson()` extracts the first balanced JSON object instead of
 *   trusting the whole response to parse.
 * - Every field is validated and clamped here, not in the UI. The model output
 *   is untrusted input: it can (and does) return 400-word excerpts or missing
 *   fields.
 * - `AIPostDraft` mirrors the shape the editor form already collects, so the
 *   client can fill fields one-to-one.
 */

import { slugify } from './utils';

export type AIPostDraft = {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category: string;
  tags: string;
  seo_title: string;
  seo_description: string;
};

export type GenerateOptions = {
  topic: string;
  category?: string;
  tone?: string;
  audience?: string;
  length?: 'short' | 'medium' | 'long';
  keywords?: string;
  language?: 'id' | 'en';
};

export const CATEGORIES = [
  'Tips Belajar',
  'Grammar',
  'Speaking',
  'IELTS',
  'TOEFL',
  'Beasiswa',
  'Info Kampung Inggris',
  'Testimoni',
] as const;

const LENGTH_GUIDE: Record<NonNullable<GenerateOptions['length']>, string> = {
  short: 'sekitar 600 kata, 3 bagian H2',
  medium: 'sekitar 900 kata, 4–5 bagian H2',
  long: 'sekitar 1400 kata, 6 bagian H2 dengan H3 bila perlu',
};

/** Target word count per length setting — used for scoring and validation. */
export const LENGTH_TARGET: Record<NonNullable<GenerateOptions['length']>, number> = {
  short: 600,
  medium: 900,
  long: 1400,
};

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

function buildPrompt(opts: GenerateOptions): string {
  const language = opts.language === 'en' ? 'English' : 'Bahasa Indonesia';
  const category = CATEGORIES.includes(opts.category as (typeof CATEGORIES)[number])
    ? opts.category
    : 'Tips Belajar';
  const lengthKey = opts.length ?? 'medium';
  const target = LENGTH_TARGET[lengthKey];

  return `Kamu adalah penulis konten SEO untuk English Booster, lembaga kursus bahasa Inggris di Kampung Inggris, Pare, Kediri, Jawa Timur.

Tulis SATU artikel blog dalam ${language}.

BRIEF
- Topik: ${opts.topic}
- Kategori: ${category}
- Nada: ${opts.tone || 'ramah, praktis, meyakinkan'}
- Pembaca: ${opts.audience || 'calon peserta kursus bahasa Inggris di Indonesia'}
- Panjang: ${LENGTH_GUIDE[lengthKey]} — WAJIB minimal ${target} kata
- Kata kunci utama: ${opts.keywords || '(turunan dari topik)'}

ATURAN
1. Konten Markdown. Mulai langsung dengan paragraf pembuka — JANGAN ulangi judul sebagai H1.
2. SETIAP heading dan setiap item daftar HARUS berada di barisnya sendiri, dipisahkan newline. JANGAN menulis heading di tengah paragraf.
3. Gunakan "## " untuk sub-judul, "### " untuk sub-sub-judul bila perlu.
4. Sertakan minimal satu daftar berbutir ("- ") dan satu kutipan blok ("> ").
5. Sebut English Booster secara wajar paling banyak dua kali. Jangan berlebihan menjual.
6. Jangan mengarang statistik, harga, atau nama tutor. Jika butuh angka, tulis secara umum.
7. Akhiri dengan bagian "## Kesimpulan" berisi 2–3 kalimat dan satu ajakan bertindak yang lembut.
8. Bahasa Indonesia yang mengalir, bukan terjemahan kaku. Hindari "Anda" berlebihan — pakai "kamu".
9. Panjang judul sub-bab maksimal 8 kata. Isi paragraf ditulis SETELAH newline.
10. Setiap bagian H2 harus berisi minimal 3 paragraf penuh (masing-masing 3–5 kalimat), bukan satu kalimat. Kembangkan dengan contoh konkret, langkah yang bisa dilakukan pembaca, dan hal yang sering dilewatkan.
11. Jumlah kata adalah syarat keras. Untuk target ${target} kata, tulis ${Math.max(4, Math.round(target / 180))} bagian "## " dan isi setiap bagian sekitar ${Math.round(target / Math.max(4, Math.round(target / 180)))} kata. Jangan berhenti sebelum mendekati angka itu.
12. Dilarang mengulang kalimat atau mengisi dengan basa-basi untuk menambah panjang. Tambah panjang dengan informasi baru: contoh, kesalahan umum, langkah praktis, atau perbandingan.

CONTOH STRUKTUR YANG BENAR (perhatikan newline-nya):
Paragraf pembuka satu atau dua kalimat.

## Mengenal Rasa Gugup

Paragraf penjelasan di sini.

- Poin pertama
- Poin kedua

> Kutipan singkat yang relevan.

## Langkah Praktis

Paragraf penjelasan.

## Kesimpulan

Dua sampai tiga kalimat penutup.

KELUARAN
Balas HANYA dengan objek JSON valid, tanpa penjelasan, tanpa blok kode markdown.
Di dalam nilai "content", tulis newline sebagai karakter \n (escape JSON).
Skema:
{
  "title": "judul artikel, maksimal 62 karakter, menarik tapi tidak clickbait",
  "excerpt": "ringkasan 120-155 karakter",
  "category": "${category}",
  "tags": "3-5 tag dipisah koma, huruf kecil",
  "seo_title": "judul untuk hasil pencarian, maksimal 60 karakter",
  "seo_description": "meta description 140-158 karakter, mengandung kata kunci utama",
  "content": "isi artikel lengkap dalam Markdown, minimal ${target} kata, dengan \\n antar blok"
}`;
}

/**
 * Extracts the first balanced JSON object from a model response.
 *
 * Handles the common failure modes: fenced code blocks, a preamble like
 * "Here is the JSON:", and trailing commentary after the object.
 */
export function parseModelJson(raw: string): Record<string, unknown> | null {
  if (!raw) return null;

  let text = raw.trim();

  // Strip ```json … ``` fences.
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();

  const start = text.indexOf('{');
  if (start === -1) return null;

  // Walk the string tracking depth and string state so braces inside string
  // values (common in Markdown content) do not end the object early.
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];

    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }

    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(text.slice(start, i + 1));
          return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

/**
 * Repairs the most common small-model Markdown failure: writing headings and
 * list markers *inline* instead of on their own line.
 *
 * Observed output:
 *   "...di depan kelas. ## Mengenal Diri Sendiri Sebelum memulai, penting..."
 *
 * Markdown only treats `##` as a heading at the start of a line, so left as-is
 * the whole article collapses into a single paragraph. This inserts the missing
 * block breaks without touching inline hashes that legitimately appear in text
 * (they must be preceded by whitespace AND followed by a space or end-of-line).
 */
export function normalizeMarkdown(input: string): string {
  let out = input.replace(/\r\n/g, '\n');

  // Inline ATX headings → block headings.
  out = out.replace(/([^\n])\s+(#{2,4}\s+)/g, '$1\n\n$2');

  // Inline bullet markers: "…selesai. - Poin satu - Poin dua". Requires a
  // preceding sentence end or space so hyphens inside words are untouched.
  out = out.replace(/([.!?:])\s+(- )/g, '$1\n\n$2');
  out = out.replace(/([^\n])\s+(- )/g, '$1\n$2');

  // Inline numbered list items: "…berikut: 1. Pertama 2. Kedua".
  out = out.replace(/([.!?:])\s+(\d{1,2}\.\s)/g, '$1\n\n$2');

  // Inline blockquote markers.
  out = out.replace(/([^\n])\s+(> )/g, '$1\n\n$2');

  // Keep it tidy: never more than one blank line between blocks.
  out = out.replace(/\n{3,}/g, '\n\n');

  // A heading line must be a heading ONLY. Small models glue the first sentence
  // of the section onto it: "## Mengenal Diri Sendiri Sebelum memulai, penting…".
  // Split at the first sentence end so the body becomes its own paragraph.
  out = out.replace(/^(#{2,4})\s+([^\n]+)$/gm, (whole, hashes: string, body: string) => {
    const heading = body.trim();
    if (heading.length <= 70) return whole;

    const stop = heading.search(/[.!?]\s/);
    if (stop === -1 || stop > 80) {
      // No sentence break early on — fall back to a word-boundary cut.
      const words = heading.split(/\s+/);
      if (words.length <= 10) return whole;
      return `${hashes} ${words.slice(0, 8).join(' ')}\n\n${words.slice(8).join(' ')}`;
    }

    return `${hashes} ${heading.slice(0, stop + 1).trim()}\n\n${heading.slice(stop + 1).trim()}`;
  });

  // A bullet glued to the end of a sentence ("…lebih baik. Contohnya: * A").
  out = out.replace(/([.!?:])\s+(?=[*-]\s+[A-Z])/g, '$1\n\n');

  // Ensure a blank line before and after each heading.
  out = out.replace(/\n*(#{2,4}\s)/g, '\n\n$1');
  out = out.replace(/(#{2,4}\s[^\n]+)\n(?!\n)/g, '$1\n\n');

  return out.replace(/^\n+/, '').trim();
}

/**
 * Scores how usable the generated article is.
 *
 * Two things matter and small models fail at both: structure (they emit wall-of
 * -text Markdown) and depth (they answer a 900-word request in 200 words). The
 * score combines both so a short-but-pretty draft does not beat a complete one.
 */
export function markdownScore(content: string, targetWords = 900): number {
  const h2 = (content.match(/^## /gm) ?? []).length;
  const h3 = (content.match(/^### /gm) ?? []).length;
  const bullets = (content.match(/^[-*] /gm) ?? []).length;
  const quotes = (content.match(/^> /gm) ?? []).length;

  const structure = h2 * 4 + h3 * 2 + quotes * 2 + Math.min(bullets, 6);

  // Length is scaled to the request and capped at full credit, so an
  // over-long article is not rewarded further.
  const ratio = Math.min(wordCount(content) / targetWords, 1);
  const depth = ratio * 20;

  return structure + depth;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Clamps model output into a safe, editor-ready draft. */
export function normalizeDraft(raw: Record<string, unknown>, opts: GenerateOptions): AIPostDraft {
  const title = text(raw.title, 120) || opts.topic.slice(0, 120);
  const category = CATEGORIES.includes(raw.category as (typeof CATEGORIES)[number])
    ? (raw.category as string)
    : CATEGORIES.includes(opts.category as (typeof CATEGORIES)[number])
      ? (opts.category as string)
      : 'Tips Belajar';

  let content = typeof raw.content === 'string' ? raw.content : '';

  // Models sometimes prepend the title as an H1 even when told not to; the page
  // template already renders an <h1>, so strip it to avoid a duplicate heading.
  content = content.replace(/^\s*#\s+.*(\r?\n)+/, '').trim();
  content = normalizeMarkdown(content);

  const tagsRaw = raw.tags;
  const tags = (Array.isArray(tagsRaw) ? tagsRaw.join(',') : text(tagsRaw, 300))
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 5)
    .join(', ');

  return {
    title,
    slug: slugify(title).slice(0, 90),
    excerpt: text(raw.excerpt, 200),
    content,
    category,
    tags,
    seo_title: text(raw.seo_title, 70),
    seo_description: text(raw.seo_description, 170),
  };
}

/* ------------------------------------------------------------------ */
/* Providers                                                           */
/* ------------------------------------------------------------------ */

export type AiEnv = { AI?: Ai; GEMINI_API_KEY?: string };

/**
 * Model preference order.
 *
 * Cloudflare retires Workers AI models on a rolling schedule (for example
 * `@cf/meta/llama-3.1-8b-instruct` was deprecated in favour of an "infire"
 * alias), so a single hardcoded ID is a latent outage. Trying a short list in
 * order means a deprecation degrades gracefully instead of breaking the
 * generator.
 */
export const AI_MODELS = [
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/qwen/qwen3-30b-a3b-fp8',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/meta/llama-3.1-8b-instruct-fp8',
] as const;

/** Kept for callers that only need to display a label. */
export const AI_MODEL = AI_MODELS[0];

/** True when at least one provider is configured. */
export function aiConfigured(env: AiEnv): boolean {
  return Boolean(env.AI || env.GEMINI_API_KEY);
}

type AiTextResult = { response?: unknown };

async function runWorkersAi(env: AiEnv, prompt: string): Promise<string> {
  if (!env.AI) throw new Error('Workers AI binding tidak tersedia.');

  const errors: string[] = [];

  for (const model of AI_MODELS) {
    try {
      const result = (await env.AI.run(model as never, {
        messages: [
          {
            role: 'system',
            content: 'You output only valid JSON. Never wrap JSON in prose or code fences.',
          },
          { role: 'user', content: prompt },
        ],
        max_tokens: 3072,
        temperature: 0.7,
      })) as AiTextResult;

      const response = result?.response;

      // Some models return text, others return an already-parsed object.
      if (typeof response === 'string' && response.trim()) return response;
      if (response && typeof response === 'object') return JSON.stringify(response);

      errors.push(`${model}: respons kosong`);
    } catch (err) {
      errors.push(`${model}: ${err instanceof Error ? err.message : 'gagal'}`);
    }
  }

  throw new Error(errors.join(' · '));
}

async function runGemini(env: AiEnv, prompt: string): Promise<string> {
  if (!env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY tidak tersedia.');

  const res = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.7, maxOutputTokens: 4096, responseMimeType: 'application/json' },
      }),
    },
  );

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Gemini ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p) => p.text ?? '').join('');
}

/**
 * Generates a draft.
 *
 * Providers are tried in order (Workers AI first — no key to manage), but each
 * *model* is treated as a candidate rather than a fallback: a model that
 * returns valid JSON with broken Markdown structure is worse than one that
 * returns slightly shorter prose with proper headings. The best-scoring
 * candidate wins.
 */
export async function generateDraft(
  env: AiEnv,
  opts: GenerateOptions,
): Promise<{
  draft: AIPostDraft;
  provider: 'workers-ai' | 'gemini';
  score: number;
  words: number;
  target: number;
  /** True when the model returned noticeably less than requested. */
  short: boolean;
}> {
  const prompt = buildPrompt(opts);

  const providers: { name: 'workers-ai' | 'gemini'; run: () => Promise<string> }[] = [];
  if (env.AI) providers.push({ name: 'workers-ai', run: () => runWorkersAi(env, prompt) });
  if (env.GEMINI_API_KEY) providers.push({ name: 'gemini', run: () => runGemini(env, prompt) });

  if (providers.length === 0) {
    throw new Error('Belum ada penyedia AI yang dikonfigurasi.');
  }

  const errors: string[] = [];
  const targetWords = LENGTH_TARGET[opts.length ?? 'medium'];
  let best: { draft: AIPostDraft; provider: 'workers-ai' | 'gemini'; score: number } | null = null;

  for (const provider of providers) {
    try {
      const raw = await provider.run();
      const parsed = parseModelJson(raw);

      if (!parsed) {
        errors.push(`${provider.name}: respons bukan JSON valid`);
        continue;
      }

      const draft = normalizeDraft(parsed, opts);

      if (draft.content.length < 200) {
        errors.push(`${provider.name}: konten terlalu pendek`);
        continue;
      }

      const score = markdownScore(draft.content, targetWords);

      // Reject drafts that are structurally unusable: a wall of text with no H2
      // sections, or one that is wildly short for the requested length.
      const hasSections = (draft.content.match(/^## /gm) ?? []).length >= 2;
      const longEnough = wordCount(draft.content) >= targetWords * 0.4;
      const usable = hasSections && longEnough;

      if (!best || (usable && score > best.score)) {
        best = { draft, provider: provider.name, score };
      }

      // Good enough on both axes — no need to spend another provider call.
      if (usable && wordCount(draft.content) >= targetWords * 0.7) break;
    } catch (err) {
      errors.push(`${provider.name}: ${err instanceof Error ? err.message : 'gagal'}`);
    }
  }

  if (!best) {
    throw new Error(errors.join(' · ') || 'Model tidak menghasilkan artikel yang bisa dipakai.');
  }

  let words = wordCount(best.draft.content);

  /**
   * One continuation pass.
   *
   * The instruct models on Workers AI reliably stop far short of a long target —
   * a "1400 word" request comes back around 400 words. Asking again for the same
   * article does not help; asking for *additional sections* does. So when the
   * result is under 70% of target, one follow-up call appends material before the
   * conclusion, and only replaces the body if it actually made it longer.
   *
   * Bounded to a single extra call per article on purpose: latency per post is
   * already ~30s, and a loop here would turn a 187-post batch into hours.
   */
  if (words < targetWords * 0.7 && env.AI) {
    try {
      const existing = best.draft.content;
      const headings = (existing.match(/^##\s+(.+)$/gm) ?? []).map((h) =>
        h.replace(/^##\s+/, '').trim(),
      );

      const extensionPrompt = `Kamu penulis konten SEO berbahasa Indonesia.

Artikel berikut sudah ada tetapi terlalu pendek: ${words} kata, sedangkan targetnya ${targetWords} kata.

TOPIK: ${opts.topic}
SUDah ADA bagian ini: ${headings.join(' | ')}

TUGAS
Tulis ${Math.max(2, Math.round((targetWords - words) / 200))} bagian "## " BARU yang belum ada di daftar di atas, untuk melengkapi artikel.
- Jangan mengulang bagian yang sudah ada.
- Jangan menulis ulang artikel lama, jangan menulis pembuka atau kesimpulan.
- Setiap bagian: 4–6 kalimat, konkret, berisi contoh atau langkah praktis.
- Setiap heading di barisnya sendiri, lalu paragraf di baris berikutnya.
- Bahasa Indonesia, sapa pembaca dengan "kamu".
- Panjang total minimal ${Math.max(300, targetWords - words)} kata.

Balas HANYA dengan objek JSON: {"content": "markdown bagian baru, newline sebagai \\n"}`;

      const extraRaw = await runWorkersAi(env, extensionPrompt);
      const extraParsed = parseModelJson(extraRaw);
      const extra = normalizeMarkdown(String(extraParsed?.content ?? ''));

      if (extra.length > 200) {
        // Insert before the closing "## Kesimpulan" so the article still ends
        // with the conclusion rather than trailing off mid-topic.
        const closeIdx = existing.search(/^##\s+Kesimpulan\s*$/im);
        const merged =
          closeIdx === -1
            ? `${existing.trimEnd()}\n\n${extra.trim()}`
            : `${existing.slice(0, closeIdx).trimEnd()}\n\n${extra.trim()}\n\n${existing.slice(closeIdx)}`;

        const mergedWords = wordCount(merged);
        if (mergedWords > words) {
          best.draft.content = merged;
          words = mergedWords;
        }
      }
    } catch (err) {
      // A failed continuation must not lose the article we already have.
      console.error('ai continuation failed', opts.topic, err);
    }
  }

  return {
    ...best,
    words,
    target: targetWords,
    short: words < targetWords * 0.6,
  };
}
