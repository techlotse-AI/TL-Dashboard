import { Router, Request, Response } from 'express';
import { validateSettingsUpdate, applySettingsUpdate } from '../services/settingsService';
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
 *  - if the browser sends an Origin header, its host must match the Host header.
 *  - DNS rebinding (attacker page made same-origin) is handled by the
 *    ALLOWED_HOSTS check in index.ts.
 */
router.post('/', (req: Request, res: Response) => {
  if (!req.is('application/json')) {
    res.status(415).json({ error: 'Settings must be sent as application/json' });
    return;
  }

  const origin = req.get('origin');
  if (origin) {
    let originHost = '';
    try { originHost = new URL(origin).host.toLowerCase(); } catch { /* invalid origin */ }
    if (originHost !== (req.get('host') ?? '').toLowerCase()) {
      logger.warn(`Rejected cross-origin settings write from ${origin.slice(0, 100)}`);
      res.status(403).json({ error: 'Cross-origin settings writes are not allowed' });
      return;
    }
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
