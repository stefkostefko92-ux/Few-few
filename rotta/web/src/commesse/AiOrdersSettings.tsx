import { useId } from 'react';
import { useDisableModule, useEnableModule, useModule } from '@/api/modules';
import { useI18n } from '@/i18n/I18n';
import { ModuleSwitch } from '@/settings/ModuleSwitch';
import { Notice, Panel } from '@/ui/Page';

/**
 * „Commesse da documenti“ в „Integrazioni“ (SPEC инв. 102, 108): включва го OWNER с договора, който описва
 * доставчика на модела (Google Cloud, Vertex AI в ЕС), и с повторен вход. Другите виждат само дали е включен.
 */
export function AiOrdersSettings({ owner }: { owner: boolean }) {
  const { t } = useI18n();
  const titleId = useId();
  const mod = useModule('AI_ORDERS');
  const enable = useEnableModule('AI_ORDERS');
  const disable = useDisableModule('AI_ORDERS');
  if (!mod.row) return null;
  return (
    <section aria-labelledby={titleId}>
      <Panel className="p-6">
        <h2 id={titleId} className="mb-3 text-lg font-bold">
          {t('aid.mod.title')}
        </h2>
        {owner ? (
          <ModuleSwitch
            enabled={mod.row.enabled}
            accepted={mod.row.contractVersion}
            version={mod.version}
            enable={enable}
            disable={disable}
            texts={{
              enabled: 'aid.mod.enabled',
              intro: 'aid.mod.intro',
              disableHint: 'aid.mod.disableHint',
              enable: 'aid.mod.enable',
              disable: 'aid.mod.disable',
            }}
          />
        ) : (
          <Notice tone={mod.row.enabled ? 'ok' : 'info'}>
            {mod.row.enabled
              ? t('aid.mod.enabled', { v: mod.row.contractVersion ?? mod.version })
              : t('aid.off')}
          </Notice>
        )}
      </Panel>
    </section>
  );
}
