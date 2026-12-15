/**
 * Simple in-memory TTL cache backed by node-cache.
 * Each API service uses a named cache with its own TTL.
 *
 * withCache() also:
 *  - coalesces concurrent misses for the same key into one upstream request
 *    (several displays/tabs polling at once must not multiply outbound calls)
 *  - remembers a failure for a short time, so a broken upstream is not
 *    hammered on every poll while it is down
 */
import NodeCache from 'node-cache';

const caches: Map<string, NodeCache> = new Map();
const cacheNames: WeakMap<NodeCache, string> = new WeakMap();
const inFlight: Map<string, Promise<unknown>> = new Map();
const failures: Map<string, { error: unknown; until: number }> = new Map();

/** How long a failed fetch is remembered before the upstream is tried again. */
const FAILURE_TTL_MS = 30_000;

export function getCache(name: string, ttlSeconds: number): NodeCache {
  if (!caches.has(name)) {
    const c = new NodeCache({
      stdTTL: ttlSeconds,
      checkperiod: Math.ceil(ttlSeconds / 2),
      // Values are never mutated by callers; cloning large payloads is wasted work
      useClones: false,
      maxKeys: 500,
    });
    caches.set(name, c);
    cacheNames.set(c, name);
  }
  return caches.get(name)!;
}

export async function withCache<T>(
  cache: NodeCache,
  key: string,
  fetcher: () => Promise<T>,
): Promise<T> {
  const cached = cache.get<T>(key);
  if (cached !== undefined) return cached;

  // Scope in-flight/failure tracking per named cache
  const scoped = `${cacheNames.get(cache) ?? '?'}:${key}`;

  const failed = failures.get(scoped);
  if (failed) {
    if (failed.until > Date.now()) throw failed.error;
    failures.delete(scoped);
  }

  const pending = inFlight.get(scoped) as Promise<T> | undefined;
  if (pending) return pending;

  const p = (async () => {
    try {
      const fresh = await fetcher();
      failures.delete(scoped);
      try {
        cache.set(key, fresh);
      } catch {
        // maxKeys reached — serve the value uncached rather than fail
      }
      return fresh;
    } catch (err) {
      failures.set(scoped, { error: err, until: Date.now() + FAILURE_TTL_MS });
      throw err;
    } finally {
      inFlight.delete(scoped);
    }
  })();

  inFlight.set(scoped, p);
  return p;
}
