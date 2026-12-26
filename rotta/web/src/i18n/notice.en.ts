import type { noticeIt } from './notice.it';

/** Contract change notice from the master panel (SPEC inv. 110, art. 8.2 of the terms) — English. */
export const noticeEn: Record<keyof typeof noticeIt, string> = {
  'notice.title': 'Contract change notice',
  'notice.lead':
    'The new version of the terms and of the art. 28 agreement reaches the account holder of every company by email at least 30 days before it takes effect (art. 8.2). Once notified, payments and invitations ask for the new version.',
  'notice.version': 'Version in the code: {version}',
  'notice.changes': 'What changes (email text):',
  'notice.noChanges':
    'The summary of changes for this version is missing: the notice cannot be sent.',
  'notice.effectiveOn': 'Takes effect on',
  'notice.effectiveHint': 'At least 30 days from today (Italian time), at most 180.',
  'notice.send': 'Send the notice',
  'notice.sent': 'Notice sent: the emails go out within a few minutes.',
  'notice.list': 'Notices sent',
  'notice.item': 'Version {version}, takes effect on {date}',
  'notice.counts': 'Sent: {sent} · waiting: {pending} · not sent: {failed}',
  'notice.failed': 'Not sent',
  'notice.err.NO_OWNER': 'no active account holder',
  'notice.err.SEND_FAILED': 'sending failed',
  'notice.resend': 'Send again',
  'notice.later': 'Sent late: for them the new version applies from a later date',
  'notice.laterItem': '{company} — {email}: from {date}',
  'notice.resent': 'Retrying: emails already sent do not go out again.',
  'notice.done': 'The notice for version {version} has already been sent.',
  'notice.e.NOTICE_TOO_SOON': 'The date must be at least 30 days from today.',
  'notice.e.NOTICE_TOO_LATE': 'The date cannot be more than 180 days from today.',
  'notice.e.NOTICE_EXISTS': 'The notice for this version has already been sent.',
  'notice.e.SMTP_MISSING': 'Set up email first (Integrations → SMTP).',
  'notice.e.CHANGES_MISSING': 'The summary of changes for this version is missing.',
  'notice.e.NOTICE_REQUIRED':
    'To move to another version, send the change notice first (art. 8.2).',
};
