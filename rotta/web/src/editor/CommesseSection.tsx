import { useEffect, useId, useRef, useState } from 'react';
import { useAddCommesse, useCommesse, useRemoveCommessa, type Commessa } from '@/api/commesse';
import type { TripCommessa, TripDetail } from '@/api/schemas';
import { commessaError } from '@/commesse/form';
import { PickCommesse } from '@/commesse/PickCommesse';
import { routeOf } from '@/commesse/view';
import { useI18n } from '@/i18n/I18n';
import { money } from '@/lib/format';
import { Button, IconButton } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Notice } from '@/ui/Page';
import { commessaCode } from './model';

/** Това, което редакторът ползва за предложението на възложителя и цената. */
export interface Priced {
  customerId: string;
  priceCents: number | null;
}

interface Item {
  id: string;
  code: string;
  customer: string;
  detail: string | null;
  priceCents: number | null;
}

/**
 * Commesse в курса (SPEC инв. 84). Нов курс — изборът е местен и отива с `POST /trips`. Съществуващ курс —
 * добавянето и махането стават веднага на сървъра и редакторът слива спирките с отговора.
 */
export function CommesseSection({
  tripId,
  locked,
  selectedIds,
  linked,
  onSelect,
  onTripChanged,
  onPicked,
}: {
  tripId?: string;
  locked: boolean;
  selectedIds: readonly string[];
  linked: readonly TripCommessa[];
  onSelect: (ids: string[]) => void;
  onTripChanged: (trip: TripDetail) => void;
  onPicked: (list: Priced[]) => void;
}) {
  const { t, tag } = useI18n();
  const headingId = useId();
  const free = useCommesse({ state: 'DA_PIANIFICARE' }, !tripId && selectedIds.length > 0);
  const add = useAddCommesse(tripId ?? '');
  const remove = useRemoveCommessa(tripId ?? '');
  const [picking, setPicking] = useState(false);
  const [removing, setRemoving] = useState<Item | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const resolved = useRef(false);

  const byId = new Map((free.data ?? []).map((c) => [c.id, c]));
  const chosen = selectedIds.flatMap((id) => byId.get(id) ?? []);

  // Нов курс от страницата Commesse: заетите междувременно отпадат, останалите дават предложението.
  useEffect(() => {
    if (tripId || !free.data || resolved.current) return;
    resolved.current = true;
    const known = new Map(free.data.map((c) => [c.id, c]));
    const ok = selectedIds.flatMap((id) => known.get(id) ?? []);
    if (ok.length !== selectedIds.length) {
      onSelect(ok.map((c) => c.id));
      setFailure(t('cm.err.taken'));
    }
    if (ok.length) onPicked(ok);
  }, [tripId, free.data, selectedIds, onSelect, onPicked, t]);

  const items: Item[] = tripId
    ? linked.map((c) => ({
        id: c.id,
        code: commessaCode(c),
        customer: c.customer.name,
        detail: c.reference,
        priceCents: c.priceCents,
      }))
    : chosen.map((c) => ({
        id: c.id,
        code: c.code,
        customer: c.customer.name,
        detail: [c.reference, routeOf(c.stops)].filter(Boolean).join(' · '),
        priceCents: c.priceCents,
      }));

  function addPicked(picked: Commessa[]) {
    setFailure(null);
    if (!tripId) {
      const next = [...chosen, ...picked];
      onSelect(next.map((c) => c.id));
      onPicked(next);
      setPicking(false);
      return;
    }
    add.mutate(
      picked.map((c) => c.id),
      {
        onSuccess: (trip) => {
          onTripChanged(trip);
          onPicked((trip.commesse ?? []).map((c) => ({ ...c, customerId: c.customer.id })));
          setPicking(false);
        },
        onError: (e) => (setPicking(false), setFailure(commessaError(e, t))),
      },
    );
  }

  function removeItem(item: Item) {
    setFailure(null);
    if (!tripId) {
      onSelect(selectedIds.filter((id) => id !== item.id));
      return;
    }
    remove.mutate(item.id, {
      onSuccess: (trip) => (setRemoving(null), onTripChanged(trip)),
      onError: (e) => (setRemoving(null), setFailure(commessaError(e, t))),
    });
  }

  return (
    <section aria-labelledby={headingId} className="mb-6">
      <h2 id={headingId} className="mb-1 text-xl font-bold">
        {t('cm.section')}
      </h2>
      <p className="mb-3 text-[14px] text-ink-3">
        {locked
          ? t('cm.section.locked')
          : tripId
            ? t('cm.section.leadEdit')
            : t('cm.section.leadNew')}
      </p>
      {failure && (
        <div className="mb-3">
          <Notice tone="error">{failure}</Notice>
        </div>
      )}
      {items.length === 0 ? (
        <p className="mb-3 text-ink-3">{t('cm.section.none')}</p>
      ) : (
        <ul className="mb-3 divide-y divide-line rounded-2xl border border-line bg-panel-2">
          {items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-[14px]">
              <span className="num w-20 font-semibold">{c.code}</span>
              <span className="min-w-0 flex-1">
                {c.customer}
                {c.detail && <span className="block text-[13px] text-ink-3">{c.detail}</span>}
              </span>
              <span className="num">{c.priceCents === null ? '—' : money(c.priceCents, tag)}</span>
              {!locked && (
                <IconButton
                  icon="Close"
                  label={t('cm.remove', { code: c.code })}
                  onClick={() => (tripId ? setRemoving(c) : removeItem(c))}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {!locked && (
        <Button icon="Add" onClick={() => setPicking(true)}>
          {t('cm.add')}
        </Button>
      )}
      {picking && (
        <PickCommesse
          exclude={new Set(tripId ? linked.map((c) => c.id) : selectedIds)}
          busy={add.isPending}
          onAdd={addPicked}
          onClose={() => setPicking(false)}
        />
      )}
      {removing && (
        <Confirm
          open
          title={t('cm.removeTitle', { code: removing.code })}
          text={t('cm.removeConfirm')}
          action={t('cm.removeAction')}
          cancel={t('common.cancel')}
          close={t('common.close')}
          busy={remove.isPending}
          onConfirm={() => removeItem(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
    </section>
  );
}
