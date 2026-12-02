import { mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { decryptFile, encryptFile, sha256Hex } from '../auth/crypto.js';
import { addDays, REPEAT_DEFAULT, romeDate } from '../domain/deadlines.js';
import { audit } from '../services/audit.js';
import { parseDriverCard, type CardData } from './card.js';

/**
 * Вносът на файла от картата (SPEC инв. 69): шифрован на диска (ключ по фирма, AAD = id), дейностите в базата,
 * срокът за сваляне се подновява (днес + 28), срокът на самата карта се записва. Пази се 12 месеца + 30 дни
 * (Рег. (ЕС) 165/2014, чл. 33, ал. 2: поне 12 месеца).
 */
export const RETAIN_DAYS = 395;
const DAY = 86_400_000;

const UUID = /^[0-9a-f-]{36}$/i;
export function tachoPath(mediaDir: string, companyId: string, id: string): string {
  if (!UUID.test(companyId) || !UUID.test(id)) throw new Error('невалидно id');
  return join(mediaDir, companyId, 'tacho', `${id}.bin`);
}

/** Име, както е на картата: без диакритика и главни букви — за сверка с шофьора. */
const plain = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[^A-Za-z ]/g, '')
    .toUpperCase()
    .trim();

export class AlreadyImported extends Error {}

export interface ImportResult {
  id: string;
  card: CardData;
  activities: number;
  nameMatches: boolean;
}

export async function importCard(
  deps: { db: PrismaClient; config: AppConfig },
  a: {
    companyId: string;
    driverId: string;
    userId: string;
    fileName: string;
    data: Buffer;
    now: Date;
  },
): Promise<ImportResult> {
  const card = parseDriverCard(a.data);
  const sha = sha256Hex(a.data);
  if (
    await deps.db.tachoFile.findUnique({
      where: { companyId_sha256: { companyId: a.companyId, sha256: sha } },
    })
  ) {
    throw new AlreadyImported();
  }
  const driver = await deps.db.driver.findFirstOrThrow({
    where: { id: a.driverId, companyId: a.companyId },
  });
  const purgeAt = new Date(a.now.getTime() + RETAIN_DAYS * DAY);
  // Само дни в периода на пазене и до утре: повреден ден с дата 1970 или 2100 не бива да изтрие всички
  // дейности на шофьора с deleteMany по периода (ревюто от 02.12.2026).
  const earliest = a.now.getTime() - (RETAIN_DAYS + 5) * DAY;
  const latest = a.now.getTime() + DAY;
  const acts = card.activities.filter(
    (x) => x.start.getTime() >= earliest && x.end.getTime() <= latest,
  );
  const periodFrom = acts[0]?.start ?? null;
  const periodTo = acts.at(-1)?.end ?? null;

  const file = await deps.db.tachoFile
    .create({
      data: {
        companyId: a.companyId,
        driverId: a.driverId,
        fileName: a.fileName.slice(0, 120),
        sha256: sha,
        sizeBytes: a.data.length,
        cardNumber: card.cardNumber,
        generation: card.generation,
        downloadedAt: card.lastDownload ?? a.now,
        periodFrom,
        periodTo,
        createdById: a.userId,
        purgeAt,
      },
    })
    .catch((e: unknown) => {
      // Два еднакви файла едновременно: вторият е „вече внесен“, не 500.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new AlreadyImported();
      }
      throw e;
    });
  const path = tachoPath(deps.config.mediaDir, a.companyId, file.id);
  try {
    await mkdir(join(deps.config.mediaDir, a.companyId, 'tacho'), { recursive: true, mode: 0o700 });
    await writeFile(
      `${path}.part`,
      encryptFile(a.data, deps.config.mediaKey, a.companyId, file.id),
      {
        mode: 0o600,
      },
    );
    await rename(`${path}.part`, path);
  } catch (e) {
    await deps.db.tachoFile.delete({ where: { id: file.id } });
    throw e;
  }

  const today = romeDate(a.now);
  // Ако записите паднат, редът и шифрованият файл се махат — иначе повторният внос би казал „вече внесен“
  // без дейности и без подновени срокове.
  const undo = async () => {
    await deps.db.tachoFile.delete({ where: { id: file.id } }).catch(() => undefined);
    await unlink(path).catch(() => undefined);
  };
  await deps.db
    .$transaction(
      async (tx) => {
        // Новият файл покрива периода си изцяло: старите дейности там се сменят с неговите.
        if (periodFrom && periodTo) {
          await tx.tachoActivity.deleteMany({
            where: { driverId: a.driverId, start: { gte: periodFrom, lt: periodTo } },
          });
          await tx.tachoActivity.createMany({
            data: acts.map((x) => ({
              companyId: a.companyId,
              driverId: a.driverId,
              start: x.start,
              end: x.end,
              kind: x.kind,
              crew: x.crew,
              purgeAt,
            })),
            skipDuplicates: true,
          });
        }
        if (!driver.tachoCardNumber && card.cardNumber) {
          await tx.driver.update({
            where: { id: driver.id },
            data: { tachoCardNumber: card.cardNumber },
          });
        }
        const upsert = async (
          kind: 'TACHIGRAFO_SCARICO_CARTA' | 'CARTA_TACHIGRAFICA',
          dueOn: string,
        ) => {
          const existing = await tx.deadline.findFirst({ where: { driverId: driver.id, kind } });
          const data = { dueOn: new Date(`${dueOn}T00:00:00Z`), remindedStage: null };
          if (existing) await tx.deadline.update({ where: { id: existing.id }, data });
          else {
            await tx.deadline.create({
              data: {
                ...data,
                companyId: a.companyId,
                driverId: driver.id,
                kind,
                repeatDays: REPEAT_DEFAULT[kind] ?? null,
              },
            });
          }
        };
        await upsert('TACHIGRAFO_SCARICO_CARTA', addDays(today, 28));
        if (card.expiry) await upsert('CARTA_TACHIGRAFICA', card.expiry.toISOString().slice(0, 10));
        await audit(tx, {
          companyId: a.companyId,
          action: 'tacho.import',
          entity: 'TachoFile',
          entityId: file.id,
          actorUserId: a.userId,
          subjectDriverId: driver.id,
          meta: { activities: acts.length, generation: card.generation },
        });
      },
      { timeout: 30_000 },
    )
    .catch(async (e: unknown) => {
      await undo();
      throw e;
    });

  const surname = plain(card.surname ?? '');
  return {
    id: file.id,
    card,
    activities: acts.length,
    nameMatches: surname !== '' && surname === plain(driver.lastName),
  };
}

export async function readTachoFile(
  config: AppConfig,
  f: { id: string; companyId: string },
): Promise<Buffer> {
  const box = await readFile(tachoPath(config.mediaDir, f.companyId, f.id));
  return decryptFile(box, config.mediaKey, f.companyId, f.id);
}

/** Сроковете за пазене: дейностите и файловете (и шифрованото на диска). */
export async function purgeTacho(db: PrismaClient, config: AppConfig, now: Date): Promise<number> {
  await db.tachoActivity.deleteMany({ where: { purgeAt: { lt: now } } });
  const old = await db.tachoFile.findMany({ where: { purgeAt: { lt: now } }, take: 500 });
  for (const f of old) {
    await rm(tachoPath(config.mediaDir, f.companyId, f.id), { force: true });
    await db.tachoFile.delete({ where: { id: f.id } });
  }
  return old.length;
}
