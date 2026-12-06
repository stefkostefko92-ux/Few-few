import { useDisableModule, useEnableModule } from '@/api/modules';
import { useI18n } from '@/i18n/I18n';
import { ModuleSwitch } from '@/settings/ModuleSwitch';
import { Panel } from '@/ui/Page';

/**
 * „API e webhook“ (SPEC инв. 102, 104–105): включва го OWNER с договора, който описва какво излиза към
 * системите на фирмата, и с повторен вход. Изключването спира ключовете и уебхуците веднага.
 */
export function ApiSwitch({
  enabled,
  accepted,
  version,
}: {
  enabled: boolean;
  accepted: string | null;
  version: string;
}) {
  const { t } = useI18n();
  const enable = useEnableModule('API');
  const disable = useDisableModule('API');
  return (
    <Panel className="p-6">
      <h2 className="mb-3 text-lg font-bold">{t('int.mod.title')}</h2>
      <ModuleSwitch
        enabled={enabled}
        accepted={accepted}
        version={version}
        enable={enable}
        disable={disable}
        texts={{
          enabled: 'int.mod.enabled',
          intro: 'int.mod.intro',
          disableHint: 'int.mod.disableHint',
          enable: 'int.mod.enable',
          disable: 'int.mod.disable',
        }}
      />
    </Panel>
  );
}
