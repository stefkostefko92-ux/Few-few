import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  COMMESSA_STATES,
  useCommesse,
  type Commessa,
  type CommessaFilter,
  type CommessaState,
} from '@/api/commesse';
import { useModule } from '@/api/modules';
import { useCustomers } from '@/api/queries';
import { can, useSession } from '@/app/session';
import { ApplyTariff } from '@/commesse/ApplyTariff';
import { FromDocument } from '@/commesse/FromDocument';
import { ImportCommesse } from '@/commesse/ImportCommesse';
import { dateOf, routeOf, STATE_TONE, tripLink } from '@/commesse/view';
import { useI18n } from '@/i18n/I18n';
import { isIsoDate, money } from '@/lib/format';
import { matches } from '@/lib/search';
import { Button } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Chip, Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { SearchField } from '@/ui/SearchField';

/** The server returns at most this many (`routes/commesse.ts`, newest load date first). */
const LIST_CAP = 500;

/**
 * Commesse — поръчките на клиентите (SPEC инв. 84). Филтрите по състояние, клиент и дати отиват към сървъра,
 * търсенето е по заредените редове. Свободните се отбелязват и стават нов курс. С модула AI_ORDERS — и
 * „Da documento“ (инв. 108).
 */
export function Commesse() {
  const { t, tag } = useI18n();
  const me = useSession();
  const nav = useNavigate();
  const edit = can(me, 'DISPATCHER');
  const [state, setState] = useState<CommessaState | ''>('');
  const [customerId, setCustomerId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [fromDoc, setFromDoc] = useState(false);
  const aiOn = useModule('AI_ORDERS').row?.enabled === true;
  const filter: CommessaFilter = {
    ...(state ? { state } : {}),
    ...(customerId ? { customerId } : {}),
    ...(isIsoDate(from) ? { from } : {}),
    ...(isIsoDate(to) ? { to } : {}),
  };
  const list = useCommesse(filter);
  const customers = useCustomers();
  const all = list.data ?? [];
  const rows = all.filter((c) =>
    matches(
      query,
      c.code,
      c.reference,
      c.customer.name,
      routeOf(c.stops),
      c.notes,
      t(`cm.state.${c.state}`),
    ),
  );
  const chosen = all.filter((c) => picked.has(c.id) && c.state === 'DA_PIANIFICARE');
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      {importing && <ImportCommesse onClose={() => setImporting(false)} />}
      {fromDoc && <FromDocument onClose={() => setFromDoc(false)} />}
      <PageHeader title={t('cm.title')}>
        <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        {edit && (
          <Button icon="Upload" onClick={() => setImporting(true)}>
            {t('import.action')}
          </Button>
        )}
        {edit && aiOn && (
          <Button icon="Description" onClick={() => setFromDoc(true)}>
            {t('aid.action')}
          </Button>
        )}
        {edit && (
          <Link
            to="/commesse/nuova"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-sky px-4 font-semibold text-on-sky"
          >
            <Icon name="Add" size={18} />
            {t('cm.new')}
          </Link>
        )}
      </PageHeader>
      <Panel className="mb-4 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField
            label={t('cm.filter.state')}
            value={state}
            onChange={(e) => setState(e.target.value as CommessaState | '')}
          >
            <option value="">{t('cm.filter.allStates')}</option>
            {COMMESSA_STATES.map((s) => (
              <option key={s} value={s}>
                {t(`cm.state.${s}`)}
              </option>
            ))}
          </SelectField>
          <SelectField
            label={t('cm.filter.customer')}
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
          >
            <option value="">{t('cm.filter.allCustomers')}</option>
            {(customers.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t('cm.filter.from')}
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <TextField
            label={t('cm.filter.to')}
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
      </Panel>
      {edit && (
        <div className="mb-4 flex flex-wrap items-center gap-3" aria-live="polite">
          <Button
            variant="primary"
            icon="Route"
            disabled={chosen.length === 0}
            onClick={() => void nav(tripLink(chosen))}
          >
            {t('cm.createTrip')}
          </Button>
          <ApplyTariff chosen={chosen} />
          <span className="text-[14px] text-ink-2">
            {chosen.length > 0 ? t('cm.selected', { n: chosen.length }) : t('cm.createHint')}
          </span>
        </div>
      )}
      <QueryState query={list} className="mb-4" />
      {all.length >= LIST_CAP && (
        <div className="mb-4">
          <Notice>{t('cm.truncated', { n: LIST_CAP })}</Notice>
        </div>
      )}
      {list.data && all.length === 0 && (
        <Panel>
          <Empty icon="Inventory2" text={t('cm.empty')} />
        </Panel>
      )}
      {all.length > 0 && rows.length === 0 && (
        <Panel>
          <Empty icon="Search" text={t('common.noMatches', { q: query.trim() })} />
        </Panel>
      )}
      {rows.length > 0 && (
        <Panel className="overflow-x-auto">
          <table className="w-full text-left text-[14px] md:min-w-[860px]">
            <thead className="text-[13px] text-ink-3 max-md:sr-only">
              <tr>
                {edit && (
                  <th scope="col" className="w-10 border-b border-line px-4 py-3">
                    <span className="sr-only">{t('cm.createTrip')}</span>
                  </th>
                )}
                {(
                  ['code', 'load', 'customer', 'reference', 'route', 'price', 'state'] as const
                ).map((c) => (
                  <th key={c} scope="col" className="border-b border-line px-4 py-3 font-semibold">
                    {t(`cm.col.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <Row
                  key={c.id}
                  c={c}
                  edit={edit}
                  picked={picked.has(c.id)}
                  onPick={toggle}
                  tag={tag}
                />
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}

/** Ред на таблицата; под 768px — карта: номер, дата и състояние, после клиентът, маршрутът и цената. */
const ROW =
  'border-b border-line last:border-0 hover:bg-panel-2 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1 max-md:px-4 max-md:py-3';
const CELL = 'md:px-4 md:py-3';

function Row({
  c,
  edit,
  picked,
  onPick,
  tag,
}: {
  c: Commessa;
  edit: boolean;
  picked: boolean;
  onPick: (id: string) => void;
  tag: string;
}) {
  const { t } = useI18n();
  const driver = c.trip?.driver;
  return (
    <tr className={ROW}>
      {edit && (
        <td className={`${CELL} max-md:order-1`}>
          {c.state === 'DA_PIANIFICARE' && (
            <input
              type="checkbox"
              className="h-5 w-5 accent-[var(--sky)]"
              aria-label={t('cm.select', { code: c.code })}
              checked={picked}
              onChange={() => onPick(c.id)}
            />
          )}
        </td>
      )}
      <td className={`num ${CELL} max-md:order-2`}>
        <Link to={`/commesse/${c.id}`} className="font-semibold hover:underline">
          {c.code}
        </Link>
        {c.aiDraft && (
          <span className="mt-1 block" title={t('aid.markHint')}>
            <Chip tone="sky">{t('aid.mark')}</Chip>
          </span>
        )}
      </td>
      <td className={`num ${CELL} max-md:order-3`}>{dateOf(c.loadDate, tag)}</td>
      <td className={`${CELL} max-md:order-5 max-md:basis-full max-md:font-semibold`}>
        {c.customer.name}
      </td>
      <td className={`${CELL} max-md:order-6 ${c.reference ? '' : 'max-md:hidden'}`}>
        {c.reference ?? '—'}
      </td>
      <td className={`${CELL} max-md:order-7`}>
        {routeOf(c.stops)}
        <span className="block text-[12px] text-ink-3">
          {t('cm.stopsCount', { n: c.stops.length })}
        </span>
      </td>
      <td className={`num ${CELL} max-md:order-8 max-md:ml-auto`}>
        {c.priceCents === null ? '—' : money(c.priceCents, tag)}
      </td>
      <td className={`${CELL} max-md:order-4 max-md:ml-auto`}>
        <Chip tone={STATE_TONE[c.state]}>{t(`cm.state.${c.state}`)}</Chip>
        {c.trip && (
          <Link
            to={`/viaggi/${c.trip.id}`}
            className="mt-1 block text-[12px] text-sky-ink hover:underline"
          >
            {dateOf(c.trip.date, tag)}
            {driver ? ` · ${driver.firstName} ${driver.lastName}` : ''}
          </Link>
        )}
      </td>
    </tr>
  );
}
