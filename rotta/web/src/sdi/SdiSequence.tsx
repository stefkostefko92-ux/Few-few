import { useState, type FormEvent } from 'react';
import { useSetSdiSequence } from '@/api/sdi';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { sdiErrorKey } from './shared';

const SEQ_RE = /^[0-9A-Z]{1,5}$/;

/**
 * Номерацията на файловете (SPEC инв. 106): името е уникално за целия SdI, затова след друг софтуер броячът
 * се мести напред до последния ползван ProgressivoInvio; назад сървърът отказва.
 */
export function SdiSequence({ next }: { next: string }) {
  const { t } = useI18n();
  const set = useSetSdiSequence();
  const [value, setValue] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(null);
    const lastUsed = value.trim().toUpperCase();
    if (!SEQ_RE.test(lastUsed)) return setError('error.validation');
    set.mutate(
      { lastUsed },
      {
        onSuccess: (r) => {
          setValue('');
          setSaved(r.nextProgressivo);
        },
        onError: (err) => setError(sdiErrorKey(err)),
      },
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-bold">{t('sdi.seq.title')}</h3>
      <p className="max-w-3xl text-[14px] text-ink-2">{t('sdi.seq.lead')}</p>
      <p className="num font-semibold">{t('sdi.seq.next', { p: next })}</p>
      <form onSubmit={submit} className="flex max-w-xl flex-col gap-4">
        <TextField
          label={t('sdi.seq.label')}
          autoComplete="off"
          spellCheck={false}
          maxLength={5}
          required
          value={value}
          onChange={(e) => setValue(e.target.value.toUpperCase())}
        />
        {error && <Notice tone="error">{t(error)}</Notice>}
        {saved && <Notice tone="ok">{t('sdi.seq.saved', { p: saved })}</Notice>}
        <div>
          <Button type="submit" icon="Check" disabled={set.isPending || !value.trim()}>
            {t('sdi.seq.save')}
          </Button>
        </div>
      </form>
    </div>
  );
}
