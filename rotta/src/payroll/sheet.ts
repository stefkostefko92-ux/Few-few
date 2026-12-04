import type { Tx } from '../http/deps.js';
import { conflict, notFound } from '../http/errors.js';
import { latestSnapshot } from './close.js';
import { monthCorrections, monthOtherWeeks } from './driver-month.js';
import { monthSheetPdf } from './export/pdf.js';

/** Месечният лист на един шофьор — за офиса и за самия шофьор (копието по чл. 8, ал. 2 D.Lgs. 234/2007). */
export async function monthSheet(
  db: Tx,
  companyId: string,
  driverId: string,
  month: string,
  now: Date,
): Promise<{ body: Buffer; version: number }> {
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
    generatedAt: now,
  });
  return { body, version: last.snapshot.version };
}
