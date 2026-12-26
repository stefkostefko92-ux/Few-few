/**
 * Формата за нов документ (views/app/document-new.ejs) → входът на услугата за издаване. Само
 * преобразува форма (празно поле = липсва, номериране на редовете); проверката е в zod схемата и в ядрото.
 */
/** Основанието за известието (чл. 115, ал. 4, т. 2 ЗДДС) влиза в бележката (BT-22) с този префикс. */
export const NOTE_REASON_PREFIX = 'Основание за известието: ';
/** Основанието на отстъпката на реда (BT-139) — формата носи само процента. */
export const LINE_DISCOUNT = 'Отстъпка';

type Form = Record<string, unknown>;

export function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function decimal(value: unknown): string | undefined {
  const raw = text(value);
  // „12,50“ от българска клавиатура → „12.50“; интервалите за хиляди се махат.
  return raw?.replace(/\s/g, '').replace(',', '.');
}

export function record(value: unknown): Form {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Form)
    : {};
}

export function list(value: unknown): Form[] {
  return rows(value).map((entry) => entry.line);
}

/** Редовете с мястото им във формата (от 0); qs прави обект с ключове „0“, „1“… над 20 реда. */
function rows(value: unknown): Array<{ at: number; line: Form }> {
  if (Array.isArray(value)) return value.map((line, at) => ({ at, line: record(line) }));
  return Object.entries(record(value)).map(([key, line]) => ({
    at: Number(key),
    line: record(line),
  }));
}

/**
 * Попълнените редове. Празен е само ред без наименование, количество, цена и отстъпка (мярката, категорията
 * и ставката идват избрани): ред с цена, но без наименование не изчезва — схемата връща грешка в полето.
 */
export function filledRows(body: unknown): Array<{ at: number; line: Form }> {
  return rows(record(body)['lines']).filter(({ line }) =>
    ['name', 'quantity', 'netPrice', 'discount'].some((key) => text(line[key]) !== undefined),
  );
}

/** Доставката (ВОД): само с държава адресът е този на получателя, ако той е в същата държава. */
function deliveryOf(value: unknown, buyer: Form, buyerCountry: string) {
  const form = record(value);
  const date = text(form['date']);
  const countryCode = text(form['countryCode'])?.toUpperCase();
  const own = { street: text(form['street']), city: text(form['city']) };
  const postalCode = text(form['postalCode']);
  const hasAddress = countryCode ?? own.street ?? own.city ?? postalCode;
  if (!date && !hasAddress) return undefined;
  if (!hasAddress) return { date };
  const asBuyer = countryCode === buyerCountry && !own.street && !own.city && !postalCode;
  const address = asBuyer
    ? {
        street: text(buyer['street']),
        city: text(buyer['city']),
        postalCode: text(buyer['postalCode']),
        countryCode,
      }
    : { ...own, postalCode, countryCode };
  return { date, address };
}

export function formToIssueRequest(body: unknown): Record<string, unknown> {
  const form = record(body);
  const buyer = record(form['buyer']);
  const payment = record(form['payment']);
  const preceding = record(form['preceding']);
  const exemption = record(form['exemption']);
  const lines = filledRows(form).map(({ line }, index) => {
    const category = text(line['category']) ?? 'S';
    const discount = decimal(line['discount']);
    return {
      id: String(index + 1),
      name: text(line['name']),
      // Кодът на избрания артикул (BT-155) — от каталога, без видимо поле във формата.
      sellerItemId: text(line['itemCode']),
      quantity: decimal(line['quantity']),
      unitCode: text(line['unitCode']) ?? 'C62',
      netPrice: decimal(line['netPrice']),
      vat: { category, rate: category === 'O' ? undefined : (decimal(line['rate']) ?? '0') },
      allowanceCharges: discount
        ? [{ isCharge: false, percent: discount, reason: LINE_DISCOUNT }]
        : [],
      attributes: [],
    };
  });
  const eScheme = text(buyer['eScheme']);
  const eValue = text(buyer['eValue']);
  const meansCode = text(payment['meansCode']);
  // Наполовина попълнена двойка не се пропуска мълчаливо — отива към схемата за грешка в полето.
  const exempt = ['category', 'reason', 'code'].some((key) => text(exemption[key]) !== undefined);
  const buyerCountry = text(buyer['countryCode'])?.toUpperCase() ?? 'BG';
  return {
    seriesId: text(form['seriesId']),
    typeCode: text(form['typeCode']) ?? '380',
    issueDate: text(form['issueDate']),
    taxPointDate: text(form['taxPointDate']),
    dueDate: text(form['dueDate']),
    currency: text(form['currency'])?.toUpperCase() ?? 'EUR',
    eurExchangeRate: decimal(form['eurExchangeRate']),
    buyerReference: text(form['buyerReference']),
    orderReference: text(form['orderReference']),
    paymentTerms: text(form['paymentTerms']),
    notes: [
      ...(text(preceding['reason']) ? [`${NOTE_REASON_PREFIX}${text(preceding['reason'])}`] : []),
      ...(text(form['note']) ? [text(form['note'])] : []),
    ] as string[],
    precedingInvoices:
      (text(preceding['number']) ?? text(preceding['issueDate']))
        ? [{ number: text(preceding['number']), issueDate: text(preceding['issueDate']) }]
        : [],
    buyer: {
      name: text(buyer['name']),
      legalId: text(buyer['legalId']),
      vatId: text(buyer['vatId'])?.replace(/\s/g, '').toUpperCase(),
      address: {
        street: text(buyer['street']),
        city: text(buyer['city']),
        postalCode: text(buyer['postalCode']),
        countryCode: buyerCountry,
      },
      electronicAddress: (eScheme ?? eValue) ? { scheme: eScheme, value: eValue } : undefined,
      // BT-58 — имейлът на получателя: писмата на повтарящите се и напомнянията (SPEC 51–52).
      contact: text(buyer['email']) ? { email: text(buyer['email'])?.toLowerCase() } : undefined,
    },
    delivery: deliveryOf(form['delivery'], buyer, buyerCountry),
    payment: meansCode
      ? {
          meansCode,
          accountId: text(payment['accountId'])?.replace(/\s/g, '').toUpperCase(),
          bic: text(payment['bic'])?.toUpperCase(),
        }
      : undefined,
    allowanceCharges: [],
    vatExemptions: exempt
      ? [
          {
            category: text(exemption['category']),
            reason: text(exemption['reason']),
            reasonCode: text(exemption['code']),
          },
        ]
      : [],
    lines,
  };
}
