import { Router, Request, Response } from 'express';
import { fetchMetar } from '../services/metarService';
import { getEffectiveConfig } from '../services/settingsService';
import { logger } from '../logger';

const router = Router();

/**
 * GET /api/metar — decoded METAR for the configured ICAO code.
 *
 * The airport comes only from settings/env. There is no ?icao= override: an
 * unauthenticated query parameter let any client bypass the cache and trigger
 * up to three upstream requests per arbitrary code.
 */
router.get('/', async (_req: Request, res: Response) => {
  const icao = String(getEffectiveConfig().metarIcao || '').trim().toUpperCase();

  if (!icao) {
    res.status(400).json({ error: 'No ICAO code configured. Set METAR_ICAO or configure it in Settings.' });
    return;
  }

  if (!/^[A-Z0-9]{3,4}$/.test(icao)) {
    res.status(400).json({ error: 'The configured ICAO code is invalid. It must be 3–4 alphanumeric characters.' });
    return;
  }

  try {
    const data = await fetchMetar(icao);
    res.json(data);
  } catch (err) {
    logger.error(`METAR route error for ${icao}: ${(err as Error)?.message ?? err}`);
    res.status(502).json({ error: `METAR for ${icao} is temporarily unavailable` });
  }
});

export default router;
