import { Fragment, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useIdParam } from '@/app/params';
import { useCancelCommessa, useCommessa, useDeleteCommessa, useSaveCommessa } from '@/api/commesse';
import { useCustomers } from '@/api/queries';
import { can, useSession } from '@/app/session';
import { emptyStop, type DraftErrors, type StopDraft } from '@/editor/model';
import { StopCard } from '@/editor/StopCard';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { SelectField, TextArea, TextField } from '@/ui/Field';
import { Chip, Notice, PageHeader, Panel } from '@/ui/Page';
import {
  checkCommessa,
  commessaError,
  draftsOf,
  EMPTY_HEAD,
  headOf,
  quoteInputOf,
  toCommessaInput,
  type CommessaHead,
  type HeadErrors,
} from './form';
import { StopSummary } from './StopSummary';
import { clearAiDraft, headWarning, peekAiDraft, type AiHeadField } from './ai-draft';
import { AiDraftBanner, AiStopWarnings } from './AiDraftNotes';
import { QuotePanel } from '@/tariffs/QuotePanel';
import { centsToInput } from '@/lib/format';
import { STATE_TONE } from './view';

/**
 * Нова commessa или промяна (SPEC инв. 84). Само свободната се пипа тук; в курс — спирките се сменят в курса,
 * отказаната остава само за справка. Новата може да тръгне от чернова от документ (инв. 108): попълнена, с
 * лентата на AI и предупрежденията до полетата; записът минава през същата проверка.
 */
export function CommessaEditor() {
  const { t } = useI18n();
  const nav = useNavigate();
  const { id: param, invalid } = useIdParam('id');
  const id = param ?? undefined;
  const me = useSession();
  const existing = useCommessa(id ?? '', Boolean(id));
  const customers = useCustomers();
  const save = useSaveCommessa();
  const cancel = useCancelCommessa();
  const remove = useDeleteCommessa();

  // The draft is read once and dropped from memory: a reload or a later „Nuova“ starts empty.
  const [ai] = useState(() => (id ? null : peekAiDraft()));
  useEffect(() => {
    if (ai) clearAiDraft();
  }, [ai]);
  const [head, setHead] = useState<CommessaHead>(() => ai?.head ?? EMPTY_HEAD);
  const [stops, setStops] = useState<StopDraft[]>(() =>
    id ? [] : (ai?.stops ?? [emptyStop('PICKUP'), emptyStop('DELIVERY')]),
  );
  const aiHint = (f: AiHeadField) => {
    const k = headWarning(ai, f);
    return k ? t(k) : undefined;
  };
  const [headErrors, setHeadErrors] = useState<HeadErrors>({});
  const [stopErrors, setStopErrors] = useState<Record<string, DraftErrors>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [asking, setAsking] = useState<'cancel' | 'delete' | null>(null);
  const [loaded, setLoaded] = useState(!id);

  useEffect(() => {
    const c = existing.data;
    if (!id || !c || loaded) return;
    setHead(headOf(c));
    setStops(draftsOf(c));
    setLoaded(true);
  }, [id, existing.data, loaded]);

  const c = existing.data;
  const editable = can(me, 'DISPATCHER') && (!c || c.state === 'DA_PIANIFICARE');
  const set = <K extends keyof CommessaHead>(k: K, v: CommessaHead[K]) =>
    setHead((h) => ({ ...h, [k]: v }));
  const move = (i: number, dir: -1 | 1) =>
    setStops((all) => {
      const next = [...all];
      const j = i + dir;
      if (j < 0 || j >= next.length) return all;
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    const check = checkCommessa(head, stops);
    setHeadErrors(check.head);
    setStopErrors(check.stops);
    const fields = Object.keys(check.head).filter((k) => k !== 'delivery');
    if (fields.length || Object.keys(check.stops).length) {
      setFailure(t('error.validation'));
      return;
    }
    if (check.head.delivery) {
      setFailure(t('cm.err.delivery'));
      return;
    }
    try {
      const body = toCommessaInput(head, stops);
      await save.mutateAsync(
        id ? { id, body } : { body: ai ? { ...body, aiDraft: true as const } : body },
      );
      void nav('/commesse');
    } catch (err) {
      setFailure(commessaError(err, t));
    }
  }

  function act(kind: 'cancel' | 'delete') {
    if (!id) return;
    setFailure(null);
    const done = () => (kind === 'delete' ? void nav('/commesse') : setAsking(null));
    const fail = (err: unknown) => (setAsking(null), setFailure(commessaError(err, t)));
    if (kind === 'cancel') cancel.mutate(id, { onSuccess: done, onError: fail });
    else remove.mutate(id, { onSuccess: done, onError: fail });
  }

  if (invalid) return <Notice tone="error">{t('error.notFound')}</Notice>;
  if (id && existing.isError) return <Notice tone="error">{t('error.generic')}</Notice>;
  if (id && !loaded) return <p className="text-ink-3">{t('common.loading')}</p>;

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader title={c ? t('cm.editTitle', { code: c.code }) : t('cm.newTitle')}>
        {c && <Chip tone={STATE_TONE[c.state]}>{t(`cm.state.${c.state}`)}</Chip>}
        {c?.aiDraft && (
          <span title={t('aid.markHint')}>
            <Chip tone="sky">{t('aid.mark')}</Chip>
          </span>
        )}
        <Button variant="ghost" onClick={() => nav('/commesse')}>
          {editable ? t('common.cancel') : t('common.close')}
        </Button>
        {editable && c && (
          <>
            <Button variant="danger" icon="Delete" onClick={() => setAsking('delete')}>
              {t('cm.delete')}
            </Button>
            <Button icon="Close" onClick={() => setAsking('cancel')}>
              {t('cm.cancel')}
            </Button>
          </>
        )}
        {editable && (
          <Button type="submit" variant="primary" icon="Check" disabled={save.isPending}>
            {t('cm.save')}
          </Button>
        )}
      </PageHeader>
      {failure && (
        <div className="mb-4">
          <Notice tone="error">{failure}</Notice>
        </div>
      )}
      {ai && <AiDraftBanner draft={ai} />}
      {c && c.state === 'ANNULLATA' && (
        <div className="mb-4">
          <Notice tone="info">{t('cm.readOnly.cancelled')}</Notice>
        </div>
      )}
      {c?.trip && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Notice tone="info">{t('cm.readOnly.trip')}</Notice>
          <Link to={`/viaggi/${c.trip.id}`} className="font-semibold text-sky-ink hover:underline">
            {t('cm.openTrip')}
          </Link>
        </div>
      )}
      <fieldset disabled={!editable} className="contents">
        <Panel className="mb-6 p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
            <SelectField
              label={t('cm.customer')}
              className="md:col-span-3"
              required
              value={head.customerId}
              hint={aiHint('customer')}
              error={headErrors.customer ? t('cm.err.customer') : null}
              onChange={(e) => set('customerId', e.target.value)}
            >
              <option value="">{t('common.none')}</option>
              {(customers.data ?? []).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </SelectField>
            <TextField
              label={t('cm.reference')}
              className="md:col-span-3"
              hint={t('cm.referenceHint')}
              maxLength={64}
              value={head.reference}
              onChange={(e) => set('reference', e.target.value)}
            />
            <TextField
              label={t('cm.loadDate')}
              type="date"
              className="md:col-span-2"
              required
              value={head.loadDate}
              hint={aiHint('loadDate')}
              error={headErrors.loadDate ? t('cm.err.loadDate') : null}
              onChange={(e) => set('loadDate', e.target.value)}
            />
            <TextField
              label={t('cm.deliveryDate')}
              type="date"
              className="md:col-span-2"
              min={head.loadDate || undefined}
              value={head.deliveryDate}
              hint={aiHint('deliveryDate')}
              error={headErrors.dates ? t('cm.err.dates') : null}
              onChange={(e) => set('deliveryDate', e.target.value)}
            />
            <TextField
              label={t('cm.price')}
              inputMode="decimal"
              className="num md:col-span-2"
              value={head.price}
              hint={aiHint('price')}
              error={headErrors.price ? t('error.validation') : null}
              onChange={(e) => set('price', e.target.value)}
            />
            <TextArea
              label={t('cm.notes')}
              className="md:col-span-6"
              maxLength={1000}
              value={head.notes}
              onChange={(e) => set('notes', e.target.value)}
            />
          </div>
        </Panel>
      </fieldset>
      {editable && (
        <QuotePanel
          input={quoteInputOf(head, stops)}
          onUse={(cents) => set('price', centsToInput(cents))}
        />
      )}
      <h2 className="mb-1 text-xl font-bold">{t('cm.stops')}</h2>
      {editable ? (
        <>
          <p className="mb-3 text-[14px] text-ink-3">{t('cm.stopsHint')}</p>
          <div className="flex flex-col gap-3">
            {stops.map((s, i) => (
              <Fragment key={s.key}>
                {ai?.byStop[s.key] && <AiStopWarnings n={i + 1} list={ai.byStop[s.key] ?? []} />}
                <StopCard
                  index={i}
                  count={stops.length}
                  draft={s}
                  errors={stopErrors[s.key] ?? {}}
                  customers={customers.data ?? []}
                  onChange={(d) => setStops((all) => all.map((x) => (x.key === s.key ? d : x)))}
                  onMove={(dir) => move(i, dir)}
                  onRemove={() => setStops((all) => all.filter((x) => x.key !== s.key))}
                />
              </Fragment>
            ))}
          </div>
          <Button
            className="mt-4"
            icon="Add"
            onClick={() => setStops((all) => [...all, emptyStop()])}
          >
            {t('editor.addStop')}
          </Button>
        </>
      ) : (
        c && <StopSummary stops={c.stops} />
      )}
      <Confirm
        open={asking !== null}
        title={asking === 'delete' ? t('cm.delete') : t('cm.cancel')}
        text={asking === 'delete' ? t('cm.deleteConfirm') : t('cm.cancelConfirm')}
        action={asking === 'delete' ? t('cm.delete') : t('cm.cancel')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={cancel.isPending || remove.isPending}
        onConfirm={() => asking && act(asking)}
        onClose={() => setAsking(null)}
      />
    </form>
  );
}
