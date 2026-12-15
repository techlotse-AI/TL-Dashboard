/**
 * Persistent settings service.
 *
 * Saves user-configured overrides to DATA_PATH/settings.json.
 * Every field is optional — unset fields fall back to the env-var defaults
 * in config.ts via getEffectiveConfig().
 *
 * Security model (the API has no authentication by design):
 *  - Every write goes through validateSettingsUpdate(): an explicit allowlist
 *    of keys, each with a type and range check. Unknown keys are rejected, so
 *    nothing an attacker sends can reach the settings file unvalidated.
 *  - The same validators run over settings.json at load time, so a file
 *    written by an older version (or by hand) cannot brick the dashboard.
 *  - calendarIcalUrl is a bearer secret (Google's "secret address"). It is
 *    write-only: getPublicConfig() never returns it, only whether one is set.
 */
import fs from 'fs';
import path from 'path';
import { config } from '../config';
import { logger } from '../logger';

export interface SavedSettings {
  timezone?: string;
  weatherLat?: string;
  weatherLon?: string;
  stationName?: string;
  commuteToStation?: string;
  calendarIcalUrl?: string;
  calendarDisplayDays?: number;
  holidayCountry?: string;
  holidayTown1?: string;
  holidayTown2?: string;
  holidaysMaxItems?: number;
  rssFeeds?: string;
  rssItemDurationSeconds?: number;
  metarIcao?: string;
  // Per-widget scale (1.0 = 100%)
  scaleClock?: number;
  scaleWeather?: number;
  scaleTransport?: number;
  scaleCalendar?: number;
  scaleHolidays?: number;
  scaleMetar?: number;
  scaleNewsTicker?: number;
}

/** Internal effective config — includes secrets. Never send this to a client. */
export interface EffectiveConfig {
  timezone: string;
  stationName: string;
  weatherLat: string;
  weatherLon: string;
  commuteToStation: string;
  calendarIcalUrl: string;
  calendarDisplayDays: number;
  holidayCountry: string;
  holidayTown1: string;
  holidayTown2: string;
  holidaysMaxItems: number;
  rssFeeds: string;
  rssItemDurationSeconds: number;
  metarIcao: string;
  // Per-widget scale (1.0 = 100%)
  scaleClock: number;
  scaleWeather: number;
  scaleTransport: number;
  scaleCalendar: number;
  scaleHolidays: number;
  scaleMetar: number;
  scaleNewsTicker: number;
  // read-only (not overridable from UI)
  refreshWeatherMinutes: number;
  refreshTransportSeconds: number;
  refreshCalendarMinutes: number;
  refreshRssMinutes: number;
  metarRefreshMinutes: number;
}

/** What /api/config returns: the effective config minus secrets. */
export type PublicConfig = Omit<EffectiveConfig, 'calendarIcalUrl'> & {
  calendarIcalConfigured: boolean;
  /** Where the iCal URL comes from — the Settings panel can only remove a 'settings' one. */
  calendarIcalSource: 'settings' | 'env' | 'none';
};

// ── Validation ────────────────────────────────────────────────────────────────

type Validator = (v: unknown) => { value: string | number } | { error: string };

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function text(maxLen: number, opts: { allowEmpty?: boolean; pattern?: RegExp; upper?: boolean; hint?: string } = {}): Validator {
  return (v) => {
    if (typeof v !== 'string') return { error: 'must be a string' };
    let s = v.trim();
    if (!s && !opts.allowEmpty) return { error: 'must not be empty' };
    if (s.length > maxLen) return { error: `must be at most ${maxLen} characters` };
    if (CONTROL_CHARS.test(s)) return { error: 'must not contain control characters' };
    if (opts.upper) s = s.toUpperCase();
    if (s && opts.pattern && !opts.pattern.test(s)) return { error: opts.hint ?? 'has an invalid format' };
    return { value: s };
  };
}

function int(min: number, max: number): Validator {
  return (v) => {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isInteger(n)) return { error: 'must be a whole number' };
    if (n < min || n > max) return { error: `must be between ${min} and ${max}` };
    return { value: n };
  };
}

function decimal(min: number, max: number): Validator {
  return (v) => {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n)) return { error: 'must be a number' };
    if (n < min || n > max) return { error: `must be between ${min} and ${max}` };
    return { value: n };
  };
}

/** Coordinates are stored as strings (that is what Open-Meteo is sent). */
function coordinate(limit: number): Validator {
  const num = decimal(-limit, limit);
  return (v) => {
    const r = num(v);
    return 'error' in r ? r : { value: String(r.value) };
  };
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** http(s) only, no embedded credentials beyond what the URL itself carries. */
export function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname;
  } catch {
    return false;
  }
}

const VALIDATORS: Record<keyof SavedSettings, Validator> = {
  timezone: (v) => {
    const r = text(64)(v);
    if ('error' in r) return r;
    return isValidTimeZone(String(r.value)) ? r : { error: 'is not a valid IANA timezone (e.g. Europe/Zurich)' };
  },
  weatherLat: coordinate(90),
  weatherLon: coordinate(180),
  stationName: text(100),
  commuteToStation: text(100, { allowEmpty: true }),
  calendarIcalUrl: (v) => {
    const r = text(2048)(v);
    if ('error' in r) return r;
    return isHttpUrl(String(r.value)) ? r : { error: 'must be an http(s) URL' };
  },
  calendarDisplayDays: int(1, 365),
  holidayCountry: text(2, { pattern: /^[A-Z]{2}$/, upper: true, hint: 'must be a 2-letter country code' }),
  // ISO 3166-2 subdivision, with or without the country prefix: ZH, CH-ZH, BY, DE-BY, AT-9
  holidayTown1: text(6, { allowEmpty: true, pattern: /^(?:[A-Z]{2}-)?[A-Z0-9]{1,3}$/, upper: true, hint: 'must be a region code such as ZH or DE-BY' }),
  holidayTown2: text(6, { allowEmpty: true, pattern: /^(?:[A-Z]{2}-)?[A-Z0-9]{1,3}$/, upper: true, hint: 'must be a region code such as ZH or DE-BY' }),
  holidaysMaxItems: int(1, 50),
  rssFeeds: (v) => {
    if (typeof v !== 'string') return { error: 'must be a string' };
    if (v.length > 16384) return { error: 'is too long' };
    // Commas, newlines or whitespace separate feeds (env values may be multi-line)
    const feeds = v.split(/[\s,]+/).map((f) => f.trim()).filter(Boolean);
    if (feeds.length === 0) return { error: 'must contain at least one feed URL' };
    if (feeds.length > 20) return { error: 'must contain at most 20 feeds' };
    const bad = feeds.find((f) => f.length > 2048 || !isHttpUrl(f));
    if (bad) return { error: 'must be http(s) URLs separated by commas' };
    return { value: feeds.join(',') };
  },
  rssItemDurationSeconds: int(3, 120),
  metarIcao: text(4, { pattern: /^[A-Z0-9]{3,4}$/, upper: true, hint: 'must be a 3–4 character ICAO code' }),
  scaleClock: decimal(0.5, 2),
  scaleWeather: decimal(0.5, 2),
  scaleTransport: decimal(0.5, 2),
  scaleCalendar: decimal(0.5, 2),
  scaleHolidays: decimal(0.5, 2),
  scaleMetar: decimal(0.5, 2),
  scaleNewsTicker: decimal(0.5, 2),
};

/** Keys where an empty string means "remove the override, fall back to env". */
const CLEARABLE = new Set<keyof SavedSettings>(['calendarIcalUrl', 'rssFeeds']);

const KNOWN_KEYS = new Set(Object.keys(VALIDATORS));

export type SettingsUpdate =
  | { ok: true; set: SavedSettings; clear: (keyof SavedSettings)[] }
  | { ok: false; errors: string[] };

/**
 * Validate an untrusted settings update. Only allowlisted keys with valid
 * values pass; anything else is reported, and nothing is applied.
 */
export function validateSettingsUpdate(input: unknown): SettingsUpdate {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['body must be a JSON object'] };
  }
  const errors: string[] = [];
  const set: Record<string, string | number> = {};
  const clear: (keyof SavedSettings)[] = [];

  for (const key of Object.keys(input)) {
    if (!KNOWN_KEYS.has(key)) {
      errors.push(`${key.slice(0, 40)}: unknown setting`);
      continue;
    }
    const k = key as keyof SavedSettings;
    const raw = (input as Record<string, unknown>)[key];
    if (CLEARABLE.has(k) && typeof raw === 'string' && raw.trim() === '') {
      clear.push(k);
      continue;
    }
    const r = VALIDATORS[k](raw);
    if ('error' in r) errors.push(`${k} ${r.error}`);
    else set[k] = r.value;
  }

  return errors.length ? { ok: false, errors } : { ok: true, set: set as SavedSettings, clear };
}

/** Keep only valid entries from persisted settings; report what was dropped. */
function sanitizePersisted(input: unknown): SavedSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const out: Record<string, string | number> = {};
  for (const key of Object.keys(input)) {
    if (!KNOWN_KEYS.has(key)) {
      logger.warn(`settings.json: ignoring unknown key "${key.slice(0, 40)}"`);
      continue;
    }
    const r = VALIDATORS[key as keyof SavedSettings]((input as Record<string, unknown>)[key]);
    if ('error' in r) logger.warn(`settings.json: ignoring invalid ${key} (${r.error})`);
    else out[key] = r.value;
  }
  return out as SavedSettings;
}

// ── Storage ───────────────────────────────────────────────────────────────────

let _settings: SavedSettings = {};

function settingsFilePath(): string {
  return path.join(config.data.path, 'settings.json');
}

export function loadSettings(): void {
  let raw: string;
  try {
    raw = fs.readFileSync(settingsFilePath(), 'utf-8');
  } catch {
    _settings = {};
    logger.info('No saved settings found — using env var defaults');
    return;
  }
  try {
    _settings = sanitizePersisted(JSON.parse(raw));
    logger.info('User settings loaded from file');
  } catch (err) {
    _settings = {};
    logger.error(`settings.json is not valid JSON — ignoring it (${(err as Error).message})`);
  }
  // Files written by older versions were world-readable and may hold the iCal secret
  try {
    fs.chmodSync(settingsFilePath(), 0o600);
  } catch (err) {
    logger.warn(`Could not restrict settings.json to mode 600 (${(err as Error).message})`);
  }
}

/** Apply an already-validated update and persist it (0600 — it can hold a secret). */
export function applySettingsUpdate(set: SavedSettings, clear: (keyof SavedSettings)[]): void {
  const next: SavedSettings = { ..._settings, ...set };
  for (const k of clear) delete next[k];

  fs.mkdirSync(config.data.path, { recursive: true });
  const file = settingsFilePath();
  const body = JSON.stringify(next, null, 2);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    // Atomic: a crash mid-write can never leave a truncated settings.json
    fs.writeFileSync(tmp, body, { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'EACCES' && code !== 'EPERM') throw err;
    // The data directory isn't writable but the file may be (hosts that fixed
    // permissions with chmod on the file only) — fall back to writing in place.
    logger.warn(`Data directory not writable (${code}); writing settings.json in place. Fix with: chown -R 100:101 ./data`);
    fs.writeFileSync(file, body, { encoding: 'utf-8', mode: 0o600 });
    try { fs.chmodSync(file, 0o600); } catch { /* not our file — leave as is */ }
  }
  _settings = next;
  logger.info('User settings saved');
}

export function getEffectiveConfig(): EffectiveConfig {
  const s = _settings;
  return {
    timezone:                  s.timezone                  ?? config.timezone,
    stationName:               s.stationName               ?? config.transport.stationName,
    weatherLat:                s.weatherLat                ?? config.weather.lat,
    weatherLon:                s.weatherLon                ?? config.weather.lon,
    commuteToStation:          s.commuteToStation          ?? config.commute.toStation,
    calendarIcalUrl:           s.calendarIcalUrl           ?? config.calendar.icalUrl,
    calendarDisplayDays:       s.calendarDisplayDays       ?? config.calendar.displayDays,
    holidayCountry:            s.holidayCountry            ?? config.holidays.country,
    holidayTown1:              s.holidayTown1              ?? config.holidays.town1,
    holidayTown2:              s.holidayTown2              ?? config.holidays.town2,
    holidaysMaxItems:          s.holidaysMaxItems          ?? config.holidays.maxItems,
    rssFeeds:                  s.rssFeeds                  ?? config.rss.feeds,
    rssItemDurationSeconds:    s.rssItemDurationSeconds    ?? config.rss.itemDurationSeconds,
    metarIcao:                 s.metarIcao                 ?? config.metar.icao,
    // Per-widget scale — news ticker defaults to 1.25 for better TV legibility
    scaleClock:       s.scaleClock       ?? 1.0,
    scaleWeather:     s.scaleWeather     ?? 1.0,
    scaleTransport:   s.scaleTransport   ?? 1.0,
    scaleCalendar:    s.scaleCalendar    ?? 1.0,
    scaleHolidays:    s.scaleHolidays    ?? 1.0,
    scaleMetar:       s.scaleMetar       ?? 1.0,
    scaleNewsTicker:  s.scaleNewsTicker  ?? 1.25,
    // refresh intervals are env-only
    refreshWeatherMinutes:     config.weather.refreshMinutes,
    refreshTransportSeconds:   config.transport.refreshSeconds,
    refreshCalendarMinutes:    config.calendar.refreshMinutes,
    refreshRssMinutes:         config.rss.refreshMinutes,
    metarRefreshMinutes:       config.metar.refreshMinutes,
  };
}

/** The config the frontend may see — the secret iCal URL is reduced to a flag. */
export function getPublicConfig(): PublicConfig {
  const { calendarIcalUrl, ...rest } = getEffectiveConfig();
  const calendarIcalSource = _settings.calendarIcalUrl ? 'settings' : config.calendar.icalUrl ? 'env' : 'none';
  return { ...rest, calendarIcalConfigured: !!calendarIcalUrl, calendarIcalSource };
}
