import type { z } from 'zod';
import { AnnulError } from '../documents/annul.js';
import { IssueRejected, SeriesExhausted } from '../documents/issue.js';
import { inputIssueMessage } from '../einvoice/input-messages.js';
import { PeppolError } from '../peppol/participants.js';
import { ProformaError } from '../proforma/link.js';
import { ANNUL_MESSAGES, PROFORMA_MESSAGES, type Issue } from './app-issue-view.js';

const PEPPOL_NOT_ACTIVE = {
  bg: 'Фирмата не е регистрирана за Peppol — включете я от „Peppol“.',
  en: 'The company is not registered for Peppol — enable it under “Peppol”.',
};

/** Грешките на схемата като редове над формата. */
export function schemaIssues(error: z.ZodError): Issue[] {
  return error.issues.map((issue) => ({
    rule: 'INPUT',
    path: issue.path.join('.'),
    message: inputIssueMessage(issue),
  }));
}

/** Отказът на издаването като редове над формата; null — непозната грешка, продължава нагоре. */
export function formIssues(error: unknown): Issue[] | null {
  if (error instanceof IssueRejected) return error.issues;
  if (error instanceof PeppolError) {
    return [{ rule: 'PEPPOL', path: 'sendPeppol', message: PEPPOL_NOT_ACTIVE }];
  }
  if (error instanceof AnnulError) {
    return [{ rule: 'ANNUL', path: 'replaces', message: ANNUL_MESSAGES[error.code] }];
  }
  if (error instanceof SeriesExhausted) {
    return [
      {
        rule: 'SERIES',
        path: 'seriesId',
        message: { bg: 'Серията е изчерпана.', en: 'The series is exhausted.' },
      },
    ];
  }
  if (
    error instanceof ProformaError &&
    (error.code === 'notOpen' || error.code === 'type' || error.code === 'buyer')
  ) {
    return [{ rule: 'PROFORMA', path: 'fromProforma', message: PROFORMA_MESSAGES[error.code] }];
  }
  return null;
}
