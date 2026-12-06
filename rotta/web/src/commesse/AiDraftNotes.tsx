import { useI18n } from '@/i18n/I18n';
import {
  fieldKey,
  looseWarnings,
  warningKey,
  type AiEditorDraft,
  type AiWarning,
} from './ai-draft';

const BOX = 'rounded-2xl bg-amber-soft px-4 py-3 text-[14px] text-ink';

/**
 * Лентата над черновата от документ (SPEC инв. 108, AI Act): че е предложение на AI, предупрежденията без поле и
 * бележките на модела — само като текст (React ги екранира), никога като HTML или връзки.
 */
export function AiDraftBanner({ draft }: { draft: AiEditorDraft }) {
  const { t } = useI18n();
  const loose = looseWarnings(draft);
  return (
    <div role="status" className={`${BOX} mb-4 flex flex-col gap-2`}>
      <p className="font-semibold">{t('aid.banner')}</p>
      {loose.length > 0 && (
        <ul className="list-disc pl-5">
          {loose.map((w, i) => (
            <li key={i}>{t(warningKey(w))}</li>
          ))}
        </ul>
      )}
      {draft.notes.length > 0 && (
        <>
          <p className="font-semibold">{t('aid.notes')}</p>
          <ul className="list-disc pl-5 text-ink-2">
            {draft.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Предупрежденията на една спирка, над картата ѝ. */
export function AiStopWarnings({ list }: { list: readonly AiWarning[] }) {
  const { t } = useI18n();
  return (
    <ul className={`${BOX} mb-2 list-disc pl-9`} aria-label={t('aid.stopWarnings')}>
      {list.map((w, i) => {
        const field = fieldKey(w);
        const text = t(warningKey(w));
        return <li key={i}>{field ? t('aid.inField', { field: t(field), text }) : text}</li>;
      })}
    </ul>
  );
}
