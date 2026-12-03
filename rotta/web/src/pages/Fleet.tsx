import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { useActiveAssignments } from '@/api/assignments';
import { useDrivers, useFleet, useSaveFleet, type FleetKind } from '@/api/queries';
import { Assignments } from '@/fleet/Assignments';
import { todayIso } from '@/lib/format';
import { matches } from '@/lib/search';
import type { Vehicle } from '@/api/schemas';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Segmented, TextField } from '@/ui/Field';
import { SearchField } from '@/ui/SearchField';
import { Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { ImportRegistry } from '@/import/ImportRegistry';

/** Влекачи и ремаркета: регистрационен номер и описание. */
export function Fleet() {
  const { t } = useI18n();
  const me = useSession();
  const editable = can(me, 'DISPATCHER');
  const [kind, setKind] = useState<FleetKind>('vehicles');
  const [importing, setImporting] = useState(false);
  const items = useFleet(kind);
  const save = useSaveFleet(kind);
  const [editing, setEditing] = useState<Partial<Vehicle> | null>(null);
  const [plate, setPlate] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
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
    setError(null);
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await save.mutateAsync({
        ...(editing?.id ? { id: editing.id } : {}),
        plate: plate.trim(),
        description: description.trim() || null,
      });
      setEditing(null);
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'PLATE_EXISTS'
          ? t('fleet.err.PLATE_EXISTS')
          : t('error.validation'),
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
              <li key={v.id} className="flex items-center gap-4 px-5 py-3">
                <span className="num w-32 font-bold tracking-wide">{v.plate}</span>
                <span className="flex-1 text-ink-2">
                  {v.description ?? ''}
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
        <form onSubmit={submit} className="flex flex-col gap-4">
          <TextField
            label={t('fleet.plate')}
            required
            className="num"
            maxLength={15}
            value={plate}
            onChange={(e) => setPlate(e.target.value.toUpperCase())}
          />
          <TextField
            label={t('fleet.description')}
            value={description}
            maxLength={200}
            onChange={(e) => setDescription(e.target.value)}
          />
          {error && <Notice tone="error">{error}</Notice>}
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
