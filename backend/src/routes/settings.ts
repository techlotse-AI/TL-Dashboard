import { Router, Request, Response } from 'express';
import { validateSettingsUpdate, applySettingsUpdate } from '../services/settingsService';
import { isSameOriginWrite } from '../security';
import { logger } from '../logger';

const router = Router();

/**
 * POST /api/settings — validate and persist a partial settings update.
 *
 * There is deliberately no GET: the frontend reads the (secret-free) effective
 * config from /api/config, and the saved file can hold the private iCal URL.
 *
 * Cross-site protection (the API has no authentication):
 *  - only `application/json` bodies are accepted, so a plain HTML form or a
 *    `text/plain` fetch from another site cannot write settings without a CORS
 *    preflight — and the server answers no preflight (no CORS middleware);
 *  - the request must come from the dashboard's own page (Sec-Fetch-Site,
 *    falling back to Origin — see security.ts). This keeps working behind a
 *    reverse proxy that rewrites Host, and in the Vite dev proxy.
 *  - DNS rebinding (attacker page made same-origin) is handled by the Host
 *    check in index.ts.
 */
router.post('/', (req: Request, res: Response) => {
  if (!req.is('application/json')) {
    res.status(415).json({ error: 'Settings must be sent as application/json' });
    return;
  }

  if (!isSameOriginWrite(req)) {
    const from = (req.get('origin') ?? req.get('sec-fetch-site') ?? '?').slice(0, 100);
    logger.warn(`Rejected cross-site settings write (${from})`);
    res.status(403).json({ error: 'Cross-site settings writes are not allowed' });
    return;
  }

  const update = validateSettingsUpdate(req.body);
  if (!update.ok) {
    res.status(400).json({ error: `Invalid settings: ${update.errors.join('; ')}` });
    return;
  }

  try {
    applySettingsUpdate(update.set, update.clear);
    res.json({ ok: true });
  } catch (err) {
    logger.error(`Settings save failed: ${(err as Error).message}`);
    res.status(500).json({ error: 'Failed to save settings' });
  }
});

export default router;
