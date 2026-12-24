import { useDisableAbsences, useEnableAbsences } from '@/api/absences';
import { useDisablePayroll, useEnablePayroll, type ConfigAnswer } from '@/api/payroll';
import { useDisableTrasferte, useEnableTrasferte } from '@/api/trasferte';
import { useI18n } from '@/i18n/I18n';
import { ModuleSwitch } from './ModuleSwitch';

/** Presenze (SPEC инв. 91): включва го OWNER с договора и повторен вход. */
export function PayrollSwitch({ answer }: { answer: ConfigAnswer }) {
  const enable = useEnablePayroll();
  const disable = useDisablePayroll();
  return (
    <ModuleSwitch
      enabled={answer.enabled}
      accepted={answer.acceptedContractVersion ?? null}
      version={answer.contractVersion ?? ''}
      enable={enable}
      disable={disable}
      texts={{
        enabled: 'pay.set.enabled',
        intro: 'pay.set.intro',
        disableHint: 'pay.set.disableHint',
        enable: 'pay.set.enable',
        disable: 'pay.set.disable',
      }}
    />
  );
}

/**
 * Отсъствията (SPEC инв. 92): отделно включване, само при включен Presenze — видът е данни по чл. 9 GDPR и
 * шофьорът потвърждава наново информацията, преди да заяви или съобщи отсъствие.
 */
export function AbsencesSwitch({ answer }: { answer: ConfigAnswer }) {
  const { t } = useI18n();
  const enable = useEnableAbsences();
  const disable = useDisableAbsences();
  if (!answer.enabled) return null;
  return (
    <section className="flex flex-col gap-2 border-t border-line pt-5">
      <h3 className="text-[15px] font-bold">{t('abs.set.title')}</h3>
      <ModuleSwitch
        enabled={answer.absences.enabled}
        accepted={answer.absences.contractVersion}
        version={answer.contractVersion ?? ''}
        enable={enable}
        disable={disable}
        texts={{
          enabled: 'abs.set.enabled',
          intro: 'abs.set.intro',
          disableHint: 'abs.set.disableHint',
          enable: 'abs.set.enable',
          disable: 'abs.set.disable',
        }}
      />
    </section>
  );
}

/**
 * Командировките (SPEC инв. 93): отделно включване при включен Presenze и попълнено седалище — от него се мери
 * „извън“. Предложението идва само от затворените спирки и часовете на смяната, никога от GPS позициите.
 */
export function TrasferteSwitch({ answer }: { answer: ConfigAnswer }) {
  const { t } = useI18n();
  const enable = useEnableTrasferte();
  const disable = useDisableTrasferte();
  if (!answer.enabled) return null;
  return (
    <section className="flex flex-col gap-2 border-t border-line pt-5">
      <h3 className="text-[15px] font-bold">{t('trf.set.title')}</h3>
      <ModuleSwitch
        enabled={answer.trasferte.enabled}
        accepted={answer.trasferte.contractVersion}
        version={answer.contractVersion ?? ''}
        enable={enable}
        disable={disable}
        texts={{
          enabled: 'trf.set.enabled',
          intro: 'trf.set.intro',
          disableHint: 'trf.set.disableHint',
          enable: 'trf.set.enable',
          disable: 'trf.set.disable',
        }}
      />
    </section>
  );
}
