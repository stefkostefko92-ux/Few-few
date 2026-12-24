import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { audit } from '../audit.js';
import { encryptVerificationFile } from '../auth/keys.js';
import { lockOrganization } from '../accounts/transfer-core.js';
import { DAY } from '../time.js';
import {
  VERIFICATION_FILE_MAX,
  VERIFICATION_MAX_FILES,
  VERIFICATION_TOTAL_MAX,
  safeFileName,
  sniffVerificationType,
  type VerificationFileType,
} from './files.js';
import { scanVerificationFile } from './scan.js';
import { setVerification } from './status.js';
import { checkVies, type ViesResult } from './vies.js';

/**
 * Подаването на документи за проверка (SPEC 102): от собственика на фирмата или от кантората за клиента ѝ
 * (с пълномощното, което одобрението прави ACTIVE). Файловете се проверяват и шифроват преди
 * транзакцията; в нея — фирмата заключена, състоянието проверено наново, една отворена заявка.
 */
export class VerificationError extends Error {
  constructor(
    readonly code:
      | 'state'
      | 'rejected'
      | 'noFiles'
      | 'tooManyFiles'
      | 'tooLarge'
      | 'badType'
      | 'activeContent'
      | 'unreadablePdf'
      | 'unreadableImage'
      | 'quota'
      | 'representative'
      | 'declaration'
      | 'note'
      | 'notFound',
  ) {
    super(code);
  }
}

export type IncomingFile = { originalName: string; buffer: Buffer };

export type SubmitInput = {
  organizationId: string;
  actorId: string;
  /** Кантората подава за клиента си (и пълномощното ѝ към него); null — собственикът. */
  viaFirmId: string | null;
  mandateId: string | null;
  applicant: 'REPRESENTATIVE' | 'PROXY' | 'FIRM';
  representativeName: string;
  signing: 'QES' | 'HANDWRITTEN';
  files: IncomingFile[];
  now?: Date;
  vies?: (vatNumber: string) => Promise<ViesResult>;
};

const ORG_DAILY = 5;
const USER_DAILY = 10;
/** Пространството на advisory заключването за квотата на профила (до AUDIT_LOCK, MASTERS_LOCK, DISPUTE_LOCK). */
const VERIFICATION_USER_LOCK = 4_340_041;

type Prepared = {
  id: string;
  fileName: string;
  mimeType: VerificationFileType;
  size: number;
  sha256: string;
  content: Buffer;
  signature: Prisma.InputJsonValue | null;
  codeFound: boolean | null;
};

async function prepareFiles(files: IncomingFile[], code: string | null): Promise<Prepared[]> {
  if (files.length === 0) throw new VerificationError('noFiles');
  if (files.length > VERIFICATION_MAX_FILES) throw new VerificationError('tooManyFiles');
  const total = files.reduce((sum, file) => sum + file.buffer.length, 0);
  if (
    total > VERIFICATION_TOTAL_MAX ||
    files.some((f) => f.buffer.length > VERIFICATION_FILE_MAX)
  ) {
    throw new VerificationError('tooLarge');
  }
  const prepared: Prepared[] = [];
  for (const file of files) {
    const type = sniffVerificationType(file.buffer);
    if (!type) throw new VerificationError('badType');
    const scan = await scanVerificationFile(file.buffer, type, code);
    if (!scan.ok) throw new VerificationError(scan.reason);
    prepared.push({
      id: randomUUID(),
      fileName: safeFileName(file.originalName, type),
      mimeType: type,
      size: file.buffer.length,
      sha256: createHash('sha256').update(file.buffer).digest('hex'),
      content: scan.content,
      signature: scan.signatures ? (scan.signatures as unknown as Prisma.InputJsonValue) : null,
      codeFound: scan.codeFound,
    });
  }
  return prepared;
}

export async function submitVerification(input: SubmitInput): Promise<{ requestId: string }> {
  const now = input.now ?? new Date();
  const name = input.representativeName.replace(/\s+/g, ' ').trim();
  if (name.length < 3 || name.length > 200) throw new VerificationError('representative');
  const org = await prisma.organization.findUnique({
    where: { id: input.organizationId },
    select: {
      verificationStatus: true,
      verificationCode: true,
      vatNumber: true,
      legalName: true,
      eik: true,
      terminatedAt: true,
      deletedAt: true,
    },
  });
  if (!org || org.deletedAt || org.terminatedAt) throw new VerificationError('notFound');
  if (org.verificationStatus === 'REJECTED') throw new VerificationError('rejected');
  if (org.verificationStatus !== 'REQUIRED') throw new VerificationError('state');
  const since = new Date(now.getTime() - DAY);
  const [byOrg, byUser] = await Promise.all([
    prisma.verificationRequest.count({
      where: { organizationId: input.organizationId, createdAt: { gte: since } },
    }),
    prisma.verificationRequest.count({
      where: { submittedById: input.actorId, createdAt: { gte: since } },
    }),
  ]);
  if (byOrg >= ORG_DAILY || byUser >= USER_DAILY) throw new VerificationError('quota');
  const files = await prepareFiles(input.files, org.verificationCode);
  const vies = org.vatNumber ? await (input.vies ?? checkVies)(org.vatNumber) : null;

  try {
    return await prisma.$transaction(async (tx) => {
      await lockOrganization(tx, input.organizationId);
      const current = await tx.organization.findUniqueOrThrow({
        where: { id: input.organizationId },
        select: { verificationStatus: true },
      });
      if (current.verificationStatus !== 'REQUIRED') throw new VerificationError('state');
      // Квотата на профила — наново под заключване на профила: едновременни подавания за няколко фирми.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${VERIFICATION_USER_LOCK}::int, hashtext(${input.actorId}))`;
      const submittedToday = await tx.verificationRequest.count({
        where: { submittedById: input.actorId, createdAt: { gte: since } },
      });
      if (submittedToday >= USER_DAILY) throw new VerificationError('quota');
      const request = await tx.verificationRequest.create({
        data: {
          organizationId: input.organizationId,
          submittedById: input.actorId,
          viaFirmId: input.viaFirmId,
          mandateId: input.mandateId,
          applicant: input.applicant,
          representativeName: name,
          signing: input.signing,
          vies: vies ? (vies as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
        },
      });
      for (const [position, file] of files.entries()) {
        await tx.verificationFile.create({
          data: {
            id: file.id,
            requestId: request.id,
            organizationId: input.organizationId,
            position,
            fileName: file.fileName,
            mimeType: file.mimeType,
            size: file.size,
            sha256: file.sha256,
            content: new Uint8Array(
              encryptVerificationFile(file.content, file.id, input.organizationId),
            ),
            signature: file.signature ?? Prisma.JsonNull,
            codeFound: file.codeFound,
          },
        });
      }
      await setVerification(tx, input.organizationId, 'SUBMITTED', now);
      await audit(tx, {
        actorId: input.actorId,
        organizationId: input.organizationId,
        action: 'verification.submitted',
        targetType: 'VerificationRequest',
        targetId: request.id,
        details: {
          applicant: input.applicant,
          signing: input.signing,
          files: files.length,
          viaFirmId: input.viaFirmId,
          vies: vies?.status ?? null,
        },
      });
      const submitter = await tx.user.findUniqueOrThrow({
        where: { id: input.actorId },
        select: { email: true },
      });
      await tx.notification.create({
        data: {
          kind: 'verification.received',
          toEmail: submitter.email,
          organizationId: input.organizationId,
          payload: {
            legalName: org.legalName,
            organizationId: input.organizationId,
            firmId: input.viaFirmId,
          },
        },
      });
      const masters = await tx.user.findMany({
        where: { platformRole: 'MASTER', disabledAt: null },
        select: { email: true },
      });
      if (masters.length > 0) {
        await tx.notification.createMany({
          data: masters.map((master) => ({
            kind: 'master.verification',
            toEmail: master.email,
            organizationId: input.organizationId,
            payload: {
              legalName: org.legalName,
              organizationId: input.organizationId,
              requestId: request.id,
              eik: org.eik,
            },
          })),
        });
      }
      return { requestId: request.id };
    });
  } catch (error) {
    // Две едновременни подавания — частичният уникален индекс пуска едното.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new VerificationError('state');
    }
    throw error;
  }
}
