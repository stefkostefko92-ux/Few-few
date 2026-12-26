import { Router } from 'express';
import { HttpError, requireOrg } from '../auth/guards.js';
import { ProfileError, updateCompanyProfile } from '../accounts/company-profile.js';
import { renderSettings } from './app-settings-view.js';

/**
 * „Данни на фирмата“ в „Настройки“ (SPEC 82): само прекият собственик. При отказ страницата се показва с
 * въведеното, причината и полетата с грешка; ЕИК не се сменя оттук (само мастърът — SPEC 83).
 */
export function appCompanyProfileRouter(): Router {
  const router = Router();

  router.post('/app/o/:orgId/nastroyki/danni', async (req, res) => {
    const access = await requireOrg(req, 'org.settings');
    if (access.viaFirmId !== null || access.role !== 'OWNER') throw new HttpError(404);
    const body = req.body as Record<string, unknown>;
    try {
      await updateCompanyProfile({
        organizationId: access.organizationId,
        actor: { userId: req.principal!.user.id, master: false },
        input: body,
      });
    } catch (error) {
      if (!(error instanceof ProfileError)) throw error;
      return renderSettings(res, access, {
        status: 400,
        profile: { error: error.code, fields: error.fields, values: body },
      });
    }
    res.redirect(303, `/app/o/${access.organizationId}/nastroyki?ok=danni#h-profile`);
  });

  return router;
}
