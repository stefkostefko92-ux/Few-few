import { useState } from 'react';
import { errorKey } from '@/api/errors';
import { useDeleteTxImport, useTxImports, type TxImport } from '@/api/fuelToll';
import { useI18n } from '@/i18n/I18n';
import { money } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Empty, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/**
 * Вносовете, най-новите първи (SPEC инв. 103): отмяната трие всички транзакции на вноса. При изключен модул
 * (`onlyIfAny`) списъкът се показва само ако има какво да се отмени.
 */
export function TxImports({ onlyIfAny = false }: { onlyIfAny?: boolean }) {
  const { t, tag } = useI18n();
  const list = useTxImports();
  const remove = useDeleteTxImport();
  const [undoing, setUndoing] = useState<TxImport | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (onlyIfAny && !list.data?.length) return null;
  const when = (iso: string) =>
    new Date(iso).toLocaleString(tag, {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Europe/Rome',
    });

  return (
    <Panel className="p-6">
      <h2 className="mb-3 text-lg font-bold">{t('ftx.imports.title')}</h2>
      <QueryState query={list} />
      {list.data && list.data.length === 0 && <Empty icon="Upload" text={t('ftx.imports.empty')} />}
      {list.data && list.data.length > 0 && (
        <ul className="divide-y divide-line">
          {list.data.map((i) => (
            <li
              key={i.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-[14px]"
            >
              <span className="num w-36 shrink-0 text-ink-2">{when(i.createdAt)}</span>
              <span className="min-w-[160px] flex-1 font-semibold">
                {t(`ftx.kind.${i.kind}`)} · {t('ftx.imports.rows', { n: i.rows })}
                {i.duplicates > 0 && (
                  <span className="font-normal text-ink-3">
                    {' '}
                    · {t('ftx.imports.duplicates', { n: i.duplicates })}
                  </span>
                )}
              </span>
              <span className="num w-28 text-right">{money(i.netCents, tag)}</span>
              <Button
                small
                variant="ghost"
                icon="Delete"
                onClick={() => {
                  setError(null);
                  setUndoing(i);
                }}
              >
                {t('ftx.imports.undo')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Confirm
        open={undoing !== null}
        title={t('ftx.imports.undoTitle')}
        text={undoing ? t('ftx.imports.undoText', { n: undoing.rows }) : ''}
        action={t('ftx.imports.undo')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        error={error}
        onClose={() => setUndoing(null)}
        onConfirm={() => {
          if (!undoing) return;
          remove.mutate(undoing.id, {
            onSuccess: () => setUndoing(null),
            onError: (e) => setError(t(errorKey(e))),
          });
        }}
      />
    </Panel>
  );
}
