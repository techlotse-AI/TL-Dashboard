/**
 * RSS news ticker service.
 * Parses one or more RSS/Atom feeds and returns a flat list of headlines.
 * Feed URLs come from the Settings panel, falling back to RSS_FEEDS (comma-separated).
 *
 * Feeds are fetched with fetchTextBounded() (size cap, hard deadline, limited
 * redirects) and only then handed to the parser — rss-parser's own parseURL()
 * buffers without limit and its timeout does not abort the transfer.
 */
import Parser from 'rss-parser';
import { config } from '../config';
import { getEffectiveConfig } from './settingsService';
import { getCache, withCache } from './cache';
import { fetchTextBounded, hostOf } from './http';
import { logger } from '../logger';

const FEED_MAX_BYTES = 2 * 1024 * 1024;
const MAX_FEEDS = 10;

const parser = new Parser();

export interface NewsItem {
  title: string;
  link: string;
  pubDate: string | null;
  source: string;
}

export interface RssData {
  items: NewsItem[];
  fetchedAt: string;
}

const cache = getCache('rss', config.rss.refreshMinutes * 60);

/** Feed fields can be objects (e.g. Atom `type="xhtml"` titles) — only ever return text. */
function asText(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

function safeLink(v: unknown): string {
  const s = asText(v);
  return /^https?:\/\//i.test(s) ? s : '';
}

export async function fetchRssFeeds(): Promise<RssData> {
  const feeds = getEffectiveConfig().rssFeeds
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean)
    .slice(0, MAX_FEEDS);

  return withCache(cache, `rss-${feeds.join(',')}`, async () => {
    logger.info(`Fetching ${feeds.length} RSS feed(s)`);

    const results = await Promise.allSettled(
      feeds.map(async (url) => {
        const xml = await fetchTextBounded(url, {
          maxBytes: FEED_MAX_BYTES,
          timeoutMs: 15_000,
          accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8',
        });
        const feed = await parser.parseString(xml);
        const source = asText(feed.title) || hostOf(url);
        return (feed.items ?? []).slice(0, config.rss.maxItems).map((item) => ({
          title: asText(item.title),
          link: safeLink(item.link),
          pubDate: asText(item.pubDate) || asText(item.isoDate) || null,
          source,
        }));
      }),
    );

    const items: NewsItem[] = [];
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') {
        items.push(...result.value.filter((it) => it.title));
      } else {
        logger.warn(`RSS fetch failed for ${hostOf(feeds[i])}: ${(result.reason as Error)?.message ?? result.reason}`);
      }
    });

    // Sort by date descending, newest first
    items.sort((a, b) => {
      if (!a.pubDate) return 1;
      if (!b.pubDate) return -1;
      return new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime();
    });

    return {
      items: items.slice(0, config.rss.maxItems * feeds.length),
      fetchedAt: new Date().toISOString(),
    };
  });
}
