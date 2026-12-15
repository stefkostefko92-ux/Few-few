import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { errorKey } from '@/api/errors';
import {
  photoUrl,
  useDeleteMaintenance,
  useMaintenance,
  type MaintenanceRecord,
} from '@/api/maintenance';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, money } from '@/lib/format';
import { matches } from '@/lib/search';
import { MaintenanceDialog, type FromReport } from '@/maintenance/MaintenanceDialog';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { SearchField } from '@/ui/SearchField';
import { Chip, Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/** Сервизът (SPEC инв. 94): намесите по камион и ремарке, най-новите първи; разходът влиза в маржа по камион. */

/** Състоянието на навигацията е вход отвън (историята на браузъра) — проверява се като всеки вход. */
const RouteState = z.object({
  fromReport: z.object({
    reportId: z.string(),
    vehicleId: z.string().nullable(),
    date: z.iso.date(),
    text: z.string().max(500),
  }),
});

type Open = { record: MaintenanceRecord | null; prefill?: FromReport } | null;

function Row({ r, onEdit }: { r: MaintenanceRecord; onEdit: () => void }) {
  const { t, tag } = useI18n();
  const remove = useDeleteMaintenance();
  const [asking, setAsking] = useState(false);
  const km = r.odometerKm === null ? null : new Intl.NumberFormat(tag).format(r.odometerKm);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-4">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {t(`mnt.kind.${r.kind}`)}
          <span className="font-normal text-ink-2">
            {' '}
            · {r.subject.plate} ({t(`mnt.subject.${r.subject.type}`)})
          </span>
        </p>
        <p className="num text-[13px] text-ink-3">
          {dayLabel(r.performedOn, tag, { weekday: undefined, year: 'numeric' })}
          {r.workshop ? ` · ${r.workshop}` : ''}
          {km ? ` · ${t('mnt.kmValue', { km })}` : ''}
        </p>
        <p className="mt-1 whitespace-pre-line text-[14px]">{r.description}</p>
        {r.reportId && (
          <p className="mt-1">
            <Chip tone="sky">{t('mnt.fromReportDone')}</Chip>
          </p>
        )}
        {r.photos.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2">
            {r.photos.map((p, i) => (
              <li key={p}>
                <a href={photoUrl(r.id, p)} target="_blank" rel="noopener">
                  <img
                    src={photoUrl(r.id, p)}
                    alt={t('mnt.photo', { n: i + 1 })}
                    width={64}
                    height={64}
                    loading="lazy"
                    className="h-16 w-16 rounded-lg border border-line object-cover"
                  />
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {r.costCents !== null && (
          <span className="num font-semibold">{money(r.costCents, tag)}</span>
        )}
        <Button small icon="Edit" onClick={onEdit}>
          {t('common.edit')}
        </Button>
        <Button small variant="ghost" icon="Delete" onClick={() => setAsking(true)}>
          {t('mnt.delete')}
        </Button>
      </div>
      {asking && (
        <Confirm
          open
          title={t('mnt.deleteTitle')}
          text={t('mnt.deleteConfirm')}
          action={t('mnt.delete')}
          cancel={t('common.cancel')}
          close={t('common.close')}
          busy={remove.isPending}
          error={remove.error ? t(errorKey(remove.error)) : null}
          onConfirm={() => remove.mutate(r.id, { onSuccess: () => setAsking(false) })}
          onClose={() => {
            setAsking(false);
            remove.reset();
          }}
        />
      )}
    </li>
  );
}

export function Maintenance() {
  const { t, tag } = useI18n();
  const list = useMaintenance();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState<Open>(null);
  const [query, setQuery] = useState('');

  // „Crea intervento“ от сигнала: диалогът се отваря веднъж, после състоянието се чисти (презареждане не го връща).
  useEffect(() => {
    const parsed = RouteState.safeParse(location.state);
    if (!parsed.success) return;
    setOpen({ record: null, prefill: parsed.data.fromReport });
    void navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);

  const all = list.data?.items ?? [];
  const items = all.filter((r) =>
    matches(
      query,
      t(`mnt.kind.${r.kind}`),
      r.subject.plate,
      r.description,
      r.workshop,
      dayLabel(r.performedOn, tag, { weekday: undefined, year: 'numeric' }),
    ),
  );
  return (
    <>
      <PageHeader title={t('mnt.title')}>
        <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        <Button variant="primary" icon="Add" onClick={() => setOpen({ record: null })}>
          {t('mnt.new')}
        </Button>
      </PageHeader>
      <p className="mb-4 max-w-3xl text-[14px] text-ink-2">{t('mnt.lead')}</p>
      <QueryState query={list} className="mb-4" />
      {list.data?.truncated && (
        <div className="mb-4">
          <Notice>{t('mnt.truncated')}</Notice>
        </div>
      )}
      {list.data && (
        <Panel className="p-6">
          {items.length === 0 ? (
            all.length > 0 ? (
              <Empty icon="Search" text={t('common.noMatches', { q: query.trim() })} />
            ) : (
              <Empty icon="Build" text={t('mnt.empty')} />
            )
          ) : (
            <ul className="divide-y divide-line">
              {items.map((r) => (
                <Row key={r.id} r={r} onEdit={() => setOpen({ record: r })} />
              ))}
            </ul>
          )}
        </Panel>
      )}
      {open && (
        <MaintenanceDialog
          record={open.record}
          prefill={open.prefill}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
