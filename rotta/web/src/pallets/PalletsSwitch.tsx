import { useDisableModule, useEnableModule } from '@/api/modules';
import { useI18n } from '@/i18n/I18n';
import { ModuleSwitch } from '@/settings/ModuleSwitch';
import { Panel } from '@/ui/Page';

/**
 * „Buoni pallet“ (SPEC инв. 100, 102): включва го OWNER с договора, който описва лицата във ваучерите, и с
 * повторен вход. Палетите по спирки не зависят от него.
 */
export function PalletsSwitch({
  enabled,
  accepted,
  version,
}: {
  enabled: boolean;
  accepted: string | null;
  version: string;
}) {
  const { t } = useI18n();
  const enable = useEnableModule('PALLET_VOUCHERS');
  const disable = useDisableModule('PALLET_VOUCHERS');
  return (
    <Panel className="p-6">
      <h2 className="mb-3 text-lg font-bold">{t('pal.mod.title')}</h2>
      <ModuleSwitch
        enabled={enabled}
        accepted={accepted}
        version={version}
        enable={enable}
        disable={disable}
        texts={{
          enabled: 'pal.mod.enabled',
          intro: 'pal.mod.intro',
          disableHint: 'pal.mod.disableHint',
          enable: 'pal.mod.enable',
          disable: 'pal.mod.disable',
        }}
      />
    </Panel>
  );
}
