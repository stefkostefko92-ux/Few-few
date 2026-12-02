import { useI18n } from '@/i18n/I18n';
import { Integrations } from '@/master/Integrations';
import { PageHeader } from '@/ui/Page';

/** Мастър панелът на платформата (SPEC инв. 63) — само за платформения админ. */
export function Master() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t('master.title')} />
      <Integrations />
    </>
  );
}
