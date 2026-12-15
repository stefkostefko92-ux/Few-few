import { useState, type FormEvent } from 'react';
import {
  API_SCOPES,
  useApiKeys,
  useCreateApiKey,
  useRevokeApiKey,
  type ApiKey,
  type ApiScope,
} from '@/api/integrations';
import { useI18n } from '@/i18n/I18n';
import { COMPANY_TZ, localInstant } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Chip, Empty, Notice, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import {
  CustomerScopeField,
  ReauthFields,
  SecretOnce,
  emptyReauth,
  intErrorKey,
  reauthBody,
  type ReauthState,
} from './shared';

/**
 * Ключовете на публичното API (SPEC инв. 104): списъкът без тайната, създаване с повторен вход и токен,
 * показан веднъж, отнемане без повторен вход. `canCreate` е включеният модул — отнемането работи и без него.
 */
export function ApiKeys({ canCreate }: { canCreate: boolean }) {
  const { t, tag } = useI18n();
  const list = useApiKeys();
  const revoke = useRevokeApiKey();
  const [creating, setCreating] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const when = (iso: string) =>
    new Date(iso).toLocaleDateString(tag, { dateStyle: 'medium', timeZone: COMPANY_TZ });
  const now = Date.now();
  // Работещите отгоре, после изтеклите, отнетите най-долу; вътре — по реда от сървъра (най-новите първи).
  const rank = (k: ApiKey) =>
    k.revokedAt ? 2 : k.expiresAt !== null && Date.parse(k.expiresAt) <= now ? 1 : 0;
  const keys = list.data ? [...list.data].sort((a, b) => rank(a) - rank(b)) : undefined;

  return (
    <Panel className="p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{t('int.keys.title')}</h2>
        {canCreate && (
          <Button variant="primary" icon="Key" onClick={() => setCreating(true)}>
            {t('int.keys.new')}
          </Button>
        )}
      </div>
      <p className="mb-4 max-w-3xl text-[14px] text-ink-2">{t('int.keys.lead')}</p>
      <QueryState query={list} />
      {keys?.length === 0 && <Empty icon="Key" text={t('int.keys.empty')} />}
      {keys && keys.length > 0 && (
        <ul className="divide-y divide-line">
          {keys.map((k) => {
            const expired = k.expiresAt !== null && Date.parse(k.expiresAt) <= now;
            const live = !k.revokedAt && !expired;
            return (
              <li key={k.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-[220px] flex-1">
                  <p className="font-semibold">
                    {k.name} <code className="num text-[13px] text-ink-3">{k.prefix}…</code>
                  </p>
                  <p className="text-[13px] text-ink-3">
                    {k.scopes.map((s) => t(`int.scope.${s}`)).join(', ')}
                  </p>
                  {k.customer && (
                    <p className="text-[13px] font-semibold text-ink-2">
                      {t('int.customer.only', { name: k.customer.name })}
                    </p>
                  )}
                  <p className="text-[13px] text-ink-3">
                    {k.lastUsedAt
                      ? t('int.keys.lastUsed', { d: when(k.lastUsedAt) })
                      : t('int.keys.neverUsed')}
                    {k.expiresAt &&
                      !expired &&
                      `, ${t('int.keys.expiresOn', { d: when(k.expiresAt) })}`}
                  </p>
                </div>
                {k.revokedAt ? (
                  <Chip tone="muted">{t('int.keys.revoked')}</Chip>
                ) : expired ? (
                  <Chip tone="danger">{t('int.keys.expired')}</Chip>
                ) : (
                  <Chip tone="ok">{t('int.keys.active')}</Chip>
                )}
                {!k.revokedAt && (
                  <Button
                    small
                    variant={live ? 'danger' : 'ghost'}
                    icon="Block"
                    onClick={() => {
                      setError(null);
                      setRevoking(k);
                    }}
                  >
                    {t('int.keys.revoke')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <CreateKey
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(tok) => {
          setCreating(false);
          setToken(tok);
        }}
      />
      <SecretOnce
        secret={token}
        title={t('int.keys.tokenTitle')}
        lead={t('int.keys.tokenLead')}
        onClose={() => setToken(null)}
      />
      <Confirm
        open={revoking !== null}
        title={t('int.keys.revokeTitle')}
        text={revoking ? t('int.keys.revokeText', { name: revoking.name }) : ''}
        action={t('int.keys.revoke')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={revoke.isPending}
        error={error}
        onClose={() => setRevoking(null)}
        onConfirm={() => {
          if (!revoking) return;
          revoke.mutate(revoking.id, {
            onSuccess: () => setRevoking(null),
            onError: (e) => setError(t(intErrorKey(e))),
          });
        }}
      />
    </Panel>
  );
}

function CreateKey({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (token: string) => void;
}) {
  const { t } = useI18n();
  const create = useCreateApiKey();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ApiScope[]>(['trips:read']);
  const [expires, setExpires] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [auth, setAuth] = useState<ReauthState>(emptyReauth);
  const [error, setError] = useState<string | null>(null);
  const reset = () => {
    setName('');
    setScopes(['trips:read']);
    setExpires('');
    setCustomerId('');
    setAuth(emptyReauth);
    setError(null);
  };
  const toggle = (s: ApiScope) =>
    setScopes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const expiresAt = expires ? localInstant(expires, '23:59') : null;
    create.mutate(
      {
        name: name.trim(),
        scopes: API_SCOPES.filter((s) => scopes.includes(s)),
        ...(expiresAt ? { expiresAt } : {}),
        ...(customerId ? { customerId } : {}),
        ...reauthBody(auth),
      },
      {
        onSuccess: (r) => {
          reset();
          onCreated(r.token);
          create.reset();
        },
        onError: (err) => setError(t(intErrorKey(err))),
      },
    );
  }

  return (
    <Dialog
      open={open}
      title={t('int.keys.new')}
      onClose={() => {
        reset();
        onClose();
      }}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label={t('int.keys.name')}
          hint={t('int.keys.nameHint')}
          required
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] font-semibold text-ink-2">
            {t('int.keys.scopes')}
          </legend>
          {API_SCOPES.map((s) => (
            <label key={s} className="flex items-center gap-2 text-[14px]">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={scopes.includes(s)}
                onChange={() => toggle(s)}
              />
              <span>{t(`int.scope.${s}`)}</span>
            </label>
          ))}
        </fieldset>
        <TextField
          label={t('int.keys.expires')}
          hint={t('int.keys.expiresHint')}
          type="date"
          value={expires}
          onChange={(e) => setExpires(e.target.value)}
        />
        <CustomerScopeField value={customerId} onChange={setCustomerId} />
        <ReauthFields value={auth} onChange={setAuth} />
        {error && <Notice tone="error">{error}</Notice>}
        <div>
          <Button
            type="submit"
            variant="primary"
            icon="Key"
            disabled={create.isPending || !name.trim() || scopes.length === 0 || !auth.password}
          >
            {t('int.keys.create')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
