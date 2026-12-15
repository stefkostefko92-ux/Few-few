/**
 * ДДС частта на върнатата сума (SPEC инв. 66): дял от ДДС-а на плащането, пропорционален на върнатото от
 * платеното с ДДС, закръглен половината нагоре. Само цели центове: произведението остава под 2^53.
 */
export function refundVatCents(
  refundedCents: number,
  vatCents: number,
  totalCents: number,
): number {
  const ok =
    Number.isInteger(refundedCents) &&
    Number.isInteger(vatCents) &&
    Number.isInteger(totalCents) &&
    totalCents > 0 &&
    vatCents >= 0 &&
    vatCents <= totalCents &&
    refundedCents >= 1 &&
    refundedCents <= totalCents;
  if (!ok) throw new RangeError('REFUND_AMOUNT');
  return Math.floor((2 * refundedCents * vatCents + totalCents) / (2 * totalCents));
}
