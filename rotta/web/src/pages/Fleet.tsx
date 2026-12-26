import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { useActiveAssignments } from '@/api/assignments';
import { useDrivers, useFleet, useSaveFleet, type FleetKind } from '@/api/queries';
import { Assignments } from '@/fleet/Assignments';
import { todayIso } from '@/lib/format';
import { parseMassKg, vehicleFuelClass } from '@/lib/fuel';
import { matches } from '@/lib/search';
import { EURO_CLASSES, type EuroClass, type Vehicle } from '@/api/schemas';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Segmented, SelectField, TextField } from '@/ui/Field';
import { SearchField } from '@/ui/SearchField';
import { Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { ImportRegistry } from '@/import/ImportRegistry';
import type { MessageKey } from '@/i18n/it';
import { QueryState } from '@/ui/QueryState';

/** The server's rule (`registry-schemas.ts`): 2–15 letters, digits, spaces or dashes. */
const PLATE = /^[A-Z0-9 -]{2,15}$/;

/** Влекачи и ремаркета: регистрационен номер и описание. */
export function Fleet() {
  const { t, tag } = useI18n();
  const me = useSession();
  const editable = can(me, 'DISPATCHER');
  const [kind, setKind] = useState<FleetKind>('vehicles');
  const [importing, setImporting] = useState(false);
  const items = useFleet(kind);
  const save = useSaveFleet(kind);
  const [editing, setEditing] = useState<Partial<Vehicle> | null>(null);
  const [plate, setPlate] = useState('');
  const [description, setDescription] = useState('');
  const [mass, setMass] = useState('');
  const [euro, setEuro] = useState<EuroClass | ''>('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [tried, setTried] = useState(false);
  const plateOk = PLATE.test(plate.trim());
  const trucks = kind === 'vehicles';
  const massKg = parseMassKg(mass);
  const massOk = !trucks || !mass.trim() || massKg !== null;
  const [drivingOf, setDrivingOf] = useState<{ id: string; plate: string } | null>(null);
  const active = useActiveAssignments(todayIso());
  const drivers = useDrivers();
  const nameOf = (id: string) => {
    const d = (drivers.data ?? []).find((x) => x.id === id);
    return d ? `${d.firstName} ${d.lastName}` : '';
  };
  const driversOf = (vehicleId: string) =>
    (active.data ?? [])
      .filter((a) => a.vehicleId === vehicleId)
      .map((a) => nameOf(a.driverId))
      .filter(Boolean);
  const [query, setQuery] = useState('');
  const rows = (items.data ?? []).filter((v) =>
    matches(query, v.plate, v.description, ...(kind === 'vehicles' ? driversOf(v.id) : [])),
  );

  const open = (v: Partial<Vehicle>) => {
    setEditing(v);
    setPlate(v.plate ?? '');
    setDescription(v.description ?? '');
    setMass(v.massKg ? String(v.massKg) : '');
    setEuro(v.euroClass ?? '');
    setError(null);
    setTried(false);
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (!plateOk || !massOk) return;
    try {
      await save.mutateAsync({
        ...(editing?.id ? { id: editing.id } : {}),
        plate: plate.trim(),
        description: description.trim() || null,
        ...(trucks ? { massKg, euroClass: euro || null } : {}),
      });
      setEditing(null);
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'PLATE_EXISTS'
          ? 'fleet.err.PLATE_EXISTS'
          : errorKey(err),
      );
    }
  }

  return (
    <>
      <PageHeader title={t('fleet.title')}>
        <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        <Segmented
          label={t('fleet.title')}
          value={kind}
          onChange={setKind}
          options={[
            { value: 'vehicles', label: t('fleet.vehicles') },
            { value: 'trailers', label: t('fleet.trailers') },
          ]}
        />
        {editable && (
          <Button icon="Upload" onClick={() => setImporting(true)}>
            {t('reg.action')}
          </Button>
        )}
        {editable && (
          <Button variant="primary" icon="Add" onClick={() => open({})}>
            {t('fleet.new')}
          </Button>
        )}
      </PageHeader>
      {importing && <ImportRegistry kind={kind} onClose={() => setImporting(false)} />}
      <QueryState query={items} className="mb-4" />
      {items.data && items.data.length === 0 && (
        <Panel>
          <Empty icon="LocalShipping" text={t('fleet.empty')} />
        </Panel>
      )}
      {items.data && items.data.length > 0 && rows.length === 0 && (
        <Panel>
          <Empty icon="Search" text={t('common.noMatches', { q: query.trim() })} />
        </Panel>
      )}
      {rows.length > 0 && (
        <Panel>
          <ul className="divide-y divide-line">
            {rows.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                <span className="num w-32 shrink-0 font-bold tracking-wide">{v.plate}</span>
                <span className="min-w-[160px] flex-1 text-ink-2">
                  {v.description ?? ''}
                  {trucks && vehicleFuelClass(v.massKg) && (
                    <span className="num block text-[13px] text-ink-3">
                      {v.massKg?.toLocaleString(tag)} kg ·{' '}
                      {t('fuel.class', { cls: vehicleFuelClass(v.massKg) ?? '' })}
                      {v.euroClass && ` · ${t(`ftx.euro.${v.euroClass}`)}`}
                    </span>
                  )}
                  {kind === 'vehicles' && (
                    <span className="block text-[13px] text-ink-3">
                      {(() => {
                        const names = driversOf(v.id);
                        return names.length
                          ? t('assign.current', { names: names.join(', ') })
                          : t('assign.none');
                      })()}
                    </span>
                  )}
                </span>
                {kind === 'vehicles' && (
                  <Button
                    small
                    variant="ghost"
                    icon="IdCard"
                    onClick={() => setDrivingOf({ id: v.id, plate: v.plate })}
                  >
                    {t('assign.action')}
                  </Button>
                )}
                {editable && (
                  <Button small variant="ghost" icon="Edit" onClick={() => open(v)}>
                    {t('common.edit')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {drivingOf && <Assignments vehicle={drivingOf} onClose={() => setDrivingOf(null)} />}
      <Dialog
        open={editing !== null}
        title={editing?.id ? t('common.edit') : t('fleet.new')}
        onClose={() => setEditing(null)}
        closeLabel={t('common.close')}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <TextField
            label={t('fleet.plate')}
            required
            className="num"
            minLength={2}
            maxLength={15}
            autoComplete="off"
            hint={t('fleet.plateHint')}
            error={tried && !plateOk ? t('fleet.err.plate') : null}
            value={plate}
            onChange={(e) => setPlate(e.target.value.toUpperCase())}
          />
          <TextField
            label={t('fleet.description')}
            value={description}
            maxLength={200}
            onChange={(e) => setDescription(e.target.value)}
          />
          {trucks && (
            <TextField
              label={t('fleet.massKg')}
              inputMode="numeric"
              maxLength={6}
              className="num"
              autoComplete="off"
              hint={
                massKg !== null
                  ? `${t('fuel.class', { cls: vehicleFuelClass(massKg) ?? '' })}. ${t('fleet.massHint')}`
                  : t('fleet.massHint')
              }
              error={tried && !massOk ? t('fleet.err.massKg') : null}
              value={mass}
              onChange={(e) => setMass(e.target.value)}
            />
          )}
          {trucks && (
            <SelectField
              label={t('ftx.euro.label')}
              hint={t('ftx.euro.hint')}
              value={euro}
              onChange={(e) => setEuro(e.target.value as EuroClass | '')}
            >
              <option value="">{t('ftx.euro.unknown')}</option>
              {EURO_CLASSES.map((c) => (
                <option key={c} value={c}>
                  {t(`ftx.euro.${c}`)}
                </option>
              ))}
            </SelectField>
          )}
          {error && <Notice tone="error">{t(error)}</Notice>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={save.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
