import { useState } from 'react';
import { errorKey } from '@/api/errors';
import { useQuote, type Quote, type QuoteInput, type QuoteLine } from '@/api/tariffs';
import { useI18n, type Translate } from '@/i18n/I18n';
import { money } from '@/lib/format';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice, Panel } from '@/ui/Page';

/** Km от текста „212,4“ (0–100 000); празно — без km; иначе null. */
function kmOf(v: string): number | undefined | null {
  if (!v.trim()) return undefined;
  if (!/^\d{1,6}([.,]\d{1,3})?$/.test(v.trim())) return null;
  const km = Number(v.trim().replace(',', '.'));
  return km <= 100_000 ? km : null;
}

function lineLabel(
  l: QuoteLine,
  quote: Extract<Quote, { ok: true }>,
  t: Translate,
  tag: string,
): string {
  const km =
    quote.distanceM === null
      ? ''
      : (quote.distanceM / 1000).toLocaleString(tag, { maximumFractionDigits: 1 });
  if (l.kind === 'KM') return t('quote.line.KM', { km });
  if (l.kind === 'SURCHARGE' && l.need) {
    return t('quote.line.SURCHARGE', { need: t(`needs.${l.need}`), n: l.qty ?? 0 });
  }
  if (l.kind === 'WEIGHT' || l.kind === 'STOPS')
    return t(`quote.line.${l.kind}`, { n: l.qty ?? 0 });
  return t('quote.line.FIXED');
}

/**
 * Цената от тарифата за черновата (SPEC инв. 98): `quote` не пише нищо, а цената се сменя само с „Usa questo
 * prezzo“ и записа на редактора. Без координати km се въвеждат тук.
 */
export function QuotePanel({
  input,
  onUse,
}: {
  /** null — няма клиент или дата на товарене. */
  input: Omit<QuoteInput, 'km'> | null;
  onUse: (cents: number) => void;
}) {
  const { t, tag } = useI18n();
  const quote = useQuote();
  const [km, setKm] = useState('');
  const kmValue = kmOf(km);
  const payload: QuoteInput | null =
    input && kmValue !== null
      ? { ...input, ...(kmValue === undefined ? {} : { km: kmValue }) }
      : null;
  // Резултатът е само за черновата, която е сметната: сменена спирка, дата или km го скриват.
  const fresh =
    payload !== null &&
    quote.variables !== undefined &&
    JSON.stringify(quote.variables) === JSON.stringify(payload);
  const q = fresh ? quote.data : undefined;
  const run = () => {
    if (payload) quote.mutate(payload);
  };

  return (
    <Panel className="mb-6 p-5">
      <h2 className="text-lg font-bold">{t('quote.title')}</h2>
      <p className="mb-3 text-[14px] text-ink-3">{t('quote.hint')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <TextField
          label={t('quote.km')}
          className="num w-40"
          inputMode="decimal"
          maxLength={10}
          hint={t('quote.kmHint')}
          value={km}
          error={kmValue === null ? t('error.validation') : null}
          onChange={(e) => setKm(e.target.value)}
        />
        <Button
          icon="Payments"
          disabled={!input || kmValue === null || quote.isPending}
          onClick={run}
        >
          {t('quote.calc')}
        </Button>
      </div>
      <div className="mt-3" aria-live="polite">
        {!input && <Notice>{t('quote.needCustomer')}</Notice>}
        {fresh && quote.error && <Notice tone="error">{t(errorKey(quote.error))}</Notice>}
        {q && !q.ok && <Notice tone="error">{t(`quote.err.${q.error}`)}</Notice>}
        {q?.ok && (
          <div className="flex flex-col gap-2">
            <p className="text-[13px] text-ink-3">
              {t('quote.from', { name: q.tariff.name, n: q.ruleSeq })}
            </p>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-[14px]">
              {q.lines.map((l, i) => (
                <div key={i} className="contents">
                  <dt>{lineLabel(l, q, t, tag)}</dt>
                  <dd className="num text-right">{money(l.cents, tag)}</dd>
                </div>
              ))}
              <div className="contents font-bold">
                <dt>{t('quote.total')}</dt>
                <dd className="num text-right">{money(q.totalCents, tag)}</dd>
              </div>
            </dl>
            {q.minApplied && (
              <p className="text-[13px] text-ink-3">
                {t('quote.minApplied', { amount: money(q.subtotalCents, tag) })}
              </p>
            )}
            <div>
              <Button variant="primary" icon="Check" onClick={() => onUse(q.totalCents)}>
                {t('quote.use')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}
