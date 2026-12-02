import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { download } from '@/api/client';
import { useExportStatus, useStartExport } from '@/api/queries';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Page';

/** Износът на всички данни (Data Act, SPEC инв. 27): архивът се сваля веднъж, токенът идва веднъж. */
export function Export() {
  const { t } = useI18n();
  const start = useStartExport();
  const [id, setId] = useState<string | null>(null);
  const status = useExportStatus(id);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  const qc = useQueryClient();

  async function save() {
    const s = status.data;
    if (!s?.downloadToken) return;
    setFailed(false);
    try {
      const blob = await download(`/exports/${s.id}/download`, { token: s.downloadToken });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = s.fileName ?? 'rotta-export.tar.gz';
      a.click();
      URL.revokeObjectURL(url);
      // Токенът за сваляне е еднократен — не остава в кеша.
      qc.removeQueries({ queryKey: ['export', s.id] });
      setDone(true);
    } catch {
      setFailed(true);
    }
  }

  const s = status.data;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-ink-2">{t('export.lead')}</p>
      {s && <p className="font-semibold">{t(`export.${s.status}`)}</p>}
      {failed && <Notice tone="error">{t('error.generic')}</Notice>}
      {done && <Notice tone="ok">{t('export.downloaded')}</Notice>}
      <div className="flex gap-2">
        {(!s || s.status === 'FAILED' || done) && (
          <Button
            icon="Download"
            disabled={start.isPending}
            onClick={() =>
              start.mutate(undefined, { onSuccess: (r) => (setDone(false), setId(r.id)) })
            }
          >
            {t('export.start')}
          </Button>
        )}
        {s?.status === 'READY' && s.downloadToken && !done && (
          <Button variant="primary" icon="Download" onClick={() => void save()}>
            {t('export.download')}
          </Button>
        )}
      </div>
    </div>
  );
}
