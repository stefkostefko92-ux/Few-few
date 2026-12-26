import { useModule } from '@/api/modules';
import { useSession } from '@/app/session';
import { AiOrdersSettings } from '@/commesse/AiOrdersSettings';
import { useI18n } from '@/i18n/I18n';
import { ApiKeys } from '@/integrations/ApiKeys';
import { ApiSwitch } from '@/integrations/ApiSwitch';
import { Webhooks } from '@/integrations/Webhooks';
import { SdiSettings } from '@/sdi/SdiSettings';
import { TelematicsSettings } from '@/telematics/TelematicsSettings';
import { Notice, PageHeader } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/**
 * „Integrazioni“ (SPEC инв. 104–106): ключовете на публичното API и уебхуците, ADMIN+. Модулът „API“ (инв. 102)
 * включва OWNER; при изключен остават списъците, отнемането на ключ и изтриването на адрес. Отделно — SdI (инв. 106)
 * „Commesse da documenti“ (инв. 108) и телематиката на камиона (инв. 109).
 */
export function Integrations() {
  const { t } = useI18n();
  const me = useSession();
  const mod = useModule('API');
  const owner = me.role === 'OWNER' && !me.support;
  return (
    <>
      <PageHeader title={t('int.title')}>
        <a
          href="/api/public/v1/openapi.json"
          target="_blank"
          rel="noopener"
          className="text-[14px] font-semibold text-sky-ink underline underline-offset-2"
        >
          {t('int.docs')}
        </a>
      </PageHeader>
      <p className="mb-6 max-w-3xl text-[14px] text-ink-2">{t('int.lead')}</p>
      {!mod.row ? (
        <QueryState query={mod.query} />
      ) : (
        <div className="flex flex-col gap-6">
          {owner ? (
            <ApiSwitch
              enabled={mod.row.enabled}
              accepted={mod.row.contractVersion}
              version={mod.version}
            />
          ) : (
            !mod.row.enabled && <Notice>{t('int.off')}</Notice>
          )}
          <ApiKeys canCreate={mod.row.enabled} />
          <Webhooks canWrite={mod.row.enabled} />
          <SdiSettings owner={owner} />
          <AiOrdersSettings owner={owner} />
          <TelematicsSettings owner={owner} />
        </div>
      )}
    </>
  );
}
