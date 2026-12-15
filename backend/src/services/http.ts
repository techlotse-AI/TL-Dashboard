/**
 * Bounded HTTP fetch for URLs that come from settings (iCal URL, RSS feeds).
 *
 * Those URLs are user-configurable, so the fetch is constrained:
 *  - http(s) only (no file:, data:, ftp: …)
 *  - a hard byte cap, enforced while streaming, so a huge or endless response
 *    cannot exhaust memory or crash the process
 *  - a total deadline that aborts the transfer (axios' own `timeout` is idle-only)
 *  - a small redirect limit, http(s) only on every hop, and no https → http downgrade
 *
 * Internal / LAN hosts are deliberately NOT blocked: a self-hosted calendar on
 * the LAN (Nextcloud, Radicale …) is a legitimate source. The trade-off — anyone
 * who can change settings can make the server fetch a LAN URL — is documented in
 * README "Security"; it is why the dashboard belongs on a trusted network.
 * Response bodies are never echoed back to clients — callers only expose parsed,
 * typed fields.
 */
import axios from 'axios';
import { isHttpUrl } from './settingsService';

export interface BoundedFetchOptions {
  maxBytes: number;
  timeoutMs: number;
  accept?: string;
  maxRedirects?: number;
}

export async function fetchTextBounded(url: string, opts: BoundedFetchOptions): Promise<string> {
  if (!isHttpUrl(url)) throw new Error('Refusing to fetch a non-http(s) URL');
  const startedSecure = new URL(url).protocol === 'https:';

  const res = await axios.get(url, {
    // Re-check every redirect hop (Node http adapter only)
    beforeRedirect: (options: Record<string, unknown>) => {
      const protocol = String(options.protocol ?? '');
      if (protocol !== 'https:' && protocol !== 'http:') throw new Error('Redirect to a non-http(s) URL refused');
      if (startedSecure && protocol === 'http:') throw new Error('Redirect from https to http refused');
    },
    responseType: 'text',
    // Treat the body as opaque text — never let axios JSON-parse it
    transformResponse: [(d) => d],
    timeout: opts.timeoutMs,
    signal: AbortSignal.timeout(opts.timeoutMs),
    maxContentLength: opts.maxBytes,
    maxBodyLength: opts.maxBytes,
    maxRedirects: opts.maxRedirects ?? 3,
    headers: opts.accept ? { Accept: opts.accept } : undefined,
  });

  if (typeof res.data !== 'string') throw new Error('Unexpected response type');
  return res.data;
}

/** Safe description of a URL for logs — host only, never path or query (they can be secrets). */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'invalid-url';
  }
}
