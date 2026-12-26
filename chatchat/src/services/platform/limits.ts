import type { AttachmentKind } from '@prisma/client';
import type { RetentionConfig } from '../../config-retention.js';
import { MAX_BYTES } from '../filetype.js';
import { RETENTION_ENV_KEY, type EffectiveSettings, type EnvDefaults } from './effective.js';
import type { RetentionField, UploadField } from './schema.js';

/**
 * Сроковете и таваните от мастър панела (AC-PS-12): дневната ретенция и качването четат оттук.
 * Неуказаното в панела — от `.env`; таванът за качване никога не надхвърля твърдия на кода.
 */

type RetentionDays = EnvDefaults['retention'];

export function retentionFromPlatform(eff: EffectiveSettings, env: RetentionDays): RetentionDays {
  const out = { ...env };
  for (const [field, key] of Object.entries(RETENTION_ENV_KEY) as Array<
    [RetentionField, keyof RetentionDays]
  >) {
    const f = eff.limits.retention[field];
    if (f.source === 'panel') (out as Record<string, number | null>)[key] = f.value;
  }
  return out;
}

/** `.env` на ретенцията → подразбирането под панела. */
export function retentionEnvDefaults(env: RetentionConfig): RetentionDays {
  return {
    sessionDays: env.RETENTION_SESSION_DAYS,
    caseDays: env.RETENTION_CASE_DAYS,
    directDays: env.RETENTION_DIRECT_DAYS,
    groupDays: env.RETENTION_GROUP_DAYS,
    channelDays: env.RETENTION_CHANNEL_DAYS,
    notificationDays: env.RETENTION_NOTIFICATION_DAYS,
    presenceDays: env.RETENTION_PRESENCE_DAYS,
    metadataDays: env.RETENTION_METADATA_DAYS,
    proposalDays: env.RETENTION_PROPOSAL_DAYS,
    auditDays: env.RETENTION_AUDIT_DAYS,
  };
}

const UPLOAD_FIELD: Record<AttachmentKind, UploadField> = {
  PHOTO: 'uploadPhotoMb',
  LOG: 'uploadLogMb',
  DOCUMENT: 'uploadDocumentMb',
};

/** Таванът за качване в байтове — панелът може само да намали твърдия. */
export function uploadMaxBytes(eff: EffectiveSettings, kind: AttachmentKind): number {
  return Math.min(MAX_BYTES[kind], eff.limits.uploadMb[UPLOAD_FIELD[kind]].value * 1024 * 1024);
}
