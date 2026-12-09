export const prerender = false;

import type { APIRoute } from 'astro';
import { sessionCookie } from '../../../lib/auth';

export const POST: APIRoute = async ({ cookies, url }) => {
  cookies.delete(sessionCookie.name, { path: '/' });
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};

export const GET: APIRoute = async ({ redirect }) => redirect('/admin/login', 302);
