import { useState } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { useAdrCheck } from '@/api/adr';
import type { AdrBlock, AdrChecks } from '@/api/cargo-schemas';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, timeOf } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice, Panel } from '@/ui/Page';

const CHECKS = ['document', 'instructions', 'equipment'] as const;

/**
 * ADR в детайла на курса (SPEC инв. 101): ориентировъчните предупреждения и трите проверки на превозвача.
 * Нищо не блокира курса; класификацията и документите са на изпращача.
 */
export function AdrPanel({
  tripId,
  adr,
  editable,
  closed,
}: {
  tripId: string;
  adr: AdrBlock;
  editable: boolean;
  closed: boolean;
}) {
  const { t, tag } = useI18n();
  const save = useAdrCheck(tripId);
  const saved: AdrChecks = {
    document: adr.check.document,
    instructions: adr.check.instructions,
    equipment: adr.check.equipment,
  };
  const [draft, setDraft] = useState<AdrChecks>(saved);
  // The boxes follow the server after a save or a change from another office tab.
  const key = CHECKS.map((c) => (saved[c] ? '1' : '0')).join('');
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    setDraft(saved);
  }
  const changed = CHECKS.some((c) => draft[c] !== saved[c]);
  const at = adr.check.at;
  const failure =
    save.error instanceof ApiError && save.error.code === 'TRIP_CLOSED'
      ? t('adr.err.TRIP_CLOSED')
      : save.error
        ? t(errorKey(save.error))
        : null;
  return (
    <Panel className="p-5">
      <h2 className="flex items-center gap-2 font-bold">
        <span className="rounded-md bg-amber-soft px-1.5 py-0.5 text-[12px] font-bold text-amber">
          {t('adr.badge')}
        </span>
        {t('adr.title')}
      </h2>
      {adr.warnings.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-2 text-[14px]">
          {adr.warnings.map((w) => (
            <li key={w} className="flex gap-2">
              <Icon name="Report" size={18} className="shrink-0 text-amber" />
              <span>{t(`adr.warn.${w}`)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 flex items-center gap-2 text-[14px] text-ok">
          <Icon name="CheckCircle" size={18} />
          {t('adr.ok')}
        </p>
      )}
      <fieldset className="mt-4" disabled={!editable || closed || save.isPending}>
        <legend className="sr-only">{t('adr.title')}</legend>
        <div className="flex flex-col gap-2 text-[14px]">
          {CHECKS.map((c) => (
            <label key={c} className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--sky-ink)]"
                checked={draft[c]}
                onChange={(e) => setDraft({ ...draft, [c]: e.target.checked })}
              />
              <span>{t(`adr.check.${c}`)}</span>
            </label>
          ))}
        </div>
        {editable && !closed && (
          <Button
            small
            className="mt-3"
            icon="Check"
            disabled={!changed || save.isPending}
            onClick={() => save.mutate(draft)}
          >
            {t('pal.save')}
          </Button>
        )}
      </fieldset>
      {at && (
        <p className="num mt-2 text-[12px] text-ink-3">
          {t('adr.checkedAt', {
            time: `${dayLabel(at.slice(0, 10), tag, { weekday: undefined })} ${timeOf(at, tag)}`,
          })}
        </p>
      )}
      {failure && <Notice tone="error">{failure}</Notice>}
      <p className="mt-3 text-[12px] text-ink-3">{t('adr.disclaimer')}</p>
    </Panel>
  );
}
