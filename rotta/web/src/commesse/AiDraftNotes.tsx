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
 * Лентата над черновата от документ (SPEC инв. 108, AI Act): че е предложение на AI и предупрежденията без поле.
 * Бележките на модела са отделно, обозначени като текст от документа на клиента — само като текст (React ги
 * екранира), никога като HTML или връзки.
 */
export function AiDraftBanner({ draft }: { draft: AiEditorDraft }) {
  const { t } = useI18n();
  const loose = looseWarnings(draft);
  return (
    <>
      <div role="status" className={`${BOX} mb-4 flex flex-col gap-2`}>
        <p className="font-semibold">{t('aid.banner')}</p>
        {loose.length > 0 && (
          <ul className="list-disc pl-5">
            {loose.map((w, i) => (
              <li key={i}>{t(warningKey(w))}</li>
            ))}
          </ul>
        )}
      </div>
      {draft.notes.length > 0 && (
        // Текстът е от документа на клиента: отделно от нашата лента, за да не се чете като наша проверка.
        <section
          aria-labelledby="ai-draft-notes"
          className="mb-4 rounded-2xl border border-line px-4 py-3 text-[14px] text-ink-2"
        >
          <h2 id="ai-draft-notes" className="font-semibold text-ink">
            {t('aid.notes')}
          </h2>
          <ul className="mt-1 list-disc pl-5">
            {draft.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Предупрежденията на една спирка, над картата ѝ, с номера на спирката. */
export function AiStopWarnings({ n, list }: { n: number; list: readonly AiWarning[] }) {
  const { t } = useI18n();
  const id = `ai-stop-${n}`;
  return (
    <div className={`${BOX} mb-2`}>
      <p id={id} className="font-semibold">
        {t('aid.stopWarnings', { n })}
      </p>
      <ul className="list-disc pl-5" aria-labelledby={id}>
        {list.map((w, i) => {
          const field = fieldKey(w);
          const text = t(warningKey(w));
          return <li key={i}>{field ? t('aid.inField', { field: t(field), text }) : text}</li>;
        })}
      </ul>
    </div>
  );
}
