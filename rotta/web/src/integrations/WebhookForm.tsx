import { useEffect, useState, type FormEvent } from 'react';
import {
  WEBHOOK_EVENTS,
  useCreateWebhook,
  useUpdateWebhook,
  type Webhook,
  type WebhookEvent,
} from '@/api/integrations';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import {
  CustomerScopeField,
  ReauthFields,
  emptyReauth,
  intErrorKey,
  reauthBody,
  type ReauthState,
} from './shared';

/**
 * Нов адрес или промяна (SPEC инв. 105). Новият адрес и смяната на адреса искат повторен вход — пренасочват
 * данните; само събитията се сменят без него. Тайната на новия адрес идва в `onCreated` и се показва веднъж.
 */
export function WebhookForm({
  open,
  editing,
  onClose,
  onCreated,
}: {
  open: boolean;
  editing: Webhook | null;
  onClose: () => void;
  onCreated: (secret: string) => void;
}) {
  const { t } = useI18n();
  const create = useCreateWebhook();
  const update = useUpdateWebhook();
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEvent[]>([...WEBHOOK_EVENTS]);
  const [customerId, setCustomerId] = useState('');
  const [auth, setAuth] = useState<ReauthState>(emptyReauth);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setUrl(editing?.url ?? '');
    setEvents(editing ? [...editing.events] : [...WEBHOOK_EVENTS]);
    setCustomerId('');
    setAuth(emptyReauth);
    setError(null);
  }, [open, editing]);

  const moved = editing === null || url.trim() !== editing.url;
  const busy = create.isPending || update.isPending;
  const toggle = (ev: WebhookEvent) =>
    setEvents((cur) => (cur.includes(ev) ? cur.filter((x) => x !== ev) : [...cur, ev]));
  const ordered = WEBHOOK_EVENTS.filter((ev) => events.includes(ev));
  const fail = (err: unknown) => setError(t(intErrorKey(err)));

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!editing) {
      create.mutate(
        {
          url: url.trim(),
          events: ordered,
          ...(customerId ? { customerId } : {}),
          ...reauthBody(auth),
        },
        {
          onSuccess: (r) => {
            onCreated(r.secret);
            create.reset();
          },
          onError: fail,
        },
      );
      return;
    }
    update.mutate(
      {
        id: editing.id,
        events: ordered,
        ...(moved ? { url: url.trim(), ...reauthBody(auth) } : {}),
      },
      {
        onSuccess: () => {
          onClose();
          update.reset();
        },
        onError: fail,
      },
    );
  }

  return (
    <Dialog
      open={open}
      title={editing ? t('int.hooks.editTitle') : t('int.hooks.new')}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label={t('int.hooks.url')}
          hint={t('int.hooks.urlHint')}
          type="url"
          inputMode="url"
          required
          maxLength={500}
          placeholder="https://"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] font-semibold text-ink-2">
            {t('int.hooks.events')}
          </legend>
          {WEBHOOK_EVENTS.map((ev) => (
            <label key={ev} className="flex items-center gap-2 text-[14px]">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={events.includes(ev)}
                onChange={() => toggle(ev)}
              />
              <span>{t(`int.event.${ev}`)}</span>
              <code className="num text-[12px] text-ink-3">{ev}</code>
            </label>
          ))}
        </fieldset>
        {editing ? (
          editing.customer && (
            <p className="text-[13px] font-semibold text-ink-2">
              {t('int.customer.only', { name: editing.customer.name })}
            </p>
          )
        ) : (
          <CustomerScopeField value={customerId} onChange={setCustomerId} />
        )}
        {moved && (
          <>
            {editing && <p className="text-[13px] text-ink-3">{t('int.hooks.urlReauth')}</p>}
            <ReauthFields value={auth} onChange={setAuth} />
          </>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <div>
          <Button
            type="submit"
            variant="primary"
            icon={editing ? 'Check' : 'Add'}
            disabled={busy || !url.trim() || events.length === 0 || (moved && !auth.password)}
          >
            {editing ? t('common.save') : t('int.hooks.create')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
