export const DEFAULT_TIMEZONE = 'Europe/Zurich';

/**
 * Return `tz` if the browser recognises it, otherwise the default.
 * An invalid timezone (from an old settings file or a bad env value) would
 * make date-fns-tz throw on every render and take the widget down.
 */
export function safeTimeZone(tz: string | undefined | null): string {
  if (!tz) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}
