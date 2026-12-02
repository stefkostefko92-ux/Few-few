import type { Invite } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import { Notice } from '@/ui/Page';

/** Какво стана с поканата: тръгнала по имейл, или линкът — показан само сега (SPEC инв. 65). */
export function InviteResult({ invite }: { invite: Invite | null }) {
  const { t } = useI18n();
  if (!invite) return <Notice tone="ok">{t('master.co.existingOwner')}</Notice>;
  if (invite.sent) return <Notice tone="ok">{t('master.co.inviteSent')}</Notice>;
  return (
    <Notice>
      <p className="mb-2">{t('master.co.inviteLink')}</p>
      <p className="font-mono text-[13px] break-all" data-testid="invite-url">
        {invite.url}
      </p>
    </Notice>
  );
}
