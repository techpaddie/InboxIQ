import type { FastifyRequest } from 'fastify';
import type { Config } from './config';

const SPA = new Set(['/', '/login', '/check', '/extract', '/bulk', '/history', '/settings']);

export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'sha256-1p9n8JNb+BD0b/7Bw++2wMMcEehDbc0fSyNEIDnnx28='",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

export function requestPath(url: string) {
  return url.split('?')[0] || '/';
}

export function isSpaPath(url: string) {
  const path = requestPath(url).replace(/\/+$/, '') || '/';
  return SPA.has(path) || /^\/jobs\/\d+$/.test(path);
}

export function requestProto(req: FastifyRequest, cfg: Config) {
  const forwarded = req.headers['x-forwarded-proto'];
  if (cfg.trustProxy && typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  return req.protocol;
}

export function publicOrigin(req: FastifyRequest, cfg: Config) {
  if (cfg.publicUrl) return cfg.publicUrl;
  const host = req.headers.host || `${cfg.host}:${cfg.port}`;
  return `${requestProto(req, cfg)}://${host}`;
}

export function robotsTxt(origin: string) {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /login',
    'Disallow: /check',
    'Disallow: /extract',
    'Disallow: /bulk',
    'Disallow: /history',
    'Disallow: /jobs',
    'Disallow: /settings',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

export function sitemapXml(origin: string) {
  const lastmod = new Date().toISOString().slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${origin}/</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`;
}

export function cacheControl(url: string) {
  const path = requestPath(url);
  if (path.startsWith('/api')) return 'no-store';
  if (path.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  if (/\.(?:png|ico|svg|webmanifest|woff2?)$/i.test(path) || path === '/theme-init.js') return 'public, max-age=86400';
  if (path === '/robots.txt' || path === '/sitemap.xml') return 'public, max-age=3600';
  return 'no-cache';
}

export function robotsTag(path: string, authenticated: boolean) {
  const clean = path.replace(/\/+$/, '') || '/';
  if (clean === '/' && !authenticated) return 'index,follow';
  return 'noindex,nofollow';
}
