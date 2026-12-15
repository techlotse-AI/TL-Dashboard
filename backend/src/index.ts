import express from 'express';
import path from 'path';
import { config } from './config';
import { logger } from './logger';
import { loadSettings, getPublicConfig } from './services/settingsService';

import healthRouter      from './routes/health';
import weatherRouter     from './routes/weather';
import transportRouter   from './routes/transport';
import calendarRouter    from './routes/calendar';
import holidaysRouter    from './routes/holidays';
import rssRouter         from './routes/rss';
import metarRouter       from './routes/metar';
import settingsRouter    from './routes/settings';

// Load persisted user settings before anything else
loadSettings();

const app = express();
app.disable('x-powered-by');

// ── Host allowlist (DNS-rebinding protection) ────────────────────────────────
// The API has no authentication. Without a Host check, a web page on any
// attacker domain can rebind its DNS to this server's LAN address and then
// read and write the API as if it were same-origin. Set ALLOWED_HOSTS to the
// names/addresses the dashboard is reached by. Loopback is always allowed so
// the container HEALTHCHECK keeps working.
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
const allowedHosts = config.allowedHosts
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

function hostAllowed(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.toLowerCase();
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
  if (LOOPBACK.includes(name)) return true;
  // An entry with a port must match exactly; an entry without one matches any port
  return allowedHosts.some((entry) => entry === host || entry === name);
}

if (allowedHosts.length > 0) {
  app.use((req, res, next) => {
    if (hostAllowed(req.get('host'))) return next();
    logger.warn(`Rejected request for unknown Host "${(req.get('host') ?? '').slice(0, 100)}"`);
    res.status(421).type('text/plain').send('Misdirected request');
  });
}

// ── Security headers ─────────────────────────────────────────────────────────
// Google Fonts is the only third-party origin the page uses.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

app.use((_req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  next();
});

// No CORS middleware: the SPA is served from this same origin, so no
// cross-origin access is needed — and none is granted.
app.use(express.json({ limit: '16kb' }));

// Request logging
app.use((req, _res, next) => {
  logger.debug(`${req.method} ${req.path}`);
  next();
});

// ── API Routes ──────────────────────────────────────────────────────────────
app.use('/api/health',      healthRouter);
app.use('/api/weather',     weatherRouter);
app.use('/api/transport',   transportRouter);
app.use('/api/calendar',    calendarRouter);
app.use('/api/holidays',    holidaysRouter);
app.use('/api/rss',         rssRouter);
app.use('/api/metar',       metarRouter);
app.use('/api/settings',    settingsRouter);

// ── Config endpoint — effective config without secrets ───────────────────────
app.get('/api/config', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getPublicConfig());
});

// ── API 404 — catch unmatched /api/* before static fallback ──────────────────
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ── Static: React SPA ─────────────────────────────────────────────────────────
// In the Docker image the frontend build is copied to /app/public.
// Locally (dev) this folder won't exist, which is fine — Express skips it silently.
const frontendDist = path.resolve(__dirname, '../public');
app.use(express.static(frontendDist, { maxAge: '1y', immutable: true, index: false }));

// SPA fallback — any unmatched GET returns index.html
// Express v5 requires an explicit path parameter (wildcard '*' alone is deprecated)
app.get('/{*path}', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(frontendDist, 'index.html'));
});

// ── Global error handler ─────────────────────────────────────────────────────
app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  // body-parser errors (malformed JSON, oversized body) are client errors
  if (err.status && err.status >= 400 && err.status < 500) {
    res.status(err.status).json({ error: err.type === 'entity.too.large' ? 'Request body too large' : 'Bad request' });
    return;
  }
  logger.error(`Unhandled error: ${err.message}`, err);
  res.status(500).json({ error: 'Internal server error' });
});

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(config.port, () => {
  logger.info(`TL-Dashboard API listening on port ${config.port} (${config.nodeEnv})`);
  logger.info(`Timezone: ${config.timezone}`);
  logger.info(`Station: ${config.transport.stationName}`);
  if (allowedHosts.length === 0) {
    logger.warn('ALLOWED_HOSTS is not set — any Host header is accepted. Set it to the names/IPs the dashboard is reached by (protects against DNS rebinding).');
  } else {
    logger.info(`Allowed hosts: ${allowedHosts.join(', ')} (+ loopback)`);
  }
});

export default app;
