import { Router } from 'express';
import { brandForDevice } from '../../services/brand.js';
import { isModuleOn } from '../../services/modules.js';
import { loadProfile } from '../../services/tracking.js';
import { deviceOf, deviceSession } from '../guards.js';
import { settingsOf, type AppDeps } from '../deps.js';

/** Прозрачността към шофьора в приложението (инв. 20, 33, 86, 87): правилата и собствените му позиции. */
export function driverPrivacyRoutes(deps: AppDeps): Router {
  const r = Router();
  const auth = deviceSession(deps);

  /** Прозрачност за шофьора (инв. 20): какво се следи, по какво право и докога се пази. */
  r.get('/tracking/me', auth, async (_req, res) => {
    const dev = deviceOf(res);
    const profile = await loadProfile(deps.db, dev.companyId);
    const session = await deps.db.trackingSession.findFirst({
      where: { deviceId: dev.deviceId, endedAt: null },
      include: { breaks: { where: { endedAt: null }, select: { id: true } } },
    });
    const { liveViewRoles, ...rest } = profile;
    const device = await deps.db.device.findUniqueOrThrow({
      where: { id: dev.deviceId },
      select: { pushToken: true },
    });
    const reads = await deps.db.company.findUniqueOrThrow({
      where: { id: dev.companyId },
      select: { readReceiptsNoticeDate: true },
    });
    // Позициите от уреда на камиона (инв. 109): кой доставчик, само ако флагът, модулът и акаунтът са налице.
    const tele =
      profile.telematicsPositions && (await isModuleOn(deps.db, dev.companyId, 'TELEMATICS'))
        ? await deps.db.telematicsAccount.findUnique({
            where: { companyId: dev.companyId },
            select: { provider: true },
          })
        : null;
    res.json({
      profile: {
        ...rest,
        liveViewRoles,
        // „Letta“ (инв. 86): включена ли е и от коя информация — телефонът праща STOP_READ само тогава.
        readReceipts: reads.readReceiptsNoticeDate
          ? { noticeDate: reads.readReceiptsNoticeDate.toISOString().slice(0, 10) }
          : null,
        telematics: tele ? { provider: tele.provider } : null,
      },
      // Брандът на фирмата (инв. 62) — тук, за да не е още една заявка във всеки кръг на синхронизацията.
      company: await brandForDevice(deps.db, dev.companyId),
      // Публичните данни на Firebase от мастър панела (SPEC инв. 63) — телефонът ги ползва без нов APK.
      push: (await settingsOf(deps).current()).firebase?.app ?? null,
      // Дали сървърът има идентификатор за push на това устройство — изтрит след грешка от FCM, телефонът го
      // праща отново (инв. 87).
      pushRegistered: device.pushToken !== null,
      session: session
        ? {
            open: true,
            tripId: session.tripId,
            startedAt: session.startedAt,
            onBreak: session.breaks.length > 0,
          }
        : { open: false },
    });
  });

  /** Правото на достъп (чл. 15 GDPR) от самото приложение: собствените позиции, нищо чуждо (инв. 33). */
  r.get('/tracking/history', auth, async (_req, res) => {
    const dev = deviceOf(res);
    const positions = await deps.db.positionSample.findMany({
      where: { companyId: dev.companyId, driverId: dev.driverId },
      orderBy: { recordedAt: 'desc' },
      select: {
        recordedAt: true,
        lat: true,
        lng: true,
        accuracyM: true,
        tripId: true,
        purgeAt: true,
        source: true,
      },
      take: 5000,
    });
    res.json({ positions });
  });

  return r;
}
