import { at, child, children, textAt, trueAt, type XmlNode } from '../xml/parse.js';
import { dec, isDecimalText, round, toCents } from '../einvoice/decimal.js';
import { isIsoDate } from '../recurring/schedule.js';
import { BankFormatError, MAX_ENTRIES, type BankEntry, type BankReadResult } from './entries.js';

/**
 * ISO 20022 camt.053 (BkToCstmrStmt, версии .001.02–.001.13 — пространството не се гледа): от всеки
 * Stmt/Ntry се взимат само осчетоводените постъпления (CdtDbtInd = CRDT, без сторно). Запис с няколко
 * TxDtls (сборно постъпление) дава ред за всяка транзакция-постъпление със своята сума във валутата на
 * сметката; удръжките в него (DBIT — такса) не са постъпления.
 */
function cents(text: string | undefined): bigint | null {
  const value = text?.trim();
  if (!value || !isDecimalText(value)) return null;
  return toCents(round(dec(value), 2));
}

function remittance(tx: XmlNode | undefined, entry: XmlNode): string {
  const rmt = child(tx, 'RmtInf');
  const parts = [
    ...children(rmt, 'Ustrd').map((u) => u.text.trim()),
    ...children(rmt, 'Strd').map((s) => textAt(s, 'CdtrRefInf/Ref') ?? ''),
    textAt(tx, 'AddtlTxInf') ?? '',
    textAt(entry, 'AddtlNtryInf') ?? '',
  ];
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 1000);
}

function party(tx: XmlNode | undefined): { name?: string; iban?: string } {
  const parties = child(tx, 'RltdPties');
  return {
    name: textAt(parties, 'Dbtr/Nm') ?? textAt(parties, 'Dbtr/Pty/Nm'),
    iban: textAt(parties, 'DbtrAcct/Id/IBAN'),
  };
}

/** Сумата на транзакцията във валутата на записа: `Amt`, после `TxAmt` (тя може да е в друга валута). */
function txAmount(tx: XmlNode, currency: string): bigint | null {
  for (const node of [child(tx, 'Amt'), at(tx, 'AmtDtls/TxAmt/Amt')]) {
    if (node?.attrs['Ccy'] !== currency) continue;
    const amount = cents(node.text);
    if (amount !== null) return amount;
  }
  return null;
}

/** Датата на осчетоводяване; без нея — вальорът. */
function bookingDate(entry: XmlNode): string | null {
  for (const path of ['BookgDt/Dt', 'BookgDt/DtTm', 'ValDt/Dt', 'ValDt/DtTm']) {
    const date = (textAt(entry, path) ?? '').trim().slice(0, 10);
    if (isIsoDate(date)) return date;
  }
  return null;
}

/**
 * Референцията на банката. „NOTPROVIDED“ (ISO 20022: наредителят не е дал референция) не е референция.
 * Ключът на реда обаче остава с нея (`keyRef`) — иначе вече внесен ред би влязъл втори път.
 */
function references(tx: XmlNode | undefined, entryRef: string | undefined) {
  const own = textAt(tx, 'Refs/AcctSvcrRef');
  const endToEnd = textAt(tx, 'Refs/EndToEndId');
  const provided = endToEnd?.trim().toUpperCase() === 'NOTPROVIDED' ? undefined : endToEnd;
  const bankRef = (own ?? provided ?? entryRef)?.slice(0, 100);
  const keyRef = (own ?? endToEnd ?? entryRef)?.slice(0, 100);
  return keyRef === bankRef ? { bankRef } : { bankRef, keyRef };
}

export function readCamt053(root: XmlNode): BankReadResult {
  const statement = child(root, 'BkToCstmrStmt');
  if (root.name !== 'Document' || !statement) throw new BankFormatError('notCamt');
  const out: BankEntry[] = [];
  let skipped = 0;
  for (const stmt of children(statement, 'Stmt')) {
    for (const entry of children(stmt, 'Ntry')) {
      if (textAt(entry, 'CdtDbtInd') !== 'CRDT') continue;
      if (trueAt(entry, 'RvslInd')) continue;
      const status = textAt(entry, 'Sts/Cd') ?? textAt(entry, 'Sts');
      if (status && status !== 'BOOK') continue;
      const booked = bookingDate(entry);
      if (!booked) {
        skipped += 1;
        continue;
      }
      const amountNode = child(entry, 'Amt');
      const currency = amountNode?.attrs['Ccy'] ?? '';
      const entryRef = textAt(entry, 'AcctSvcrRef') ?? textAt(entry, 'NtryRef');
      const txs = children(entry, 'NtryDtls').flatMap((d) => children(d, 'TxDtls'));
      // Поредният номер е по всички транзакции — той влиза в референцията, а тя — в ключа на реда.
      const credits = [...txs.entries()].filter(([, tx]) => textAt(tx, 'CdtDbtInd') !== 'DBIT');
      // Сборно постъпление се разделя само ако всяка транзакция носи своята сума; иначе — цялото.
      const split =
        txs.length > 1 &&
        credits.length > 0 &&
        credits.every(([, tx]) => txAmount(tx, currency) !== null);
      const parts: Array<[number, XmlNode | undefined]> = split
        ? credits
        : [credits[0] ?? [0, txs[0]]];
      for (const [i, tx] of parts) {
        const amount = split && tx ? txAmount(tx, currency) : cents(amountNode?.text);
        if (amount === null) skipped += 1;
        if (amount === null || amount <= 0n) continue;
        const who = party(tx);
        out.push({
          bookingDate: booked,
          amountCents: amount,
          currency: currency.toUpperCase(),
          counterparty: who.name?.slice(0, 200),
          counterpartyIban: who.iban?.replace(/\s/g, '').toUpperCase(),
          remittance: remittance(tx, entry),
          ...references(tx, entryRef && split ? `${entryRef}#${i + 1}` : entryRef),
        });
        if (out.length > MAX_ENTRIES) throw new BankFormatError('tooMany');
      }
    }
  }
  return { entries: out, skipped };
}

/** Има ли XML-ът вид на camt.053 (за разпознаване на файла). */
export function isCamt(root: XmlNode): boolean {
  return root.name === 'Document' && at(root, 'BkToCstmrStmt') !== undefined;
}
