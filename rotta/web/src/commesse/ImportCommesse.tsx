import { checkCommesseImport, useImportCommesse } from '@/api/commesse';
import { CsvImportDialog } from '@/trips/ImportCsv';

/** Вносът на commesse от CSV (SPEC инв. 84): същият файл като при курсовете, клиентът е задължителен. */
export function ImportCommesse({ onClose }: { onClose: () => void }) {
  const run = useImportCommesse();
  return (
    <CsvImportDialog
      onClose={onClose}
      texts={{
        title: 'cm.import.title',
        lead: 'cm.import.lead',
        ready: 'cm.import.ready',
        done: 'cm.import.done',
      }}
      check={(text) =>
        checkCommesseImport(text).then((r) => ({
          count: r.commesse,
          stops: r.stops,
          errors: r.errors,
          preview: r.preview.map(({ loadDate, ...p }) => ({ ...p, date: loadDate })),
        }))
      }
      run={{
        mutateAsync: (text) =>
          run.mutateAsync(text).then((r) => ({ count: r.commesse, stops: r.stops })),
        isPending: run.isPending,
      }}
      fileName="rotta-commesse.csv"
    />
  );
}
