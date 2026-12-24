import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { useMemberActions } from '@/api/office';
import { useMembers } from '@/api/queries';
import type { Member, PendingInvite, Role } from '@/api/schemas';
import { useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Dialog } from '@/ui/Dialog';
import { SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

const OFFICE: Role[] = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER', 'PAYROLL'];
const RANK: Record<Role, number> = {
  OWNER: 6,
  ADMIN: 5,
  MANAGER: 4,
  DISPATCHER: 3,
  DRIVER: 2,
  VIEWER: 1,
  PAYROLL: 0,
};
/** Като на сървъра (canAssignRole): OWNER дава всяка роля, ADMIN — само под своята. */
const assignable = (actor: Role | null): Role[] =>
  actor === 'OWNER' ? OFFICE : actor === 'ADMIN' ? OFFICE.filter((r) => RANK[r] < RANK.ADMIN) : [];

const ERRORS: Record<string, MessageKey> = {
  ALREADY_MEMBER: 'members.err.ALREADY_MEMBER',
  DRIVER_ACCOUNT: 'members.err.DRIVER_ACCOUNT',
  LAST_OWNER: 'members.err.LAST_OWNER',
  CANNOT_CHANGE_OWN_ROLE: 'members.err.CANNOT_CHANGE_OWN_ROLE',
};
const errorOf = (e: unknown): MessageKey =>
  e instanceof ApiError
    ? (ERRORS[e.code] ?? (e.status === 403 ? 'error.forbidden' : 'error.validation'))
    : 'error.generic';

/**
 * Хората в офиса: добавяне, роля, махане (SPEC раздел 2; шофьорите са в „Autisti“). Съществуващ акаунт получава
 * покана и влиза след съгласието си (инв. 97) — отговорът не казва кое от двете е станало.
 */
export function Members() {
  const { t, tag } = useI18n();
  const me = useSession();
  const members = useMembers(true);
  const act = useMemberActions();
  const roles = assignable(me.role);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', email: '', role: 'DISPATCHER', password: '' });
  const [removing, setRemoving] = useState<Member | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [added, setAdded] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setAdded(false);
    try {
      await act.add.mutateAsync({
        email: f.email.trim(),
        name: f.name.trim(),
        role: f.role,
        password: f.password,
      });
      setF({ name: '', email: '', role: 'DISPATCHER', password: '' });
      setAdding(false);
      setAdded(true);
    } catch (err) {
      setError(errorOf(err));
    }
  }

  const office = (members.data?.members ?? []).filter((m) => m.role !== 'DRIVER');
  const invites: PendingInvite[] = members.data?.invites ?? [];
  return (
    <>
      {error && !adding && (
        <div className="mb-3">
          <Notice tone="error">{t(error)}</Notice>
        </div>
      )}
      {added && !adding && (
        <div className="mb-3" role="status">
          <Notice tone="ok">{t('members.added')}</Notice>
        </div>
      )}
      <ul className="divide-y divide-line">
        {office.map((m) => {
          const self = m.user.id === me.user.id;
          const editable = !self && roles.includes(m.role);
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-4 py-2.5">
              <span className="min-w-[180px] flex-1 font-semibold">
                {m.user.name}
                {self && (
                  <span className="ml-2 text-[13px] font-normal text-ink-3">
                    ({t('members.you')})
                  </span>
                )}
              </span>
              <span className="min-w-[220px] flex-1 text-ink-2 [overflow-wrap:anywhere]">
                {m.user.email}
              </span>
              {editable ? (
                <>
                  <select
                    aria-label={`${t('members.role')} — ${m.user.name}`}
                    value={m.role}
                    onChange={(e) =>
                      act.role.mutate(
                        { id: m.id, role: e.target.value },
                        { onError: (err) => setError(errorOf(err)) },
                      )
                    }
                    className="h-9 rounded-full border border-line-strong bg-panel px-3 text-[13px]"
                  >
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {t(`role.${r}`)}
                      </option>
                    ))}
                  </select>
                  <Button small variant="danger" onClick={() => setRemoving(m)}>
                    {t('members.remove')}
                  </Button>
                </>
              ) : (
                <span className="text-[13px] text-ink-3">{t(`role.${m.role}`)}</span>
              )}
            </li>
          );
        })}
      </ul>
      {invites.length > 0 && (
        <>
          <h3 className="mt-5 text-[14px] font-semibold text-ink-2">{t('members.invites')}</h3>
          <ul className="divide-y divide-line">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-4 py-2.5">
                <span className="min-w-[180px] flex-1 font-semibold">{i.name}</span>
                <span className="min-w-[220px] flex-1 text-ink-2 [overflow-wrap:anywhere]">
                  {i.email}
                </span>
                <span className="text-[13px] text-ink-3">{t(`role.${i.role}`)}</span>
                <span className="text-[13px] text-ink-3">
                  {t('members.inviteUntil', { at: new Date(i.expiresAt).toLocaleDateString(tag) })}
                </span>
                {roles.includes(i.role) && (
                  <Button
                    small
                    variant="ghost"
                    aria-label={`${t('members.inviteCancel')} — ${i.name}`}
                    disabled={act.cancelInvite.isPending}
                    onClick={() =>
                      act.cancelInvite.mutate(i.id, { onError: (err) => setError(errorOf(err)) })
                    }
                  >
                    {t('members.inviteCancel')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {roles.length > 0 && (
        <Button className="mt-4" icon="Add" onClick={() => setAdding(true)}>
          {t('members.add')}
        </Button>
      )}
      <Dialog
        open={adding}
        title={t('members.add')}
        onClose={() => setAdding(false)}
        closeLabel={t('common.close')}
      >
        <form onSubmit={add} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label={t('members.name')}
            required
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
          <TextField
            label={t('members.email')}
            type="email"
            required
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
          <SelectField
            label={t('members.role')}
            value={f.role}
            onChange={(e) => setF({ ...f, role: e.target.value })}
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {t(`role.${r}`)}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t('members.password')}
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            hint={t('members.passwordHint')}
            value={f.password}
            onChange={(e) => setF({ ...f, password: e.target.value })}
          />
          {error && (
            <div className="sm:col-span-2">
              <Notice tone="error">{t(error)}</Notice>
            </div>
          )}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button variant="ghost" onClick={() => setAdding(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={act.add.isPending}>
              {t('members.add')}
            </Button>
          </div>
        </form>
      </Dialog>
      <Confirm
        open={removing !== null}
        title={t('members.remove')}
        text={removing ? t('members.removeConfirm', { name: removing.user.name }) : ''}
        action={t('members.remove')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={act.remove.isPending}
        onClose={() => setRemoving(null)}
        onConfirm={() =>
          removing &&
          act.remove.mutate(removing.id, {
            onError: (err) => setError(errorOf(err)),
            onSettled: () => setRemoving(null),
          })
        }
      />
    </>
  );
}
