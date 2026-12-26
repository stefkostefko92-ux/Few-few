import { useState, type FormEvent } from 'react';
import { useCarriers } from '@/api/carriers';
import { COST_KINDS, useAddCost, useDeleteCost, useTripCosts, type CostKind } from '@/api/costs';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { money, parseEuroToCents } from '@/lib/format';
import { Button, IconButton } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/Field';
import { Chip, Notice, Panel } from '@/ui/Page';

/**
 * Разходите на един курс и маржът му (SPEC инв. 72) — само MANAGER+. Разходът SUBCONTRACT сочи подизпълнителя и
 * носи проверките му като предупреждения, без да спира записа (инв. 95).
 */
export function TripCosts({ tripId }: { tripId: string }) {
  const { t, tag } = useI18n();
  const data = useTripCosts(tripId, true);
  const add = useAddCost(tripId);
  const remove = useDeleteCost(tripId);
  const [kind, setKind] = useState<CostKind>('FUEL');
  const [carrierId, setCarrierId] = useState('');
  const carriers = useCarriers(kind === 'SUBCONTRACT');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState(false);
  if (!data.data) return null;
  const d = data.data;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const cents = parseEuroToCents(amount);
    setError(cents === null);
    if (cents === null) return;
    await add.mutateAsync({
      kind,
      amountCents: cents,
      note: note.trim() || null,
      ...(kind === 'SUBCONTRACT' ? { carrierId: carrierId || null } : {}),
    });
    setAmount('');
    setNote('');
  }

  return (
    <Panel className="p-5">
      <h2 className="mb-3 font-bold">{t('cost.title')}</h2>
      <dl className="num grid grid-cols-[1fr_auto] gap-y-1 text-[14px]">
        <dt className="text-ink-3">{t('cost.price')}</dt>
        <dd>{d.priceCents === null ? '—' : money(d.priceCents, tag)}</dd>
        <dt className="text-ink-3">{t('cost.total')}</dt>
        <dd>{money(d.totalCostCents, tag)}</dd>
        <dt className="font-bold">{t('margin.margin')}</dt>
        <dd
          className={`font-bold ${d.marginCents !== null && d.marginCents < 0 ? 'text-danger' : ''}`}
        >
          {d.marginCents === null ? '—' : money(d.marginCents, tag)}
        </dd>
      </dl>
      {d.priceCents === null && <p className="mt-2 text-[13px] text-ink-3">{t('cost.noPrice')}</p>}
      {d.costs.length > 0 && (
        <ul className="mt-3 divide-y divide-line text-[14px]">
          {d.costs.map((c) => (
            <li key={c.id} className="flex items-center gap-2 py-1.5">
              <span className="flex-1">
                {t(`cost.kind.${c.kind}`)}
                {c.carrier && <span className="block text-[13px]">{c.carrier.name}</span>}
                {c.note && <span className="block text-[12px] text-ink-3">{c.note}</span>}
                {(c.warnings ?? []).length > 0 && (
                  <span className="mt-1 flex flex-wrap gap-1">
                    {(c.warnings ?? []).map((w) => (
                      <Chip key={w} tone="live">
                        {t(`cost.warn.${w}` as MessageKey)}
                      </Chip>
                    ))}
                  </span>
                )}
              </span>
              <span className="num">{money(c.amountCents, tag)}</span>
              <IconButton
                icon="Delete"
                label={t('cost.remove')}
                onClick={() => !remove.isPending && remove.mutate(c.id)}
              />
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="mt-4 grid grid-cols-2 gap-3">
        <SelectField
          label={t('cost.kind')}
          value={kind}
          onChange={(e) => setKind(e.target.value as CostKind)}
        >
          {COST_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`cost.kind.${k}`)}
            </option>
          ))}
        </SelectField>
        {kind === 'SUBCONTRACT' && (
          <SelectField
            label={t('cost.carrier')}
            value={carrierId}
            onChange={(e) => setCarrierId(e.target.value)}
          >
            <option value="">{t('cost.carrier.none')}</option>
            {(carriers.data ?? [])
              .filter((k) => k.active || k.id === carrierId)
              .map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
          </SelectField>
        )}
        <TextField
          label={t('cost.amount')}
          inputMode="decimal"
          className="num"
          required
          value={amount}
          error={error ? t('error.validation') : null}
          onChange={(e) => setAmount(e.target.value)}
        />
        <TextField
          label={t('cost.note')}
          className="col-span-2"
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="col-span-2">
          <Button type="submit" icon="Add" disabled={add.isPending}>
            {t('cost.add')}
          </Button>
        </div>
        {add.isError && (
          <div className="col-span-2">
            <Notice tone="error">{t('error.generic')}</Notice>
          </div>
        )}
      </form>
    </Panel>
  );
}
