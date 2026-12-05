import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { NavLink } from 'react-router';
import { useIdParam } from '@/app/params';
import { useChat, useChats, useSendChat } from '@/api/chat';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { timeOf } from '@/lib/format';
import { errorKey } from '@/api/errors';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/** Чатът с шофьорите (SPEC инв. 51–52): текстът се показва като текст, никога като HTML. */
export function Messages() {
  const { t, tag } = useI18n();
  const me = useSession();
  const { id: driverId, invalid } = useIdParam('driverId');
  const chats = useChats();
  const thread = useChat(driverId);
  const send = useSendChat();
  // A draft per driver: what was typed to one driver never goes to the next one opened.
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const text = driverId ? (drafts[driverId] ?? '') : '';
  const setText = (value: string) => {
    if (driverId) setDrafts((d) => ({ ...d, [driverId]: value }));
  };
  const endRef = useRef<HTMLDivElement>(null);
  const writable = can(me, 'DISPATCHER');
  const current = chats.data?.find((c) => c.driverId === driverId) ?? null;
  const { reset } = send;

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [thread.data?.length]);
  // The error of a send to another driver does not belong here.
  useEffect(() => reset(), [driverId, reset]);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!driverId || !body) return;
    const to = driverId;
    send.mutate(
      { driverId: to, body },
      { onSuccess: () => setDrafts(({ [to]: _sent, ...rest }) => rest) },
    );
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <>
      <PageHeader title={t('chat.title')} />
      <div className="grid min-h-[60dvh] grid-cols-1 gap-4 lg:grid-cols-[300px_1fr]">
        <Panel className="overflow-hidden">
          <QueryState query={chats} className="p-4" />
          {chats.data && chats.data.length === 0 && <Empty icon="Forum" text={t('chat.none')} />}
          <ul>
            {(chats.data ?? []).map((c) => (
              <li key={c.driverId}>
                <NavLink
                  to={`/messaggi/${c.driverId}`}
                  className={({ isActive }) =>
                    `flex items-center gap-3 border-b border-line px-4 py-3 last:border-0 ${isActive ? 'bg-road' : 'hover:bg-panel-2'}`
                  }
                >
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate ${c.unread ? 'font-bold' : 'font-semibold'} ${c.active ? '' : 'text-ink-3'}`}
                    >
                      {c.name}
                    </span>
                    <span className="num block text-[12px] text-ink-3">
                      {c.lastAt ? timeOf(c.lastAt, tag) : ''}
                    </span>
                  </span>
                  {c.unread > 0 && (
                    <span className="num grid h-6 min-w-6 place-items-center rounded-full bg-amber px-1.5 text-[12px] font-bold text-panel">
                      <span aria-hidden="true">{c.unread}</span>
                      <span className="sr-only">{t('chat.unread', { n: c.unread })}</span>
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel className="flex min-h-[60dvh] flex-col">
          {invalid ? (
            <div className="p-4">
              <Notice tone="error">{t('error.notFound')}</Notice>
            </div>
          ) : !driverId ? (
            <Empty icon="Forum" text={t('chat.pick')} />
          ) : (
            <>
              <div className="border-b border-line px-5 py-3">
                <h2 className="font-bold">{current?.name ?? ''}</h2>
                <p className="text-[12px] text-ink-3">{t('chat.retention')}</p>
              </div>
              <div
                className="flex flex-1 flex-col gap-2 overflow-y-auto px-5 py-4"
                aria-live="polite"
              >
                <QueryState query={thread} />
                {thread.data && thread.data.length === 0 && (
                  <p className="m-auto text-ink-3">{t('chat.empty')}</p>
                )}
                {(thread.data ?? []).map((m) => (
                  <div
                    key={m.id}
                    className={`flex max-w-[78%] flex-col ${m.fromDriver ? 'self-start' : 'self-end items-end'}`}
                  >
                    <p
                      className={`rounded-2xl px-4 py-2 whitespace-pre-wrap break-words ${
                        m.fromDriver
                          ? 'rounded-bl-md bg-road text-ink'
                          : 'rounded-br-md bg-sky text-on-sky'
                      }`}
                    >
                      {m.body}
                    </p>
                    <span className="num mt-0.5 flex items-center gap-1 text-[11px] text-ink-3">
                      {timeOf(m.createdAt, tag)}
                      {!m.fromDriver && (
                        <>
                          <Icon name={m.readByDriverAt ? 'DoneAll' : 'Check'} size={14} />
                          {m.readByDriverAt ? t('chat.read') : t('chat.delivered')}
                        </>
                      )}
                    </span>
                  </div>
                ))}
                <div ref={endRef} />
              </div>
              {current && !current.active ? (
                <div className="px-5 pb-4">
                  <Notice>{t('chat.inactive')}</Notice>
                </div>
              ) : writable ? (
                <form
                  onSubmit={submit}
                  className="flex items-end gap-2 border-t border-line px-4 py-3"
                >
                  <label className="sr-only" htmlFor="chat-input">
                    {t('chat.placeholder', { name: current?.name ?? '' })}
                  </label>
                  <textarea
                    id="chat-input"
                    rows={2}
                    maxLength={2000}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={onKey}
                    placeholder={t('chat.placeholder', { name: current?.name ?? '' })}
                    aria-describedby="chat-keys"
                    className="min-h-12 flex-1 resize-none rounded-2xl border border-line-strong bg-panel px-3 py-2 focus:border-sky-ink focus:outline-none"
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    icon="Send"
                    disabled={send.isPending || !text.trim()}
                  >
                    {t('chat.send')}
                  </Button>
                  <span id="chat-keys" className="sr-only">
                    {t('chat.keys')}
                  </span>
                </form>
              ) : (
                <p className="px-5 pb-4 text-[13px] text-ink-3">{t('chat.readOnly')}</p>
              )}
              {send.isError && (
                <div className="px-5 pb-3">
                  <Notice tone="error">
                    {t('chat.sendFailed')}
                    {errorKey(send.error) !== 'error.generic' && ` ${t(errorKey(send.error))}`}
                  </Notice>
                </div>
              )}
            </>
          )}
        </Panel>
      </div>
    </>
  );
}
