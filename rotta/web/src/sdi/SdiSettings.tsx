import { useId } from 'react';
import { useDisableModule, useEnableModule, useModule } from '@/api/modules';
import { useSdi } from '@/api/sdi';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { ModuleSwitch } from '@/settings/ModuleSwitch';
import { Notice, Panel } from '@/ui/Page';
import { SdiKey } from './SdiKey';
import { SdiSequence } from './SdiSequence';

/**
 * „Fatture elettroniche SdI“ в „Integrazioni“ (SPEC инв. 102, 106): включва го OWNER с договора, който описва
 * Invoicetronic като доставчик на фирмата; ключът и номерацията — ADMIN+. При изключен модул ключът само се маха.
 */
export function SdiSettings({ owner }: { owner: boolean }) {
  const { t } = useI18n();
  const me = useSession();
  const titleId = useId();
  const mod = useModule('SDI');
  const sdi = useSdi();
  const enable = useEnableModule('SDI');
  const disable = useDisableModule('SDI');
  if (!mod.row) return null;
  const on = mod.row.enabled;
  const admin = can(me, 'ADMIN');
  const s = sdi.data;
  return (
    <section aria-labelledby={titleId}>
      <Panel className="p-6">
        <h2 id={titleId} className="mb-3 text-lg font-bold">
          {t('sdi.title')}
        </h2>
        {owner ? (
          <ModuleSwitch
            enabled={on}
            accepted={mod.row.contractVersion}
            version={mod.version}
            enable={enable}
            disable={disable}
            texts={{
              enabled: 'sdi.mod.enabled',
              intro: 'sdi.mod.intro',
              disableHint: 'sdi.mod.disableHint',
              enable: 'sdi.mod.enable',
              disable: 'sdi.mod.disable',
            }}
          />
        ) : (
          !on && <Notice>{t('sdi.off')}</Notice>
        )}
        {s && (on || s.account) && (
          <div className="mt-6 flex flex-col gap-6 border-t border-line pt-6">
            <SdiKey account={s.account} canSet={on && admin} canRemove={admin} />
            {on && admin && s.nextProgressivo && <SdiSequence next={s.nextProgressivo} />}
            {on && <p className="max-w-3xl text-[13px] text-ink-2">{t('sdi.address')}</p>}
          </div>
        )}
      </Panel>
    </section>
  );
}
