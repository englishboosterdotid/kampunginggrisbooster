export const prerender = false;

import type { APIRoute } from 'astro';
import { renderMarkdown } from '../../lib/markdown';

export const POST: APIRoute = async ({ request }) => {
  let body: { content?: string };
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Payload tidak valid.' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  const { html, toc } = renderMarkdown(body.content ?? '');

  return new Response(JSON.stringify({ html, toc }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
};
