/**
 * Request-trust checks for an API without authentication.
 *
 * Two threats from a web page opened in a browser on the LAN:
 *
 *  1. Cross-site requests (CSRF). Settings writes must be `application/json`
 *     (which forces a CORS preflight the server never approves) AND must come
 *     from the dashboard's own origin — judged by the browser-computed
 *     `Sec-Fetch-Site` header, which a reverse proxy rewriting `Host` does not
 *     affect.
 *
 *  2. DNS rebinding. The attacker's page rebinds its own domain to the
 *     dashboard's LAN address and becomes "same-origin" — but the Host header
 *     it sends is still the attacker's domain. So requests are only served
 *     for trusted Host names:
 *       - ALLOWED_HOSTS set   → exactly those (plus loopback)
 *       - ALLOWED_HOSTS unset → loopback, IP literals, and names that cannot be
 *         registered in public DNS (single-label names, .local, .lan,
 *         .home.arpa, .internal, .localdomain). A public name such as
 *         dashboard.example.com must be listed in ALLOWED_HOSTS.
 */
import type { Request } from 'express';
import { config } from './config';

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const PRIVATE_SUFFIXES = ['.local', '.lan', '.home.arpa', '.internal', '.localdomain'];

/** Lower-cased, trailing-dot-free `host[:port]` split into name and full form. */
function parseHost(value: string): { name: string; full: string } | null {
  const v = value.trim().toLowerCase();
  if (!v) return null;
  let name: string;
  let port = '';
  if (v.startsWith('[')) {
    const end = v.indexOf(']');
    if (end < 0) return null;
    name = v.slice(0, end + 1);
    port = v.slice(end + 1);
  } else {
    const i = v.lastIndexOf(':');
    name = i >= 0 ? v.slice(0, i) : v;
    port = i >= 0 ? v.slice(i) : '';
  }
  name = name.replace(/\.+$/, '');
  if (port && !/^:\d{1,5}$/.test(port)) return null;
  if (!name) return null;
  return { name, full: name + port };
}

const configured = config.allowedHosts
  .split(',')
  .map((h) => parseHost(h))
  .filter((h): h is { name: string; full: string } => h !== null);

export const allowedHostsConfigured = configured.length > 0;
export const allowedHostsList = configured.map((h) => h.full);

function isIpLiteral(name: string): boolean {
  if (name.startsWith('[') && name.endsWith(']')) return true;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(name);
}

function isNonPublicName(name: string): boolean {
  if (!name.includes('.')) return true;               // single-label: "dashboard", "raspberrypi"
  return PRIVATE_SUFFIXES.some((s) => name.endsWith(s));
}

/** Is this Host header one the dashboard may answer? */
export function hostAllowed(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const h = parseHost(hostHeader);
  if (!h) return false;
  if (LOOPBACK_NAMES.has(h.name)) return true;
  if (allowedHostsConfigured) {
    // An entry with a port must match exactly; an entry without one matches any port
    return configured.some((e) => (e.full === e.name ? e.name === h.name : e.full === h.full));
  }
  return isIpLiteral(h.name) || isNonPublicName(h.name);
}

/**
 * Is this state-changing request from the dashboard's own page?
 * Modern browsers send Sec-Fetch-Site; use it. Without it (older browsers,
 * scripts), fall back to Origin: absent is fine (non-browser client), present
 * must name a trusted host.
 */
export function isSameOriginWrite(req: Request): boolean {
  const site = req.get('sec-fetch-site');
  if (site) return site === 'same-origin' || site === 'none';
  const origin = req.get('origin');
  if (!origin) return true;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false; // includes Origin: null
  }
  const reqHost = (req.get('host') ?? '').toLowerCase();
  return originHost.toLowerCase() === reqHost || hostAllowed(originHost);
}
