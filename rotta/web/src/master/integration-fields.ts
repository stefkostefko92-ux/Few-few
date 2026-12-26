import type { SettingKey } from '@/api/master';
import type { MessageKey } from '@/i18n/it';

/**
 * Полетата на интеграциите с правилата на сървъра (`src/settings/schema.ts`): проверяват се преди паролата и
 * кода, за да каже полето какво не е наред, а не общото „невалидни данни“ след повторния вход.
 */
export interface IntegrationField {
  name: string;
  label: MessageKey;
  type?: 'email' | 'url';
  placeholder?: string;
  max: number;
  /** What a valid value looks like; empty never is. */
  rule: (v: string) => boolean;
  /** Said under the field when the rule fails. */
  fix: MessageKey;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isHttpUrl = (v: string): boolean => {
  try {
    return /^https?:$/.test(new URL(v).protocol);
  } catch {
    return false;
  }
};

export const FIELDS: Record<SettingKey, IntegrationField[]> = {
  smtp: [
    {
      name: 'host',
      label: 'master.smtp.host',
      placeholder: 'smtp-relay.brevo.com',
      max: 253,
      rule: (v) => /^[a-z0-9.-]{3,253}$/i.test(v),
      fix: 'master.fix.host',
    },
    {
      name: 'user',
      label: 'master.smtp.user',
      max: 254,
      rule: (v) => v.length > 0,
      fix: 'master.fix.required',
    },
    {
      name: 'fromEmail',
      label: 'master.smtp.fromEmail',
      type: 'email',
      max: 254,
      rule: (v) => EMAIL.test(v),
      fix: 'company.err.email',
    },
    {
      name: 'fromName',
      label: 'master.smtp.fromName',
      placeholder: 'Rotta',
      max: 80,
      rule: (v) => v.length > 0,
      fix: 'master.fix.required',
    },
  ],
  opencage: [],
  osrm: [
    {
      name: 'url',
      label: 'master.osrm.url',
      type: 'url',
      placeholder: 'http://osrm:5000',
      max: 300,
      rule: isHttpUrl,
      fix: 'master.fix.url',
    },
  ],
  firebase: [
    {
      name: 'projectId',
      label: 'master.firebase.projectId',
      max: 30,
      rule: (v) => /^[a-z][a-z0-9-]{4,29}$/.test(v),
      fix: 'master.fix.projectId',
    },
    {
      name: 'appId',
      label: 'master.firebase.appId',
      max: 80,
      rule: (v) => /^1:\d{6,20}:android:[0-9a-f]{8,40}$/.test(v),
      fix: 'master.fix.appId',
    },
    {
      name: 'apiKey',
      label: 'master.firebase.apiKey',
      max: 44,
      rule: (v) => /^AIza[0-9A-Za-z_-]{30,40}$/.test(v),
      fix: 'master.fix.apiKey',
    },
    {
      name: 'senderId',
      label: 'master.firebase.senderId',
      max: 20,
      rule: (v) => /^\d{6,20}$/.test(v),
      fix: 'master.fix.senderId',
    },
  ],
  vertex: [
    {
      name: 'projectId',
      label: 'master.vertex.projectId',
      max: 30,
      rule: (v) => /^[a-z][a-z0-9-]{4,29}$/.test(v),
      fix: 'master.fix.projectId',
    },
  ],
};

/** The names of the fields that would be refused, from the trimmed draft. */
export const fieldProblems = (k: SettingKey, draft: Record<string, string>): Set<string> =>
  new Set(FIELDS[k].filter((f) => !f.rule((draft[f.name] ?? '').trim())).map((f) => f.name));
