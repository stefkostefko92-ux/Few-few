import { useDisableModule, useEnableModule } from '@/api/modules';
import { useI18n } from '@/i18n/I18n';
import { ModuleSwitch } from '@/settings/ModuleSwitch';
import { Panel } from '@/ui/Page';

/**
 * „Carte carburante e pedaggi“ (SPEC инв. 102, 103): включва го OWNER с договора, който описва транзакциите по
 * камион, и с повторен вход. Изключването спира новите вносове; внесените остават до срока си.
 */
export function FuelTollSwitch({
  enabled,
  accepted,
  version,
}: {
  enabled: boolean;
  accepted: string | null;
  version: string;
}) {
  const { t } = useI18n();
  const enable = useEnableModule('FUEL_TOLL');
  const disable = useDisableModule('FUEL_TOLL');
  return (
    <Panel className="p-6">
      <h2 className="mb-3 text-lg font-bold">{t('ftx.mod.title')}</h2>
      <ModuleSwitch
        enabled={enabled}
        accepted={accepted}
        version={version}
        enable={enable}
        disable={disable}
        texts={{
          enabled: 'ftx.mod.enabled',
          intro: 'ftx.mod.intro',
          disableHint: 'ftx.mod.disableHint',
          enable: 'ftx.mod.enable',
          disable: 'ftx.mod.disable',
        }}
      />
    </Panel>
  );
}
