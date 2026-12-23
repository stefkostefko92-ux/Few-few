import type { z } from 'zod';

/**
 * Съобщенията на модела (zod в model.ts) са на български — английските им двойници за изгледа на
 * приложението на английски (формата за документ, проверката на входяща фактура). Непознато съобщение
 * (вграденото на zod) остава същото на двата езика. Тестът пази, че всяко съобщение в model.ts е тук.
 */
export const INPUT_MESSAGES_EN: Readonly<Record<string, string>> = {
  'Невалидно число': 'Invalid number',
  'Дата във формат ГГГГ-ММ-ДД': 'Date in YYYY-MM-DD format',
  'Невалидна дата': 'Invalid date',
  'Код на държава по ISO 3166-1': 'Country code per ISO 3166-1',
  'Схема по списъка EAS': 'Scheme from the EAS code list',
  'Мерна единица по UN/ECE Rec. 20': 'Unit of measure per UN/ECE Rec. 20',
  'Валута по ISO 4217': 'Currency per ISO 4217',
  'Код по списъка VATEX': 'Code from the VATEX list',
  'Трябва да е над 0': 'Must be greater than 0',
  'Процентът е от 0 до 100': 'The percentage is from 0 to 100',
  'Процентът не може да е отрицателен': 'The percentage cannot be negative',
};

type Text = { bg: string; en: string };

const REQUIRED: Text = { bg: 'Полето е задължително', en: 'This field is required' };
const CHOOSE: Text = {
  bg: 'Изберете стойност от списъка',
  en: 'Choose a value from the list',
};
const INVALID: Text = { bg: 'Невалидна стойност', en: 'Invalid value' };

export function inputMessage(message: string): Text {
  const digits = /^До (\d+) знака след запетаята$/.exec(message)?.[1];
  if (digits) return { bg: message, en: `Up to ${digits} digits after the decimal point` };
  return { bg: message, en: INPUT_MESSAGES_EN[message] ?? message };
}

/** Грешката на схемата с думи за човек: вградените текстове на zod са английски и технически. */
export function inputIssueMessage(issue: z.core.$ZodIssue): Text {
  if (/[А-Яа-я]/.test(issue.message)) return inputMessage(issue.message);
  if (issue.code === 'too_small') {
    return issue.origin === 'array'
      ? { bg: 'Добавете поне един ред', en: 'Add at least one line' }
      : REQUIRED;
  }
  if (issue.code === 'too_big') {
    return issue.origin === 'array'
      ? { bg: `Най-много ${issue.maximum}`, en: `At most ${issue.maximum}` }
      : { bg: `До ${issue.maximum} знака`, en: `Up to ${issue.maximum} characters` };
  }
  if (issue.code === 'invalid_type') {
    return /received (undefined|null)$/.test(issue.message) ? REQUIRED : INVALID;
  }
  return issue.code === 'invalid_value' ? CHOOSE : INVALID;
}
