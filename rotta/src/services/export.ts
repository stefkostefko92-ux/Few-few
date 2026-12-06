import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { decryptFile, encryptFile } from '../auth/crypto.js';
import { buildTarGz, type TarFile } from '../export/tar.js';
import { exportFiles } from './export-files.js';
import { kindOf, protocolOf } from '../payroll/absences.js';
import { audit } from './audit.js';

/**
 * Пълен износ на фирмата по Data Act (SPEC инв. 27): машинночетим JSON + файловете, без тайни и хешове.
 * Архивът на диска също е шифрован; дешифрира се само при свалянето.
 */

const UUID = /^[0-9a-f-]{36}$/i;
export function exportPath(mediaDir: string, companyId: string, exportId: string): string {
  if (!UUID.test(companyId) || !UUID.test(exportId)) throw new Error('невалидно id');
  return join(mediaDir, 'exports', companyId, `${exportId}.bin`);
}

const json = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? x.toString() : x), 2);

export async function buildExport(
  db: PrismaClient,
  config: AppConfig,
  exportId: string,
): Promise<void> {
  const job = await db.exportJob.findUniqueOrThrow({ where: { id: exportId } });
  const companyId = job.companyId;
  await db.exportJob.update({ where: { id: exportId }, data: { status: 'RUNNING' } });
  try {
    const where = { companyId };
    // Една моментна снимка (REPEATABLE READ): фактура или плащане, записани по време на износа, не влизат
    // наполовина (плащане без фактурата си).
    const [
      company,
      members,
      drivers,
      vehicles,
      trailers,
      customers,
      trips,
      stops,
      parcels,
      devices,
      profile,
      sessions,
      positions,
      attachments,
      links,
      auditLog,
      messages,
      checklistTemplates,
      checklistRuns,
      deadlines,
      tachoFiles,
      tachoActivities,
      invoices,
      tripCosts,
      vehicleAssignments,
      deliveryChecks,
      reports,
      commesse,
      commessaStops,
      transportContracts,
      payrollConfig,
      shiftPunches,
      workAdjustments,
      workMonths,
      otherEmployerWeeks,
      absenceRows,
      trasfertaCorrections,
      maintenanceRecords,
      invoicePayments,
      carriers,
      carrierInvoices,
      tariffs,
      palletVouchers,
      palletValues,
      moduleConsents,
      vehicleTxImports,
      vehicleTxs,
    ] = await db.$transaction(
      [
        db.company.findUniqueOrThrow({ where: { id: companyId } }),
        db.membership.findMany({
          where,
          select: {
            id: true,
            role: true,
            createdAt: true,
            user: { select: { id: true, name: true, email: true } },
          },
        }),
        db.driver.findMany({ where }),
        db.vehicle.findMany({ where }),
        db.trailer.findMany({ where }),
        db.customer.findMany({ where }),
        db.trip.findMany({ where }),
        db.stop.findMany({ where }),
        db.parcel.findMany({ where }),
        db.device.findMany({
          where,
          select: {
            id: true,
            driverId: true,
            label: true,
            createdAt: true,
            lastSeenAt: true,
            revokedAt: true,
          },
        }),
        db.complianceProfile.findUnique({ where }),
        db.trackingSession.findMany({ where, include: { breaks: true } }),
        db.positionSample.findMany({ where, orderBy: { recordedAt: 'asc' } }),
        db.attachment.findMany({ where }),
        db.trackingLink.findMany({
          where,
          select: { id: true, tripId: true, createdAt: true, expiresAt: true, revokedAt: true },
        }),
        db.auditLog.findMany({ where, orderBy: { id: 'asc' } }),
        db.message.findMany({ where, orderBy: { createdAt: 'asc' } }),
        db.checklistTemplate.findMany({ where, include: { items: { orderBy: { seq: 'asc' } } } }),
        db.checklistRun.findMany({ where, include: { answers: true } }),
        db.deadline.findMany({ where, orderBy: { dueOn: 'asc' } }),
        db.tachoFile.findMany({ where, orderBy: { createdAt: 'asc' } }),
        db.tachoActivity.findMany({ where, orderBy: { start: 'asc' } }),
        db.invoice.findMany({
          where,
          include: { lines: { orderBy: { seq: 'asc' } } },
          orderBy: [{ year: 'asc' }, { number: 'asc' }],
        }),
        db.tripCost.findMany({ where, orderBy: { createdAt: 'asc' } }),
        db.vehicleAssignment.findMany({ where, orderBy: { fromDate: 'asc' } }),
        db.deliveryCheck.findMany({ where, orderBy: { checkedAt: 'asc' } }),
        db.report.findMany({ where, orderBy: { createdAt: 'asc' } }),
        db.commessa.findMany({ where, orderBy: [{ year: 'asc' }, { number: 'asc' }] }),
        db.commessaStop.findMany({ where, orderBy: [{ commessaId: 'asc' }, { seq: 'asc' }] }),
        db.transportContract.findMany({
          where,
          orderBy: [{ customerId: 'asc' }, { validFrom: 'asc' }],
        }),
        // Часовете за заплатите и потвърдените месеци със снимките им (SPEC инв. 67, 91).
        db.payrollConfig.findUnique({ where: { companyId } }),
        db.shiftPunch.findMany({ where, orderBy: [{ driverId: 'asc' }, { at: 'asc' }] }),
        db.workAdjustment.findMany({ where, orderBy: [{ driverId: 'asc' }, { date: 'asc' }] }),
        db.workMonth.findMany({
          where,
          orderBy: [{ driverId: 'asc' }, { month: 'asc' }],
          include: { closes: { orderBy: { version: 'asc' } } },
        }),
        db.otherEmployerWeek.findMany({ where, orderBy: [{ driverId: 'asc' }, { monday: 'asc' }] }),
        db.absence.findMany({ where, orderBy: [{ driverId: 'asc' }, { fromDate: 'asc' }] }),
        // Поправките на командировките, и анулираните — с причината (SPEC инв. 93).
        db.trasfertaCorrection.findMany({ where, orderBy: [{ driverId: 'asc' }, { date: 'asc' }] }),
        // Сервизът (SPEC инв. 94); снимките му са в `attachments` и в files/.
        db.maintenanceRecord.findMany({ where, orderBy: [{ performedOn: 'asc' }, { id: 'asc' }] }),
        // Плащанията, подизпълнителите и фактурите им (SPEC инв. 95).
        db.invoicePayment.findMany({ where, orderBy: [{ invoiceId: 'asc' }, { paidOn: 'asc' }] }),
        db.carrier.findMany({ where, orderBy: { name: 'asc' } }),
        db.carrierInvoice.findMany({ where, orderBy: [{ issueDate: 'asc' }, { id: 'asc' }] }),
        // Тарифите с правилата и надбавките (SPEC инв. 98).
        db.tariff.findMany({ where, include: { rules: true, surcharges: true } }),
        // Ваучерите за палети и пазарните стойности (SPEC инв. 100).
        db.palletVoucher.findMany({ where, orderBy: [{ issuedOn: 'asc' }, { id: 'asc' }] }),
        db.palletValue.findMany({
          where,
          orderBy: [{ palletType: 'asc' }, { publishedOn: 'asc' }],
        }),
        // Включените модули с приетата версия на договора (SPEC инв. 102).
        db.moduleConsent.findMany({ where, orderBy: { module: 'asc' } }),
        // Картите за гориво и пътните такси: вносовете и транзакциите (SPEC инв. 103).
        db.vehicleTxImport.findMany({ where, orderBy: { createdAt: 'asc' } }),
        db.vehicleTx.findMany({ where, orderBy: [{ at: 'asc' }, { id: 'asc' }] }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    // Отсъствията с разчетените вид и протокол (SPEC инв. 92): износът е за администратора, шифърът не му трябва.
    const absences = absenceRows.map((row) => {
      const { kindEnc: _kind, protocolEnc: _protocol, ...rest } = row;
      return {
        ...rest,
        kind: kindOf(row, config.mediaKey),
        protocol: protocolOf(row, config.mediaKey),
      };
    });
    const data = {
      format: 'rotta-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      company,
      members,
      drivers,
      vehicles,
      trailers,
      customers,
      trips,
      stops,
      parcels,
      devices,
      complianceProfile: profile,
      trackingSessions: sessions,
      positions,
      attachments,
      trackingLinks: links,
      auditLog,
      messages,
      checklistTemplates,
      checklistRuns,
      deadlines,
      tachoFiles,
      tachoActivities,
      invoices,
      tripCosts,
      vehicleAssignments,
      deliveryChecks,
      reports,
      commesse,
      commessaStops,
      transportContracts,
      payrollConfig,
      shiftPunches,
      workAdjustments,
      workMonths,
      otherEmployerWeeks,
      absences,
      trasfertaCorrections,
      maintenanceRecords,
      invoicePayments,
      carriers,
      carrierInvoices,
      tariffs,
      palletVouchers,
      palletValues,
      moduleConsents,
      vehicleTxImports,
      vehicleTxs,
    };
    const files: TarFile[] = [{ name: 'data.json', data: Buffer.from(json(data), 'utf8') }];
    const logo = await db.companyLogo.findUnique({ where: { companyId } });
    if (logo) files.push({ name: 'brand/logo.webp', data: Buffer.from(logo.data) });
    files.push(...(await exportFiles(config, { attachments, invoices, tachoFiles })));
    const gz = buildTarGz(files);
    const path = exportPath(config.mediaDir, companyId, exportId);
    await mkdir(join(config.mediaDir, 'exports', companyId), { recursive: true, mode: 0o700 });
    await writeFile(`${path}.tmp`, encryptFile(gz, config.mediaKey, companyId, exportId), {
      mode: 0o600,
    });
    await rename(`${path}.tmp`, path);

    await db.$transaction(async (tx) => {
      await tx.exportJob.update({
        where: { id: exportId },
        data: {
          status: 'READY',
          finishedAt: new Date(),
          fileName: `rotta-export-${new Date().toISOString().slice(0, 10)}.tar.gz`,
        },
      });
      // Износът чете позициите на всеки шофьор — одит за всеки (инв. 19, H5).
      for (const d of drivers) {
        await audit(tx, {
          companyId,
          action: 'positions.export',
          entity: 'ExportJob',
          entityId: exportId,
          actorUserId: job.requestedById,
          subjectDriverId: d.id,
          meta: { positions: positions.filter((p) => p.driverId === d.id).length },
        });
      }
    });
  } catch (e) {
    await db.exportJob.update({
      where: { id: exportId },
      data: {
        status: 'FAILED',
        error: e instanceof Error ? e.name : 'Error',
        finishedAt: new Date(),
      },
    });
    throw e;
  }
}

export async function readExport(
  config: AppConfig,
  companyId: string,
  exportId: string,
): Promise<Buffer> {
  const box = await readFile(exportPath(config.mediaDir, companyId, exportId));
  return decryptFile(box, config.mediaKey, companyId, exportId);
}

export async function deleteExport(
  config: AppConfig,
  companyId: string,
  exportId: string,
): Promise<void> {
  await rm(exportPath(config.mediaDir, companyId, exportId), { force: true });
}
