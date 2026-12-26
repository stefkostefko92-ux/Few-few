import { setting } from '../admin/settings.js';

/** Настройките на издаването от мастър панела (срок, банкова сметка, профил, подпис). */
export interface IssueSettings {
  deadlineDays: number;
  requireBankAccount: boolean;
  profile: 'en16931' | 'peppol';
  signature: string;
}

/** Настройките на издаването от мастър панела — четат се преди транзакцията. */
export async function issueSettings(): Promise<IssueSettings> {
  const [deadlineDays, requireBankAccount, profile, signature] = await Promise.all([
    setting('issue.deadlineDays'),
    setting('issue.requireBankAccount'),
    setting('issue.profile'),
    setting('documents.signature'),
  ]);
  return { deadlineDays, requireBankAccount, profile, signature };
}

/**
 * Срокът на транзакцията за издаване — ръчно, през API и по график. Сметката на авансите обхожда документите
 * на фирмата; при 50 000 документа и няколко аванса в една фактура 5-те секунди по подразбиране не стигат.
 */
export const ISSUE_TIMEOUT_MS = 30_000;
