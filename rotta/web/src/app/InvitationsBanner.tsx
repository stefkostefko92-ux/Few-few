import { useInvitationAnswer } from '@/api/office';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { useSession } from './session';

/**
 * Поканите за членство в други фирми (SPEC инв. 97): само поканеният ги приема или отказва. Без активна фирма
 * приетата се отваря веднага.
 */
export function InvitationsBanner() {
  const { t } = useI18n();
  const me = useSession();
  const answer = useInvitationAnswer(Boolean(me.company));
  if (!me.invitations.length) return null;
  return (
    <section
      aria-label={t('invite.title')}
      className="flex flex-col gap-2 border-b border-line bg-road px-6 py-2 text-[14px]"
    >
      {me.invitations.map((inv) => (
        <div key={inv.id} className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="min-w-0 flex-1">
            {t('invite.text', { company: inv.company.name, role: t(`role.${inv.role}`) })}
          </span>
          <Button
            small
            variant="ghost"
            disabled={answer.isPending}
            onClick={() => answer.mutate({ id: inv.id, accept: false })}
          >
            {t('invite.decline')}
          </Button>
          <Button
            small
            variant="primary"
            disabled={answer.isPending}
            onClick={() => answer.mutate({ id: inv.id, accept: true })}
          >
            {t('invite.accept')}
          </Button>
        </div>
      ))}
      {answer.isError && (
        <p role="alert" className="text-danger">
          {t('invite.error')}
        </p>
      )}
    </section>
  );
}
