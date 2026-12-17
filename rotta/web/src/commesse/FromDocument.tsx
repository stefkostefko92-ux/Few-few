import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { AI_PDF_MAX_BYTES, AI_TEXT_MAX, useCommessaDraft } from '@/api/commesse-draft';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Segmented, TextArea } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { aiErrorKey, editorDraftOf, stashAiDraft } from './ai-draft';

type Mode = 'pdf' | 'text';

const fileInput =
  'block text-[14px] text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-panel file:px-4 file:font-semibold file:text-ink hover:file:bg-road';

/** Проверката преди заявката — сървърът проверява пак (размер, „%PDF-“, дължина). */
function problemOf(mode: Mode, file: File | null, text: string): MessageKey | null {
  if (mode === 'text') return text.trim() ? null : 'aid.err.EMPTY';
  if (!file || file.size === 0) return 'aid.err.EMPTY';
  if (file.size > AI_PDF_MAX_BYTES) return 'aid.err.TOO_LARGE';
  return null;
}

/**
 * „Da documento“ (SPEC инв. 108): PDF на поръчката или текстът на имейла → черновата отива в редактора на
 * commessa, без запис. Затворен диалог не отваря редактора, ако отговорът дойде след това.
 */
export function FromDocument({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const run = useCommessaDraft();
  const [mode, setMode] = useState<Mode>('pdf');
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const problem = problemOf(mode, file, text);
    if (problem) return setError(problem);
    try {
      const answer = await run.mutateAsync(
        mode === 'pdf' && file ? { kind: 'pdf', file } : { kind: 'text', text: text.trim() },
      );
      if (!open.current) return;
      stashAiDraft(editorDraftOf(answer));
      onClose();
      void nav('/commesse/nuova');
    } catch (err) {
      if (open.current) setError(aiErrorKey(err));
    }
  }

  return (
    <Dialog open title={t('aid.title')} onClose={onClose} closeLabel={t('common.close')} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-[14px] text-ink-2">{t('aid.lead')}</p>
        <Segmented<Mode>
          label={t('aid.title')}
          value={mode}
          onChange={(m) => (setMode(m), setError(null))}
          options={[
            { value: 'pdf', label: t('aid.tab.pdf') },
            { value: 'text', label: t('aid.tab.text') },
          ]}
        />
        {mode === 'pdf' ? (
          <div>
            <label className="mb-1 block text-[13px] font-semibold text-ink-2" htmlFor="aid-file">
              {t('aid.pdf')}
            </label>
            <input
              id="aid-file"
              type="file"
              accept="application/pdf,.pdf"
              className={fileInput}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
        ) : (
          <TextArea
            label={t('aid.text')}
            hint={t('aid.textHint')}
            rows={10}
            maxLength={AI_TEXT_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
        <p className="text-[13px] text-ink-3">{t('aid.privacy')}</p>
        {error && <Notice tone="error">{t(error)}</Notice>}
        {run.isPending && <Notice>{t('aid.running')}</Notice>}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" icon="Description" disabled={run.isPending}>
            {t('aid.run')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
