import { useState } from 'react';
import {
  useActivationCode,
  useDeactivateDriver,
  useDrivers,
  useResetDriverPassword,
} from '@/api/queries';
import type { Driver, TempAccount } from '@/api/schemas';
import { can, useSession } from '@/app/session';
import { AccountDialog, DriverDialog, accountError, localeName } from '@/drivers/dialogs';
import { QrDialog, TempPasswordDialog } from '@/drivers/handover';
import { useI18n } from '@/i18n/I18n';
import { useActiveAssignments } from '@/api/assignments';
import { Assignments } from '@/fleet/Assignments';
import { Deliveries } from '@/drivers/Deliveries';
import { todayIso } from '@/lib/format';
import { matches } from '@/lib/search';
import type { MessageKey } from '@/i18n/it';
import { ImportRegistry } from '@/import/ImportRegistry';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { QueryState } from '@/ui/QueryState';
import { SearchField } from '@/ui/SearchField';
import { Chip, Empty, Notice, PageHeader, Panel } from '@/ui/Page';

const fullName = (d: Driver) => `${d.firstName} ${d.lastName}`;

function AccountState({ d }: { d: Driver }) {
  const { t } = useI18n();
  if (!d.active) return <Chip tone="danger">{t('drivers.inactive')}</Chip>;
  if (!d.account) return <Chip tone="muted">{t('drivers.account.qrOnly')}</Chip>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-[13px] text-ink-2">
        {t('drivers.account.email', { email: d.account.email })}
      </span>
      {d.account.mustChangePassword && <Chip tone="live">{t('drivers.account.mustChange')}</Chip>}
      {d.account.locked && <Chip tone="danger">{t('drivers.account.locked')}</Chip>}
    </span>
  );
}

/** Шофьорите: профил от офиса, вход с имейл и временна парола, QR за бързо свързване (SPEC инв. 39–40). */
export function Drivers() {
  const { t } = useI18n();
  const active = useActiveAssignments(todayIso());
  const me = useSession();
  const manage = can(me, 'MANAGER');
  const dispatch = can(me, 'DISPATCHER');
  const drivers = useDrivers();
  const reset = useResetDriverPassword();
  const deactivate = useDeactivateDriver();
  const activation = useActivationCode();
  const [editing, setEditing] = useState<{ driver?: Driver } | null>(null);
  const [importing, setImporting] = useState(false);
  const [temp, setTemp] = useState<TempAccount | null>(null);
  const [accountFor, setAccountFor] = useState<{ id: string; name: string } | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'reset' | 'deactivate'; d: Driver } | null>(null);
  const [qr, setQr] = useState<{ code: string; name: string } | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [query, setQuery] = useState('');
  const [vehicle, setVehicle] = useState<{ id: string; plate: string } | null>(null);
  const [deliveriesOf, setDeliveriesOf] = useState<{ id: string; name: string } | null>(null);
  const vehiclesOf = (id: string) =>
    (active.data ?? [])
      .filter((a) => a.driverId === id)
      .map((a) => ({ id: a.vehicleId, plate: a.plate }));
  const rows = (drivers.data ?? []).filter((d) =>
    matches(query, fullName(d), d.phone, d.account?.email, ...vehiclesOf(d.id).map((v) => v.plate)),
  );

  const runConfirm = () => {
    if (!confirm) return;
    const { kind, d } = confirm;
    setError(null);
    if (kind === 'reset') {
      reset.mutate(d.id, {
        onSuccess: (r) => {
          setTemp(r.account);
          reset.reset();
        },
        onError: (e) => setError(accountError(e)),
        onSettled: () => setConfirm(null),
      });
    } else {
      deactivate.mutate(d.id, {
        onError: (e) => setError(accountError(e)),
        onSettled: () => setConfirm(null),
      });
    }
  };

  return (
    <>
      <PageHeader title={t('drivers.title')}>
        <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        {manage && (
          <Button icon="Upload" onClick={() => setImporting(true)}>
            {t('reg.action')}
          </Button>
        )}
        {manage && (
          <Button variant="primary" icon="Add" onClick={() => setEditing({})}>
            {t('drivers.new')}
          </Button>
        )}
      </PageHeader>
      {importing && <ImportRegistry kind="drivers" onClose={() => setImporting(false)} />}
      {error && (
        <div className="mb-4">
          <Notice tone="error">{t(error)}</Notice>
        </div>
      )}
      <QueryState query={drivers} className="mb-4" />
      {active.isError && (
        <div className="mb-4">
          <Notice tone="error">{t('assign.loadFailed')}</Notice>
        </div>
      )}
      {drivers.data && drivers.data.length === 0 && (
        <Panel>
          <Empty icon="IdCard" text={t('drivers.empty')} />
        </Panel>
      )}
      {drivers.data && drivers.data.length > 0 && rows.length === 0 && (
        <Panel>
          <Empty icon="Search" text={t('common.noMatches', { q: query.trim() })} />
        </Panel>
      )}
      {rows.length > 0 && (
        <Panel>
          <ul className="divide-y divide-line">
            {rows.map((d) => (
              <li
                key={d.id}
                className={`flex flex-wrap items-center gap-4 px-5 py-4 ${d.active ? '' : 'opacity-60'}`}
              >
                <div className="min-w-[220px] flex-1">
                  <div className="font-bold">{fullName(d)}</div>
                  <div className="num flex gap-3 text-[13px] text-ink-3">
                    <span>{d.phone ?? '—'}</span>
                    <span lang={d.locale}>{localeName(d.locale)}</span>
                  </div>
                  {(() => {
                    // Камионът е бутон: отваря разпределенията му (приключване, история).
                    const vehicles = vehiclesOf(d.id);
                    return vehicles.length ? (
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-[13px] text-ink-2">
                        <span>{t('assign.vehiclesLabel')}</span>
                        {vehicles.map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            aria-label={t('assign.title', { plate: v.plate })}
                            onClick={() => setVehicle(v)}
                            className="num rounded-full bg-road px-2 py-0.5 font-semibold text-ink hover:underline"
                          >
                            {v.plate}
                          </button>
                        ))}
                      </div>
                    ) : null;
                  })()}
                </div>
                <div className="min-w-[240px] flex-1">
                  <AccountState d={d} />
                </div>
                {manage && (
                  // И за неактивен шофьор: последният му месец още се проверява (SPEC инв. 78).
                  <Button
                    small
                    icon="DoneAll"
                    onClick={() => setDeliveriesOf({ id: d.id, name: fullName(d) })}
                  >
                    {t('deliveries.action')}
                  </Button>
                )}
                {d.active && (
                  <div className="flex flex-wrap gap-2">
                    {dispatch && (
                      <Button
                        small
                        icon="QrCode2"
                        onClick={() =>
                          activation.mutate(d.id, {
                            onSuccess: (r) => setQr({ code: r.code, name: fullName(d) }),
                            onError: (e) => setError(accountError(e)),
                          })
                        }
                      >
                        {t('drivers.qr')}
                      </Button>
                    )}
                    {manage && (
                      <Button small icon="Edit" onClick={() => setEditing({ driver: d })}>
                        {t('common.edit')}
                      </Button>
                    )}
                    {manage && !d.account && (
                      <Button
                        small
                        icon="Key"
                        onClick={() => setAccountFor({ id: d.id, name: fullName(d) })}
                      >
                        {t('drivers.createAccount')}
                      </Button>
                    )}
                    {manage && d.account && (
                      <Button
                        small
                        icon="LockReset"
                        onClick={() => setConfirm({ kind: 'reset', d })}
                      >
                        {t('drivers.resetPassword')}
                      </Button>
                    )}
                    {manage && (
                      <Button
                        small
                        variant="danger"
                        icon="PersonOff"
                        onClick={() => setConfirm({ kind: 'deactivate', d })}
                      >
                        {t('drivers.deactivate')}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {vehicle && <Assignments vehicle={vehicle} onClose={() => setVehicle(null)} />}
      {deliveriesOf && <Deliveries driver={deliveriesOf} onClose={() => setDeliveriesOf(null)} />}
      {editing && (
        <DriverDialog
          key={editing.driver?.id ?? 'new'}
          driver={editing.driver}
          onClose={() => setEditing(null)}
          onAccount={setTemp}
        />
      )}
      <AccountDialog driver={accountFor} onClose={() => setAccountFor(null)} onAccount={setTemp} />
      <TempPasswordDialog account={temp} onClose={() => setTemp(null)} />
      <QrDialog code={qr?.code ?? null} name={qr?.name ?? ''} onClose={() => setQr(null)} />
      <Confirm
        open={confirm !== null}
        title={confirm?.kind === 'reset' ? t('drivers.resetPassword') : t('drivers.deactivate')}
        text={
          confirm
            ? t(confirm.kind === 'reset' ? 'drivers.resetConfirm' : 'drivers.deactivateConfirm', {
                name: fullName(confirm.d),
              })
            : ''
        }
        action={confirm?.kind === 'reset' ? t('drivers.resetPassword') : t('drivers.deactivate')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={reset.isPending || deactivate.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={runConfirm}
      />
    </>
  );
}
