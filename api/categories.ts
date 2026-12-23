/// <reference types="node" />
import type { ServerlessRequest, ServerlessResponse } from './admin-action';

/**
 * Vercel Serverless & Vite Dev/Preview API Route: GET /api/categories
 * Public storefront categories proxy supporting both legacy JWT and new sb_secret_/sb_publishable_ keys.
 */
function buildReadHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: key };
  if (key.startsWith('eyJ') && key.split('.').length === 3) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export default async function handler(req: ServerlessRequest, res: ServerlessResponse) {
  res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method Not Allowed. Use GET.' });
  }

  try {
    const rawUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
      .trim()
      .replace(/^["']|["']$/g, '');
    let supabaseUrl = '';
    if (rawUrl) {
      try {
        const parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
        if (parsed.hostname === 'supabase.com' || parsed.hostname === 'app.supabase.com') {
          const m = parsed.pathname.match(/\/project\/([a-z0-9]+)/i);
          supabaseUrl = m?.[1] ? `https://${m[1]}.supabase.co` : parsed.origin;
        } else {
          supabaseUrl = parsed.origin;
        }
      } catch {
        supabaseUrl = rawUrl.replace(/\/+$/, '');
      }
    }
    const key = (
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim();

    if (!supabaseUrl.startsWith('http') || !key) {
      return res.status(200).json({ categories: [] });
    }

    const resp = await fetch(`${supabaseUrl}/rest/v1/categories?select=*`, {
      headers: buildReadHeaders(key),
    });

    const data = await resp.json().catch(() => []);
    if (!resp.ok) {
      return res.status(resp.status >= 400 ? resp.status : 500).json({
        categories: [],
        error:
          data?.message || data?.error || `Supabase categories query failed (HTTP ${resp.status})`,
      });
    }

    return res.status(200).json({
      categories: Array.isArray(data) ? data : [],
    });
  } catch (err: any) {
    return res
      .status(500)
      .json({ categories: [], error: err?.message || 'Failed to fetch categories' });
  }
}
