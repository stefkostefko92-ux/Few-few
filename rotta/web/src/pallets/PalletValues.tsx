import { useState, type FormEvent } from 'react';
import {
  useAddPalletValue,
  useDeletePalletValue,
  usePalletValues,
  VALUED_TYPES,
  type PalletValue,
} from '@/api/pallets';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, money, parseEuroToCents, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { SelectField, TextField } from '@/ui/Field';
import { Notice, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { palletError } from './labels';

type Valued = (typeof VALUED_TYPES)[number];

/**
 * Пазарните стойности на палетите (SPEC инв. 100): въвежда ги фирмата от сайта на системата на марката, Rotta
 * не ги сваля. Четат всички в офиса, пише MANAGER+ (бутоните тук и сървърът).
 */
export function PalletValues({ canManage }: { canManage: boolean }) {
  const { t, tag } = useI18n();
  const values = usePalletValues();
  const add = useAddPalletValue();
  const remove = useDeletePalletValue();
  const [type, setType] = useState<Valued>('EPAL');
  const [value, setValue] = useState('');
  const [publishedOn, setPublishedOn] = useState(todayIso());
  const [source, setSource] = useState('');
  const [tried, setTried] = useState(false);
  const [deleting, setDeleting] = useState<PalletValue | null>(null);
  const cents = parseEuroToCents(value, 100_000);
  const valid = cents !== null && cents > 0 && Boolean(publishedOn) && Boolean(source.trim());
  const day = (iso: string) => dayLabel(iso, tag, { weekday: undefined, year: 'numeric' });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!valid || cents === null) return;
    try {
      await add.mutateAsync({
        palletType: type,
        valueCents: cents,
        publishedOn,
        source: source.trim(),
      });
      setValue('');
      setSource('');
      setTried(false);
    } catch {
      // the message below comes from add.error
    }
  }

  const rows = values.data ?? [];
  return (
    <Panel className="p-6">
      <h2 className="text-lg font-bold">{t('pal.values.title')}</h2>
      <p className="mt-1 mb-3 max-w-3xl text-[13px] text-ink-2">{t('pal.values.hint')}</p>
      <QueryState query={values} className="mb-3" />
      {values.data && rows.length === 0 && (
        <p className="py-2 text-[14px] text-ink-3">{t('pal.values.empty')}</p>
      )}
      {rows.length > 0 && (
        <ul className="mb-4 divide-y divide-line">
          {rows.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="num font-semibold">
                  {t(`pal.type.${v.palletType}`)}
                  <span className="font-normal text-ink-2">
                    {' · '}
                    {t('pal.values.row', {
                      value: money(v.valueCents, tag),
                      date: day(v.publishedOn),
                    })}
                  </span>
                </p>
                <p className="text-[13px] text-ink-3 [overflow-wrap:anywhere]">{v.source}</p>
              </div>
              {canManage && (
                <Button small variant="ghost" icon="Delete" onClick={() => setDeleting(v)}>
                  {t('pal.values.delete')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <form
          onSubmit={submit}
          noValidate
          className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[auto_auto_auto_1fr_auto]"
        >
          <SelectField
            label={t('pal.type')}
            value={type}
            onChange={(e) => setType(e.target.value as Valued)}
          >
            {VALUED_TYPES.map((p) => (
              <option key={p} value={p}>
                {t(`pal.type.${p}`)}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t('pal.values.value')}
            className="num"
            inputMode="decimal"
            value={value}
            error={tried && (cents === null || cents <= 0) ? t('error.validation') : null}
            onChange={(e) => setValue(e.target.value)}
          />
          <TextField
            label={t('pal.values.publishedOn')}
            type="date"
            className="num"
            max={todayIso()}
            value={publishedOn}
            error={tried && !publishedOn ? t('error.validation') : null}
            onChange={(e) => setPublishedOn(e.target.value)}
          />
          <TextField
            label={t('pal.values.source')}
            maxLength={200}
            value={source}
            error={tried && !source.trim() ? t('error.validation') : null}
            onChange={(e) => setSource(e.target.value)}
          />
          <Button type="submit" icon="Add" disabled={add.isPending}>
            {t('pal.values.add')}
          </Button>
        </form>
      )}
      {add.error && (
        <div className="mt-3">
          <Notice tone="error">{palletError(t, add.error)}</Notice>
        </div>
      )}
      <Confirm
        open={deleting !== null}
        title={t('pal.values.delete')}
        text={
          deleting
            ? `${t(`pal.type.${deleting.palletType}`)} · ${money(deleting.valueCents, tag)} · ${day(deleting.publishedOn)}`
            : ''
        }
        action={t('pal.values.delete')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        error={remove.error ? palletError(t, remove.error) : null}
        onConfirm={() =>
          deleting && remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })
        }
        onClose={() => {
          setDeleting(null);
          remove.reset();
        }}
      />
    </Panel>
  );
}
