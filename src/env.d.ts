/// <reference types="astro/client" />

type CloudflareRuntime = import('@astrojs/cloudflare').Runtime<Env>;

interface Env {
  DB: D1Database;
  SESSION_SECRET: string;
  SETUP_TOKEN?: string;
  SITE_URL?: string;

  IMAGEKIT_PUBLIC_KEY?: string;
  IMAGEKIT_PRIVATE_KEY?: string;
  IMAGEKIT_URL_ENDPOINT?: string;
  IMAGEKIT_FOLDER?: string;

  /** Workers AI binding (optional — the post generator degrades gracefully without it). */
  AI?: Ai;
  /** Optional direct Gemini key, used when the AI binding is unavailable. */
  GEMINI_API_KEY?: string;
  MIDTRANS_SERVER_KEY?: string;
  MIDTRANS_CLIENT_KEY?: string;
  MIDTRANS_IS_PRODUCTION?: string;
}

type SessionUser = {
  id: number;
  email: string;
  name: string;
  role: string;
};

declare namespace App {
  interface Locals extends CloudflareRuntime {
    user: SessionUser | null;
    session: { uid: number; exp: number } | null;
  }
}
