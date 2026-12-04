import { useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { useCompanyProfile } from '@/api/documents';
import { useDepot, useSaveDepot, type Depot } from '@/api/depot';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/**
 * „Rientro in sede“ (SPEC инв. 89): адресът, в който се връщат камионите, и дали всеки нов курс завършва там.
 * Един адрес за фирмата, не личен адрес на шофьор. Виждат го всички, пише ADMIN+.
 */
type Field = 'address' | 'postalCode' | 'city' | 'province' | 'country';
const FIELDS: { key: Field; label: MessageKey; span: string; max: number }[] = [
  { key: 'address', label: 'company.address', span: 'sm:col-span-3', max: 300 },
  { key: 'postalCode', label: 'company.postalCode', span: 'sm:col-span-1', max: 16 },
  { key: 'city', label: 'company.city', span: 'sm:col-span-2', max: 120 },
  { key: 'province', label: 'company.province', span: 'sm:col-span-1', max: 8 },
  { key: 'country', label: 'company.country', span: 'sm:col-span-2', max: 2 },
];
const FIX: Partial<Record<Field, MessageKey>> = {
  postalCode: 'company.err.postalCode',
  province: 'company.err.province',
  country: 'company.err.country',
};

type Draft = Record<Field, string> & { autoReturn: boolean };
const draftOf = (d: Depot): Draft => ({
  address: d.address ?? '',
  postalCode: d.postalCode ?? '',
  city: d.city ?? '',
  province: d.province ?? '',
  country: d.country,
  autoReturn: d.autoReturn,
});
const orNull = (v: string): string | null => (v.trim() ? v.trim() : null);
const isField = (f: string): f is Field => FIELDS.some((x) => x.key === f);

export function DepotSettings() {
  const { t } = useI18n();
  const me = useSession();
  const editable = can(me, 'ADMIN') && !me.support;
  const depot = useDepot();
  const profile = useCompanyProfile();
  const save = useSaveDepot();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const [invalid, setInvalid] = useState<ReadonlySet<Field>>(new Set());
  useEffect(() => {
    if (depot.data) setDraft(draftOf(depot.data));
  }, [depot.data]);
  if (!depot.data || !draft) return <QueryState query={depot} />;
  const legal = profile.data;

  function edit(next: Draft) {
    setDraft(next);
    save.reset();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setFailure(null);
    setInvalid(new Set());
    try {
      await save.mutateAsync({
        address: orNull(draft.address),
        postalCode: orNull(draft.postalCode),
        city: orNull(draft.city),
        province: orNull(draft.province)?.toUpperCase() ?? null,
        country: draft.country.trim().toUpperCase() || 'IT',
        autoReturn: draft.autoReturn,
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DEPOT_MISSING') {
        setFailure('depot.err.missing');
        return;
      }
      if (err instanceof ApiError) setInvalid(new Set(err.fields.filter(isField)));
      setFailure(errorKey(err));
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <p className="text-[14px] text-ink-2">{t('depot.lead')}</p>
      <fieldset disabled={!editable} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
        <legend className="sr-only">{t('settings.depot')}</legend>
        {FIELDS.map((f) => (
          <TextField
            key={f.key}
            label={t(f.label)}
            className={f.span}
            maxLength={f.max}
            value={draft[f.key]}
            error={invalid.has(f.key) ? t(FIX[f.key] ?? 'company.err.other') : null}
            onChange={(e) => {
              edit({ ...draft, [f.key]: e.target.value });
              if (invalid.has(f.key)) setInvalid(new Set([...invalid].filter((k) => k !== f.key)));
            }}
          />
        ))}
        <label className="flex min-h-11 items-center gap-2 text-[14px] font-semibold sm:col-span-6">
          <input
            type="checkbox"
            className="h-5 w-5 accent-[var(--sky-ink)]"
            checked={draft.autoReturn}
            onChange={(e) => edit({ ...draft, autoReturn: e.target.checked })}
          />
          {t('depot.auto')}
        </label>
      </fieldset>
      <p className="text-[13px] text-ink-3">{t('depot.autoHint')}</p>
      <Notice tone="info">{t('depot.appNote')}</Notice>
      {failure && <Notice tone="error">{t(failure)}</Notice>}
      {save.isSuccess && <Notice tone="ok">{t('depot.saved')}</Notice>}
      {editable && (
        <div className="flex flex-wrap gap-3">
          {legal?.address && (
            <Button
              icon="ContentCopy"
              onClick={() =>
                edit({
                  ...draft,
                  address: legal.address ?? '',
                  postalCode: legal.postalCode ?? '',
                  city: legal.city ?? '',
                  province: legal.province ?? '',
                  country: legal.country,
                })
              }
            >
              {t('depot.copy')}
            </Button>
          )}
          <Button type="submit" variant="primary" icon="Check" disabled={save.isPending}>
            {t('depot.save')}
          </Button>
        </div>
      )}
    </form>
  );
}
