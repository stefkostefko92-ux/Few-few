import { useId } from 'react';
import { useDisableModule, useEnableModule, useModule } from '@/api/modules';
import { useTelematics } from '@/api/telematics';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { ModuleSwitch } from '@/settings/ModuleSwitch';
import { Notice, Panel } from '@/ui/Page';
import { TeleAccount } from './TeleAccount';
import { TeleUnits } from './TeleUnits';

/**
 * „Telematica del veicolo“ в „Integrazioni“ (SPEC инв. 102, 109): включва го OWNER с договора, който описва
 * четенето от уреда на камиона; данните за вход при доставчика — само OWNER; уредите и връзката — ADMIN+.
 * При изключен модул данните за вход вече са изтрити от сървъра.
 */
export function TelematicsSettings({ owner }: { owner: boolean }) {
  const { t } = useI18n();
  const me = useSession();
  const titleId = useId();
  const mod = useModule('TELEMATICS');
  const admin = can(me, 'ADMIN');
  const state = useTelematics(admin && mod.row !== undefined);
  const enable = useEnableModule('TELEMATICS');
  const disable = useDisableModule('TELEMATICS');
  if (!mod.row) return null;
  const on = mod.row.enabled;
  const s = state.data;
  return (
    <section aria-labelledby={titleId}>
      <Panel className="p-6">
        <h2 id={titleId} className="mb-3 text-lg font-bold">
          {t('tele.title')}
        </h2>
        {owner ? (
          <ModuleSwitch
            enabled={on}
            accepted={mod.row.contractVersion}
            version={mod.version}
            enable={enable}
            disable={disable}
            texts={{
              enabled: 'tele.mod.enabled',
              intro: 'tele.mod.intro',
              disableHint: 'tele.mod.disableHint',
              enable: 'tele.mod.enable',
              disable: 'tele.mod.disable',
            }}
          />
        ) : (
          !on && <Notice>{t('tele.off')}</Notice>
        )}
        {s && on && (
          <div className="mt-6 flex flex-col gap-6 border-t border-line pt-6">
            <TeleAccount account={s.account} owner={owner} />
            {s.account && admin && <TeleUnits />}
          </div>
        )}
      </Panel>
    </section>
  );
}
