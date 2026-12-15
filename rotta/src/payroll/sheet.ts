import type { Tx } from '../http/deps.js';
import { conflict, notFound } from '../http/errors.js';
import { kindsById } from './absences.js';
import { latestSnapshot } from './close.js';
import { monthCorrections, monthOtherWeeks } from './driver-month.js';
import { monthSheetPdf } from './export/pdf.js';
import { effectiveTrasfertaFixes } from './trasferte.js';

/**
 * Месечният лист на един шофьор — за офиса и за самия шофьор (копието по чл. 8, ал. 2 D.Lgs. 234/2007).
 * `mediaKey` — видът на отсъствието се показва (шофьорът, OWNER, ADMIN, консултантът); null — само „Assenza“.
 * `kindsShown` — листът носи вида поне на едно отсъствие: офисът записва четенето (SPEC инв. 92).
 */
export async function monthSheet(
  db: Tx,
  companyId: string,
  driverId: string,
  month: string,
  now: Date,
  mediaKey: string | null,
): Promise<{ body: Buffer; version: number; kindsShown: boolean }> {
  const [company, m] = await Promise.all([
    db.company.findUnique({ where: { id: companyId }, select: { name: true } }),
    db.workMonth.findFirst({
      where: { companyId, driverId, month },
      select: {
        status: true,
        confirmedAt: true,
        otherEmployer: true,
        disputedAt: true,
        disputeNote: true,
      },
    }),
  ]);
  if (!company) throw notFound();
  const [last, corrections, otherWeeks] = await Promise.all([
    latestSnapshot(db, companyId, driverId, month),
    monthCorrections(db, companyId, driverId, month),
    monthOtherWeeks(db, companyId, driverId, month),
  ]);
  if (!m || !last) throw conflict('NOT_CLOSED');
  // Поправките на командировките — тези, от които е сметната снимката (към затварянето), не по-късните.
  const trasfertaFixes = last.snapshot.trasferte
    ? await effectiveTrasfertaFixes(db, companyId, driverId, month, last.closedAt)
    : [];
  const absences = last.snapshot.result.absences;
  const kinds = mediaKey
    ? await kindsById(
        db,
        companyId,
        absences.map((a) => a.id),
        mediaKey,
      )
    : null;
  const body = await monthSheetPdf({
    companyName: company.name,
    snapshot: last.snapshot,
    sha256: last.sha256,
    status: m.status,
    confirmedAt: m.confirmedAt,
    otherEmployer: m.otherEmployer,
    disputedAt: m.disputedAt,
    disputeNote: m.disputeNote,
    otherWeeks,
    corrections,
    // Без командировки в снимката поправките им не са част от този лист.
    trasfertaFixes,
    absenceKinds: kinds
      ? new Map(absences.flatMap((a) => (kinds.has(a.id) ? [[a.date, kinds.get(a.id)!]] : [])))
      : null,
    generatedAt: now,
  });
  return { body, version: last.snapshot.version, kindsShown: (kinds?.size ?? 0) > 0 };
}
