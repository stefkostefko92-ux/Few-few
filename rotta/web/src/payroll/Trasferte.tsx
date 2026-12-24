import { useState } from 'react';
import {
  useMonthTrasferte,
  useVoidTrasfertaCorrection,
  type TrasfertaCorrection,
} from '@/api/trasferte';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { money } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { payErrorKey, shortDay } from './format';
import { ReasonDialog } from './ReasonDialog';
import { TrasfertaForm } from './TrasfertaForm';
import {
  amountSourceLabel,
  bandLabel,
  correctionParts,
  dayFlags,
  hours,
  trfWarning,
} from './trasfertaFormat';

const TH = 'py-1 pr-2 font-semibold';

/**
 * Командировките на шофьора за месеца (SPEC инв. 93): предложение по ден от затворените спирки и часовете на
 * смяната, никога от GPS позициите. Сумата е „proposta“ по CCNL; данъкът и решението са на консултанта.
 */
export function Trasferte({
  driverId,
  month,
  editable,
}: {
  driverId: string;
  month: string;
  editable: boolean;
}) {
  const { t, tag } = useI18n();
  const q = useMonthTrasferte(driverId, month);
  const voidOne = useVoidTrasfertaCorrection();
  const [voiding, setVoiding] = useState<TrasfertaCorrection | null>(null);
  const [voidError, setVoidError] = useState<MessageKey | null>(null);
  const data = q.data;
  const open = Boolean(data && !data.closed && editable);

  return (
    <section aria-labelledby="pay-trasferte">
      <h3 id="pay-trasferte" className="mb-1 font-bold">
        {t('trf.title')}
      </h3>
      <p className="mb-2 text-[13px] text-ink-3">{t('trf.note')}</p>
      <QueryState query={q} />
      {data?.baseMissing && <Notice tone="error">{t('trf.baseMissing')}</Notice>}
      {data && !data.baseMissing && data.days.length === 0 && (
        <p className="text-[13px] text-ink-3">{t('trf.none')}</p>
      )}
      {data && data.days.length > 0 && (
        <div className="overflow-x-auto">
          <table className="num w-full text-[12.5px]">
            <thead className="text-left text-[11.5px] text-ink-3">
              <tr>
                <th scope="col" className={TH}>
                  {t('pay.col.date')}
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  {t('trf.col.away')}
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  {t('trf.col.abroad')}
                </th>
                <th scope="col" className={TH}>
                  {t('trf.col.countries')}
                </th>
                <th scope="col" className={TH}>
                  {t('trf.col.band')}
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  {t('trf.col.amount')}
                </th>
                <th scope="col" className={TH}>
                  {t('trf.col.regime')}
                </th>
                <th scope="col" className={TH}>
                  {t('trf.col.notes')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.days.map((d) => (
                <tr key={d.date}>
                  <th scope="row" className="py-1 pr-2 text-left font-semibold">
                    {shortDay(d.date, tag)}
                  </th>
                  <td className="py-1 pr-2 text-right">{hours(d.awayMin)}</td>
                  <td className="py-1 pr-2 text-right">
                    {d.abroadMin === null ? t('trf.mixed') : hours(d.abroadMin)}
                  </td>
                  <td className="py-1 pr-2">{d.countries.join(' ')}</td>
                  <td className="py-1 pr-2">{bandLabel(d.band, t)}</td>
                  <td className="py-1 pr-2 text-right">
                    {d.verify
                      ? t('trf.verify')
                      : d.amountCents === null
                        ? '—'
                        : money(d.amountCents, tag)}
                    {d.amountSource && (
                      <span className="block text-[11.5px] text-ink-3">
                        {amountSourceLabel(d.amountSource, t)}
                      </span>
                    )}
                  </td>
                  <td className="py-1 pr-2 text-ink-2">{d.regime}</td>
                  <td className="py-1">
                    {dayFlags(d, t).join(' · ')}
                    {d.warnings.length > 0 && (
                      <span className="block text-danger">
                        {d.warnings.map((w) => trfWarning(w, t)).join(', ')}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.corrections.length > 0 && (
        <>
          <h4 className="mt-4 mb-1 text-[13.5px] font-semibold">{t('trf.corrections')}</h4>
          <ul className="num divide-y divide-line text-[13.5px]">
            {data.corrections.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-1.5">
                <span className="min-w-[190px] font-semibold">
                  {shortDay(c.date, tag)} · {correctionParts(c, t).join(' · ')}
                </span>
                <span className="flex-1 text-ink-3">{c.reason}</span>
                {open && (
                  <Button small variant="ghost" icon="Block" onClick={() => setVoiding(c)}>
                    {t('pay.adj.void')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {open && <TrasfertaForm driverId={driverId} month={month} />}
      <ReasonDialog
        open={voiding !== null}
        title={t('pay.adj.void')}
        action={t('pay.adj.void')}
        busy={voidOne.isPending}
        error={voidError ? t(voidError) : null}
        onClose={() => {
          setVoiding(null);
          setVoidError(null);
        }}
        onConfirm={(reason) =>
          voiding &&
          voidOne.mutate(
            { id: voiding.id, reason },
            {
              onSuccess: () => setVoiding(null),
              onError: (err) => setVoidError(payErrorKey(err)),
            },
          )
        }
      />
    </section>
  );
}
