import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import {
  useCompanyProfile,
  useSaveCompanyProfile,
  type CompanyProfile,
  type ProfileInput,
} from '@/api/documents';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/** Данните на превозвача (SPEC инв. 70): виждат ги всички, пише ги ADMIN+. */
type Field = keyof ProfileInput;
const FIELDS: { key: Field; label: MessageKey; span: string; max: number }[] = [
  { key: 'legalName', label: 'company.legalName', span: 'sm:col-span-4', max: 200 },
  { key: 'taxCode', label: 'company.taxCode', span: 'sm:col-span-2', max: 16 },
  { key: 'address', label: 'company.address', span: 'sm:col-span-3', max: 300 },
  { key: 'postalCode', label: 'company.postalCode', span: 'sm:col-span-1', max: 16 },
  { key: 'city', label: 'company.city', span: 'sm:col-span-1', max: 120 },
  { key: 'province', label: 'company.province', span: 'sm:col-span-1', max: 8 },
  { key: 'country', label: 'company.country', span: 'sm:col-span-2', max: 2 },
  { key: 'alboNumber', label: 'company.alboNumber', span: 'sm:col-span-4', max: 32 },
  { key: 'phone', label: 'company.phone', span: 'sm:col-span-2', max: 32 },
  { key: 'email', label: 'company.email', span: 'sm:col-span-2', max: 254 },
  { key: 'pec', label: 'company.pec', span: 'sm:col-span-2', max: 254 },
  { key: 'iban', label: 'company.iban', span: 'sm:col-span-4', max: 34 },
  { key: 'reaOffice', label: 'company.reaOffice', span: 'sm:col-span-1', max: 2 },
  { key: 'reaNumber', label: 'company.reaNumber', span: 'sm:col-span-1', max: 20 },
];

type Draft = Record<Field, string>;
const draftOf = (p: CompanyProfile): Draft => ({
  legalName: p.legalName ?? '',
  taxCode: p.taxCode ?? '',
  address: p.address ?? '',
  postalCode: p.postalCode ?? '',
  city: p.city ?? '',
  province: p.province ?? '',
  country: p.country,
  phone: p.phone ?? '',
  email: p.email ?? '',
  pec: p.pec ?? '',
  alboNumber: p.alboNumber ?? '',
  iban: p.iban ?? '',
  reaOffice: p.reaOffice ?? '',
  reaNumber: p.reaNumber ?? '',
});
const orNull = (v: string): string | null => (v.trim() ? v.trim() : null);

/** Какво да поправи човек, по поле; PEC е имейл. Непознато поле → общото съобщение. */
const FIX: Partial<Record<Field, MessageKey>> = {
  taxCode: 'company.err.taxCode',
  iban: 'company.err.iban',
  province: 'company.err.province',
  postalCode: 'company.err.postalCode',
  country: 'company.err.country',
  email: 'company.err.email',
  pec: 'company.err.email',
  reaOffice: 'company.err.reaOffice',
};
const isField = (f: string): f is Field => FIELDS.some((x) => x.key === f);

export function CompanySettings() {
  const { t } = useI18n();
  const me = useSession();
  const editable = can(me, 'ADMIN') && !me.support;
  const profile = useCompanyProfile();
  const save = useSaveCompanyProfile();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState(false);
  const [failure, setFailure] = useState<MessageKey>('error.validation');
  // Полетата, които сървърът отказа (инв. 70): оцветени, с обяснение; първото получава фокуса.
  const [invalid, setInvalid] = useState<ReadonlySet<Field>>(new Set());
  const form = useRef<HTMLFormElement>(null);
  // Само след отказано запазване — не при всяка поправка, иначе фокусът скача, докато човек пише.
  const [rejected, setRejected] = useState(0);
  useEffect(() => {
    if (rejected > 0)
      form.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
  }, [rejected]);
  useEffect(() => {
    if (profile.data) setDraft(draftOf(profile.data));
  }, [profile.data]);
  if (!profile.data || !draft) return <QueryState query={profile} />;
  const p = profile.data;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setError(false);
    setInvalid(new Set());
    save.reset();
    try {
      await save.mutateAsync({
        legalName: orNull(draft.legalName),
        taxCode: orNull(draft.taxCode),
        address: orNull(draft.address),
        postalCode: orNull(draft.postalCode),
        city: orNull(draft.city),
        province: orNull(draft.province),
        country: draft.country.trim() || 'IT',
        phone: orNull(draft.phone),
        email: orNull(draft.email),
        pec: orNull(draft.pec),
        alboNumber: orNull(draft.alboNumber),
        iban: orNull(draft.iban)?.replace(/\s/g, '').toUpperCase() ?? null,
        reaOffice: orNull(draft.reaOffice)?.toUpperCase() ?? null,
        reaNumber: orNull(draft.reaNumber),
      });
    } catch (e) {
      setError(true);
      // Имейлът или PEC-ът може да е единственият контакт за правата в информацията за Presenze.
      setFailure(
        e instanceof ApiError && e.code === 'INFO_CONTACT_MISSING'
          ? 'company.err.INFO_CONTACT_MISSING'
          : errorKey(e),
      );
      if (e instanceof ApiError) setInvalid(new Set(e.fields.filter(isField)));
      setRejected((n) => n + 1);
    }
  }
  const wrong = FIELDS.filter((f) => invalid.has(f.key));

  return (
    <form ref={form} onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <p className="text-[14px] text-ink-2">{t('company.lead')}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14px]">
        <dt className="text-ink-3">{t('company.name')}</dt>
        <dd className="font-semibold">{p.name}</dd>
        <dt className="text-ink-3">{t('company.vatNumber')}</dt>
        <dd className="num">{p.vatNumber ?? '—'}</dd>
      </dl>
      <fieldset disabled={!editable} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
        <legend className="sr-only">{t('settings.company')}</legend>
        {FIELDS.map((f) => (
          <TextField
            key={f.key}
            label={t(f.label)}
            className={f.span}
            maxLength={f.max}
            type={
              f.key === 'email' || f.key === 'pec' ? 'email' : f.key === 'phone' ? 'tel' : 'text'
            }
            value={draft[f.key]}
            error={invalid.has(f.key) ? t(FIX[f.key] ?? 'company.err.other') : null}
            onChange={(e) => {
              setDraft({ ...draft, [f.key]: e.target.value });
              if (invalid.has(f.key)) setInvalid(new Set([...invalid].filter((k) => k !== f.key)));
            }}
          />
        ))}
      </fieldset>
      {error && (
        <Notice tone="error">
          {wrong.length > 0
            ? t('company.invalid', { fields: wrong.map((f) => t(f.label)).join(', ') })
            : t(failure)}
        </Notice>
      )}
      {save.isSuccess && <Notice tone="ok">{t('company.saved')}</Notice>}
      {editable && (
        <div>
          <Button type="submit" icon="Check" disabled={save.isPending}>
            {t('company.save')}
          </Button>
        </div>
      )}
    </form>
  );
}
