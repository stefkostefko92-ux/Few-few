import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { ImportRegistry } from '@/import/ImportRegistry';
import type { RegistryKind } from '@/import/templates';
import { readCsvFile } from '@/lib/csvFile';
import { Fleet } from '@/pages/Fleet';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Moving the registers over from other software (SPEC inv. 82). */
afterEach(() => vi.unstubAllGlobals());

const dryRun = (o: object) => ({
  status: 200,
  json: { dryRun: true, columns: [], create: 0, existing: 0, errors: [], preview: [], ...o },
});
const dialog = (kind: RegistryKind) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <ImportRegistry kind={kind} onClose={() => undefined} />
    </I18nProvider>,
  );
const csvFile = (text: string) => new File([text], 'export.csv', { type: 'text/csv' });

test('a CSV saved by Italian Excel (Windows-1252) reads right; UTF-8 stays UTF-8', async () => {
  // „Città;Società“ в Windows-1252: à = 0xE0.
  const cp1252 = new Uint8Array([
    0x43, 0x69, 0x74, 0x74, 0xe0, 0x3b, 0x53, 0x6f, 0x63, 0x69, 0x65, 0x74, 0xe0,
  ]);
  expect(await readCsvFile(new Blob([cp1252]))).toBe('Città;Società');
  expect(await readCsvFile(new Blob(['Città;Società']))).toBe('Città;Società');
});

test('columns are matched by name; a column chosen by hand goes back to the server; then import', async () => {
  const server = mockServer({
    'POST /import/trailers': [
      () =>
        dryRun({
          columns: [
            { header: 'Codice', field: null },
            { header: 'Mezzo', field: null },
            { header: 'Note', field: 'description' },
          ],
          errors: [{ line: 0, field: 'plate', code: 'MISSING_COLUMN' }],
        }),
      () =>
        dryRun({
          columns: [
            { header: 'Codice', field: null },
            { header: 'Mezzo', field: 'plate' },
            { header: 'Note', field: 'description' },
          ],
          create: 1,
          existing: 1,
          preview: [
            { line: 2, values: { plate: 'QR 111 ST', description: 'centinato' }, existing: false },
            { line: 3, values: { plate: 'XA123BC', description: null }, existing: true },
          ],
        }),
      () => ({ status: 201, json: { created: 1, existing: 1 } }),
    ],
  });
  dialog('trailers');
  expect(
    screen.getByRole('heading', { name: 'Importa i rimorchi da un altro programma' }),
  ).toBeInTheDocument();
  await userEvent.upload(
    screen.getByLabelText('File CSV'),
    csvFile('Codice;Mezzo;Note\nT9;QR 111 ST;centinato\n'),
  );
  expect(await screen.findByText(/Targa: manca la colonna/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Importa' })).toBeDisabled();

  await userEvent.selectOptions(
    screen.getByRole('combobox', { name: 'Campo in Rotta: Mezzo' }),
    'plate',
  );
  expect(
    await screen.findByText('Da importare: 1. Già presenti, non vengono modificati: 1.'),
  ).toBeInTheDocument();
  const preview = screen.getByRole('region', { name: 'Anteprima delle prime righe' });
  expect(preview).toHaveTextContent('QR 111 ST · centinato');
  expect(within(preview).getByText('Già presente')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Importa' }));
  expect(await screen.findByText('Importati: 1. Già presenti: 1.')).toBeInTheDocument();
  expect(server.calls.map((c) => c.search)).toEqual([
    '?dryRun=1',
    '?dryRun=1&columns=%2Cplate%2Cdescription',
    '?columns=%2Cplate%2Cdescription',
  ]);
});

test('one field, one column: choosing it moves it away from the column that had it', async () => {
  const server = mockServer({
    'POST /import/vehicles': () =>
      dryRun({
        columns: [
          { header: 'Targa', field: 'plate' },
          { header: 'Targa vecchia', field: null },
        ],
      }),
  });
  dialog('vehicles');
  await userEvent.upload(screen.getByLabelText('File CSV'), csvFile('Targa;Targa vecchia\nA;B\n'));
  await userEvent.selectOptions(
    await screen.findByRole('combobox', { name: 'Campo in Rotta: Targa vecchia' }),
    'plate',
  );
  await vi.waitFor(() => expect(server.calls).toHaveLength(2));
  expect(server.calls[1]!.search).toBe('?dryRun=1&columns=%2Cplate');
});

test('errors by row and field in plain words; the plan’s driver limit is a file error', async () => {
  mockServer({
    'POST /import/drivers': () =>
      dryRun({
        columns: [
          { header: 'Nome', field: 'firstName' },
          { header: 'Cognome', field: 'lastName' },
        ],
        create: 3,
        errors: [
          { line: 0, field: '', code: 'DRIVER_LIMIT' },
          { line: 3, field: 'lastName', code: 'REQUIRED' },
          { line: 5, field: 'lastName', code: 'DUPLICATE_IN_FILE' },
        ],
      }),
  });
  dialog('drivers');
  expect(screen.getByText(/L’accesso all’app si crea poi per ogni autista/)).toBeInTheDocument();
  await userEvent.upload(screen.getByLabelText('File CSV'), csvFile('Nome;Cognome\nA;B\n'));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Errori: 3.');
  expect(alert).toHaveTextContent('File: si supera il numero di autisti del piano');
  expect(alert).toHaveTextContent('Riga 3, Cognome: obbligatorio');
  expect(alert).toHaveTextContent('Riga 5, Cognome: ripetuto nel file');
  expect(screen.getByRole('button', { name: 'Importa' })).toBeDisabled();
});

test('the import button is there for dispatchers, on the tab that is open', async () => {
  const fleet = (me: Me) => {
    mockServer({
      'GET /vehicles': () => ({ status: 200, json: { items: [] } }),
      'GET /trailers': () => ({ status: 200, json: { items: [] } }),
      'GET /drivers': () => ({ status: 200, json: { drivers: [] } }),
    });
    return renderWithQuery(
      <I18nProvider locale="it">
        <SessionProvider me={me}>
          <Fleet />
        </SessionProvider>
      </I18nProvider>,
    );
  };
  const viewer = fleet({ ...ME, role: 'VIEWER' } as Me);
  expect(screen.queryByRole('button', { name: 'Importa' })).not.toBeInTheDocument();
  viewer.unmount();

  fleet({ ...ME, role: 'DISPATCHER' } as Me);
  await userEvent.click(screen.getByRole('radio', { name: 'Rimorchi' }));
  await userEvent.click(screen.getByRole('button', { name: 'Importa' }));
  expect(
    await screen.findByRole('heading', { name: 'Importa i rimorchi da un altro programma' }),
  ).toBeInTheDocument();
});
