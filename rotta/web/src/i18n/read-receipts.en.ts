import type { readReceiptsIt } from './read-receipts.it';

/** Stop read receipts in the settings (SPEC inv. 86) — English. */
export const readReceiptsEn: Record<keyof typeof readReceiptsIt, string> = {
  'reads.title': 'Stop read receipts',
  'reads.about':
    'When it is on, the office sees whether the driver opened the latest version of a stop still to do: “Read”, “Read, before the change” or “Not read yet”. The time, the position and how often the stop is opened are not saved. The receipt is deleted when the stop is closed or moves to another driver.',
  'reads.on': 'On. Notice given to the drivers on {date}.',
  'reads.off': 'Off. The office does not see whether the driver read the stops.',
  'reads.enable': 'Turn on read receipts',
  'reads.noticeDate': 'Date the drivers received the notice',
  'reads.noticeHint':
    'Before turning it on, give the drivers the updated privacy notice (point 4-ter). It applies only to stops opened from now on.',
  'reads.offNote': 'Turning it off deletes every receipt already saved.',
  'reads.save': 'Save',
  'reads.ownerOnly': 'Only the owner (OWNER) can change it.',
  'reads.err.NOTICE_DATE_FUTURE': 'The date cannot be in the future.',
  'reads.err.NOTICE_DATE_REQUIRED': 'Enter the date the notice was given.',
  'reads.err.REAUTH_FAILED': 'Wrong password or verification code.',
};
