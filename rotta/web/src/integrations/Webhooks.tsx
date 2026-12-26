import { useState, type FormEvent } from 'react';
import {
  useDeleteWebhook,
  useRotateWebhook,
  useTestWebhook,
  useUpdateWebhook,
  useWebhooks,
  type Webhook,
} from '@/api/integrations';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Dialog } from '@/ui/Dialog';
import { Chip, Empty, Notice, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { Deliveries } from './Deliveries';
import { WebhookForm } from './WebhookForm';
import {
  ReauthFields,
  SecretOnce,
  emptyReauth,
  hostOf,
  intErrorKey,
  shownUrl,
  reauthBody,
  type ReauthState,
} from './shared';

/**
 * Адресите за уебхуци (SPEC инв. 105). `canWrite` е включеният модул: без него остават списъкът, доставките и
 * изтриването — посоката на сигурността.
 */
export function Webhooks({ canWrite }: { canWrite: boolean }) {
  const { t } = useI18n();
  const list = useWebhooks();
  const update = useUpdateWebhook();
  const test = useTestWebhook();
  const remove = useDeleteWebhook();
  const [form, setForm] = useState<{ editing: Webhook | null } | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [rotating, setRotating] = useState<Webhook | null>(null);
  const [deleting, setDeleting] = useState<Webhook | null>(null);
  const [showing, setShowing] = useState<Webhook | null>(null);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setNote({ tone: 'error', text: t(intErrorKey(e)) });

  return (
    <Panel className="p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{t('int.hooks.title')}</h2>
        {canWrite && (
          <Button variant="primary" icon="Add" onClick={() => setForm({ editing: null })}>
            {t('int.hooks.new')}
          </Button>
        )}
      </div>
      <p className="mb-4 max-w-3xl text-[14px] text-ink-2">{t('int.hooks.lead')}</p>
      {note && (
        <div className="mb-3">
          <Notice tone={note.tone}>{note.text}</Notice>
        </div>
      )}
      <QueryState query={list} />
      {list.data?.length === 0 && <Empty icon="Link" text={t('int.hooks.empty')} />}
      {list.data && list.data.length > 0 && (
        <ul className="divide-y divide-line">
          {list.data.map((w) => (
            <li key={w.id} className="flex flex-col gap-2 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 flex-1 font-semibold break-all">{shownUrl(w.url)}</span>
                {w.active ? (
                  <Chip tone="ok">{t('int.hooks.active')}</Chip>
                ) : (
                  <Chip tone={w.disabledReason === 'FAILURES' ? 'danger' : 'muted'}>
                    {t(`int.hooks.off.${w.disabledReason ?? 'MANUAL'}`)}
                  </Chip>
                )}
              </div>
              {w.customer && (
                <p className="text-[13px] font-semibold text-ink-2">
                  {t('int.customer.only', { name: w.customer.name })}
                </p>
              )}
              <p className="text-[13px] text-ink-3">
                {w.events.map((ev) => t(`int.event.${ev}`)).join(', ')}
                {w.active &&
                  w.failureCount > 0 &&
                  ` · ${t('int.hooks.failures', { n: w.failureCount })}`}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button small variant="ghost" icon="History" onClick={() => setShowing(w)}>
                  {t('int.hooks.deliveries')}
                </Button>
                {canWrite && (
                  <>
                    <Button
                      small
                      variant="ghost"
                      icon="Send"
                      disabled={!w.active || test.isPending}
                      onClick={() => {
                        setNote(null);
                        test.mutate(w.id, {
                          onSuccess: () => setNote({ tone: 'ok', text: t('int.hooks.tested') }),
                          onError: fail,
                        });
                      }}
                    >
                      {t('int.hooks.test')}
                    </Button>
                    <Button
                      small
                      variant="ghost"
                      icon="Edit"
                      onClick={() => setForm({ editing: w })}
                    >
                      {t('common.edit')}
                    </Button>
                    <Button
                      small
                      variant="ghost"
                      icon={w.active ? 'Pause' : 'PlayArrow'}
                      disabled={update.isPending}
                      onClick={() => {
                        setNote(null);
                        update.mutate({ id: w.id, active: !w.active }, { onError: fail });
                      }}
                    >
                      {w.active ? t('int.hooks.pause') : t('int.hooks.resume')}
                    </Button>
                    <Button small variant="ghost" icon="LockReset" onClick={() => setRotating(w)}>
                      {t('int.hooks.rotate')}
                    </Button>
                  </>
                )}
                <Button
                  small
                  variant="danger"
                  icon="Delete"
                  onClick={() => {
                    setError(null);
                    setDeleting(w);
                  }}
                >
                  {t('int.hooks.delete')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <WebhookForm
        open={form !== null}
        editing={form?.editing ?? null}
        onClose={() => setForm(null)}
        onCreated={(s) => {
          setForm(null);
          setSecret(s);
        }}
      />
      <Rotate hook={rotating} onClose={() => setRotating(null)} onRotated={setSecret} />
      <SecretOnce
        secret={secret}
        title={t('int.hooks.secretTitle')}
        lead={t('int.hooks.secretLead')}
        onClose={() => setSecret(null)}
      />
      <Deliveries hook={showing} onClose={() => setShowing(null)} />
      <Confirm
        open={deleting !== null}
        title={t('int.hooks.deleteTitle')}
        text={deleting ? t('int.hooks.deleteText', { host: hostOf(deleting.url) }) : ''}
        action={t('int.hooks.delete')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        error={error}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return;
          remove.mutate(deleting.id, {
            onSuccess: () => setDeleting(null),
            onError: (e) => setError(t(intErrorKey(e))),
          });
        }}
      />
    </Panel>
  );
}

/** Нова тайна за подписа: с повторен вход; старата спира веднага. */
function Rotate({
  hook,
  onClose,
  onRotated,
}: {
  hook: Webhook | null;
  onClose: () => void;
  onRotated: (secret: string) => void;
}) {
  const { t } = useI18n();
  const rotate = useRotateWebhook();
  const [auth, setAuth] = useState<ReauthState>(emptyReauth);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setAuth(emptyReauth);
    setError(null);
    onClose();
  };
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!hook) return;
    setError(null);
    rotate.mutate(
      { id: hook.id, ...reauthBody(auth) },
      {
        onSuccess: (r) => {
          close();
          onRotated(r.secret);
          rotate.reset();
        },
        onError: (err) => setError(t(intErrorKey(err))),
      },
    );
  }
  return (
    <Dialog
      open={hook !== null}
      title={t('int.hooks.rotateTitle')}
      onClose={close}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-ink-2">{t('int.hooks.rotateLead')}</p>
        <ReauthFields value={auth} onChange={setAuth} />
        {error && <Notice tone="error">{error}</Notice>}
        <div>
          <Button
            type="submit"
            variant="primary"
            icon="LockReset"
            disabled={rotate.isPending || !auth.password}
          >
            {t('int.hooks.rotate')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
