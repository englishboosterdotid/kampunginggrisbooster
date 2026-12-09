export const prerender = false;

import type { APIRoute } from 'astro';
import { aiConfigured, generateDraft, type GenerateOptions } from '../../../lib/ai';
import { getDb, getSettings } from '../../../lib/db';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export const POST: APIRoute = async ({ request, locals }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  const topic = str(body.topic, 400);
  if (topic.length < 5) {
    return json({ error: 'Tulis topik minimal 5 karakter.', fields: { topic: 'Topik terlalu pendek.' } }, 422);
  }

  const opts: GenerateOptions = {
    topic,
    category: str(body.category, 60) || 'Tips Belajar',
    tone: str(body.tone, 80),
    audience: str(body.audience, 120),
    keywords: str(body.keywords, 200),
    length: body.length === 'short' || body.length === 'long' ? body.length : 'medium',
    language: body.language === 'en' ? 'en' : 'id',
  };

  const env = locals.runtime?.env ?? {};

  // A Gemini key stored in D1 (via /admin/settings) takes precedence over the
  // environment variable, matching how ImageKit credentials resolve.
  let geminiKey = env.GEMINI_API_KEY;
  try {
    const settings = await getSettings(getDb(locals));
    if (settings.gemini_api_key) geminiKey = settings.gemini_api_key;
  } catch {
    // DB unavailable — fall back to the env value.
  }

  const aiEnv = { AI: env.AI, GEMINI_API_KEY: geminiKey };

  if (!aiConfigured(aiEnv)) {
    return json(
      {
        error:
          'Belum ada penyedia AI yang aktif. Tambahkan Workers AI binding atau Gemini API key di Pengaturan.',
        code: 'no_provider',
      },
      503,
    );
  }

  try {
    const result = await generateDraft(aiEnv, opts);
    return json({
      ok: true,
      provider: result.provider,
      draft: result.draft,
      words: result.words,
      target: result.target,
      short: result.short,
    });
  } catch (err) {
    console.error('ai generate failed', err);
    return json(
      {
        error: err instanceof Error ? err.message : 'Gagal membuat artikel.',
        code: 'generation_failed',
      },
      502,
    );
  }
};
