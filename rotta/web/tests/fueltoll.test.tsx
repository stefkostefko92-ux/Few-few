import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FuelToll } from '@/pages/FuelToll';
import type { Me } from '@/api/schemas';
import { ME, mockServer } from './helpers';
import { wrap } from './fuel-fixture';

/**
 * Fuel cards and tolls (SPEC inv. 103): the module card, the import with the columns and the dry run, the list of
 * imports and the undo. The excise estimate, the master rates and the margin are in `fueltoll-excise.test.tsx`.
 */
afterEach(() => vi.unstubAllGlobals());

const modules = (enabled: boolean) => ({
  contractVersion: '2026-12.6',
  modules: [
    {
      module: 'FUEL_TOLL',
      enabled,
      contractVersion: enabled ? '2026-12.6' : null,
      enabledAt: enabled ? '2026-12-06T09:00:00.000Z' : null,
    },
  ],
});
const csvFile = (text: string) => new File([text], 'carte.csv', { type: 'text/csv' });
const dryRun = (o: object) => ({
  status: 200,
  json: { columns: [], records: 0, duplicates: 0, netCents: 0, ml: 0, errors: [], ...o },
});
const on = {
  'GET /modules': () => ({ status: 200, json: modules(true) }),
  'GET /vehicle-tx': () => ({ status: 200, json: { tx: [], truncated: false } }),
  'GET /vehicle-tx/imports': () => ({ status: 200, json: { imports: [] } }),
};

test('module off: no transactions are read, the owner turns it on with the agreement, password and code', async () => {
  const server = mockServer({
    'GET /modules': () => ({ status: 200, json: modules(false) }),
    'GET /vehicle-tx/imports': () => ({ status: 200, json: { imports: [] } }),
    'POST /modules/FUEL_TOLL/enable': () => ({ status: 200, json: { enabled: true } }),
  });
  const user = userEvent.setup();
  wrap(<FuelToll />, { ...ME, role: 'OWNER' } as Me);
  expect(await screen.findByText(/Rotta non le usa per valutare gli autisti/)).toBeInTheDocument();
  expect(screen.getByText(/Prima di attivarle, informa gli autisti/)).toBeInTheDocument();
  expect(server.calls.some((c) => c.key === 'GET /vehicle-tx')).toBe(false);
  expect(screen.queryByRole('heading', { name: 'Importazioni' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Importa file' })).toBeNull();
  const enable = screen.getByRole('button', { name: 'Attiva carte carburante e pedaggi' });
  expect(enable).toBeDisabled();
  await user.click(screen.getByRole('checkbox'));
  await user.type(screen.getByLabelText('Password'), 'segreta-lunga');
  await user.type(screen.getByLabelText(/TOTP/), '123456');
  await user.click(enable);
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /modules/FUEL_TOLL/enable')?.body).toEqual({
      acceptContractVersion: '2026-12.6',
      password: 'segreta-lunga',
      totpCode: '123456',
    }),
  );
});

test('module off: imports made before stay listed and can still be undone', async () => {
  const server = mockServer({
    'GET /modules': () => ({ status: 200, json: modules(false) }),
    'GET /vehicle-tx/imports': () => ({
      status: 200,
      json: {
        imports: [
          {
            id: 'i9',
            kind: 'FUEL',
            rows: 3,
            duplicates: 0,
            netCents: 4_500,
            createdAt: '2026-11-05T08:00:00.000Z',
          },
        ],
      },
    }),
    'DELETE /vehicle-tx/imports/i9': () => ({ status: 200, json: { ok: true } }),
  });
  const user = userEvent.setup();
  wrap(<FuelToll />);
  expect(await screen.findByRole('heading', { name: 'Importazioni' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Importa file' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Annulla importazione' }));
  const confirm = await screen.findByRole('dialog', { name: 'Annullare l’importazione?' });
  await user.click(within(confirm).getByRole('button', { name: 'Annulla importazione' }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'DELETE /vehicle-tx/imports/i9')).toBe(true),
  );
  expect(server.calls.some((c) => c.key === 'GET /vehicle-tx')).toBe(false);
});

test('module off: a manager reads what it is and that only the owner turns it on', async () => {
  mockServer({
    'GET /modules': () => ({ status: 200, json: modules(false) }),
    'GET /vehicle-tx/imports': () => ({ status: 200, json: { imports: [] } }),
  });
  wrap(<FuelToll />);
  expect(await screen.findByText('Solo il titolare può attivarlo o disattivarlo.')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Attiva carte/ })).toBeNull();
});

test('the month’s transactions: per truck, no driver, only the last 4 digits of the card', async () => {
  const server = mockServer({
    ...on,
    'GET /vehicle-tx': () => ({
      status: 200,
      json: {
        tx: [
          {
            id: 'x1',
            importId: 'i1',
            kind: 'FUEL',
            at: '2026-12-02T07:30:00.000Z',
            day: '2026-12-02',
            ml: 412_500,
            product: 'DIESEL',
            netCents: 61_875,
            vatCents: 13_612,
            country: 'IT',
            station: 'Q8 Fiorano',
            cardLast4: '4321',
            docNumber: 'S-77',
            entry: null,
            exit: null,
            tollClass: null,
            vehicle: { id: 'v1', plate: 'FX123AB' },
          },
        ],
        truncated: true,
      },
    }),
  });
  wrap(<FuelToll />);
  const row = (await screen.findByText('FX123AB')).closest('tr')!;
  expect(row).toHaveTextContent('Gasolio · 412,5 l');
  expect(row).toHaveTextContent('Q8 Fiorano · IT · •••• 4321');
  expect(row).toHaveTextContent('618,75');
  expect(screen.getByText('Mostrate le prime 5000: filtra per tipo.')).toBeInTheDocument();
  const list = server.calls.find((c) => c.key === 'GET /vehicle-tx')!;
  expect(list.search).toMatch(/^\?from=\d{4}-\d{2}-01&to=\d{4}-\d{2}-\d{2}$/);
  await userEvent.click(screen.getByRole('radio', { name: 'Pedaggi' }));
  await vi.waitFor(() =>
    expect(server.calls.filter((c) => c.key === 'GET /vehicle-tx').at(-1)?.search).toMatch(
      /&kind=TOLL$/,
    ),
  );
});

test('import: errors per line block it; a column chosen by hand goes back; then import', async () => {
  const server = mockServer({
    ...on,
    'POST /vehicle-tx/import': [
      () =>
        dryRun({
          columns: [
            { header: 'Data', field: 'data' },
            { header: 'Mezzo', field: null },
            { header: 'Prodotto', field: 'prodotto' },
            { header: 'Litri', field: 'litri' },
            { header: 'Imponibile', field: 'netto' },
          ],
          errors: [
            { line: 0, field: 'targa', code: 'MISSING_COLUMN' },
            { line: 3, field: 'litri', code: 'INVALID' },
          ],
        }),
      () =>
        dryRun({
          columns: [
            { header: 'Data', field: 'data' },
            { header: 'Mezzo', field: 'targa' },
            { header: 'Prodotto', field: 'prodotto' },
            { header: 'Litri', field: 'litri' },
            { header: 'Imponibile', field: 'netto' },
          ],
          records: 2,
          duplicates: 1,
          netCents: 123_450,
          ml: 412_500,
        }),
      () => ({ status: 201, json: { id: 'i1', imported: 2, duplicates: 1 } }),
    ],
  });
  const user = userEvent.setup();
  wrap(<FuelToll />);
  await user.click(await screen.findByRole('button', { name: 'Importa file' }));
  const dialog = await screen.findByRole('dialog', { name: 'Importa rifornimenti o pedaggi' });
  expect(within(dialog).getByText(/restano le ultime 4 cifre/)).toBeInTheDocument();
  await user.upload(
    within(dialog).getByLabelText('File CSV'),
    csvFile('Data;Mezzo;Prodotto;Litri;Imponibile\n02/12/2026;FX123AB;Gasolio;412,5;618,75\n'),
  );
  const alert = await within(dialog).findByRole('alert');
  expect(alert).toHaveTextContent('Targa: colonna mancante');
  expect(alert).toHaveTextContent('Riga 3, Litri: non valido');
  expect(within(dialog).getByRole('button', { name: 'Importa' })).toBeDisabled();
  expect(server.calls.find((c) => c.key === 'POST /vehicle-tx/import')?.search).toBe(
    '?kind=FUEL&dryRun=1',
  );

  await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Campo: Mezzo' }), 'targa');
  expect(
    await within(dialog).findByText(
      'Pronte 2 righe nuove (1234,50 € imponibile, 412,5 l); 1 già importate.',
    ),
  ).toBeInTheDocument();
  const second = server.calls.filter((c) => c.key === 'POST /vehicle-tx/import')[1]!;
  expect(new URLSearchParams(second.search).get('columns')).toBe('data,targa,prodotto,litri,netto');
  expect(new URLSearchParams(second.search).get('dryRun')).toBe('1');

  await user.click(within(dialog).getByRole('button', { name: 'Importa' }));
  expect(await within(dialog).findByText('Importate 2 righe; 1 già presenti.')).toBeInTheDocument();
  const run = server.calls.filter((c) => c.key === 'POST /vehicle-tx/import')[2]!;
  expect(new URLSearchParams(run.search).get('dryRun')).toBeNull();
  expect(within(dialog).getByRole('button', { name: 'Importa' })).toBeDisabled();
});

test('import: a file already imported is said in words; switching the kind checks again as tolls', async () => {
  const server = mockServer({
    ...on,
    'POST /vehicle-tx/import': [
      () => dryRun({ columns: [{ header: 'Data', field: 'data' }], records: 1 }),
      () => dryRun({ columns: [{ header: 'Data', field: 'data' }], records: 1 }),
      () => ({ status: 409, json: { error: 'NOTHING_NEW' } }),
    ],
  });
  const user = userEvent.setup();
  wrap(<FuelToll />);
  await user.click(await screen.findByRole('button', { name: 'Importa file' }));
  const dialog = await screen.findByRole('dialog');
  await user.upload(within(dialog).getByLabelText('File CSV'), csvFile('Data\n02/12/2026\n'));
  await within(dialog).findByText(/Pronta 1 riga nuova/);
  await user.click(within(dialog).getByRole('radio', { name: 'Pedaggi' }));
  await vi.waitFor(() =>
    expect(server.calls.filter((c) => c.key === 'POST /vehicle-tx/import')[1]?.search).toBe(
      '?kind=TOLL&dryRun=1',
    ),
  );
  await user.click(within(dialog).getByRole('button', { name: 'Importa' }));
  expect(
    await within(dialog).findByText('Tutte le righe di questo file sono già importate.'),
  ).toBeInTheDocument();
});

test('an import is undone only after the confirmation', async () => {
  const server = mockServer({
    ...on,
    'GET /vehicle-tx/imports': () => ({
      status: 200,
      json: {
        imports: [
          {
            id: 'i1',
            kind: 'TOLL',
            rows: 14,
            duplicates: 2,
            netCents: 8_420,
            createdAt: '2026-12-05T08:00:00.000Z',
          },
        ],
      },
    }),
    'DELETE /vehicle-tx/imports/i1': () => ({ status: 200, json: { ok: true } }),
  });
  const user = userEvent.setup();
  wrap(<FuelToll />);
  expect(await screen.findByText(/Pedaggi · 14 righe/)).toHaveTextContent('2 già presenti');
  await user.click(screen.getByRole('button', { name: 'Annulla importazione' }));
  const confirm = await screen.findByRole('dialog', { name: 'Annullare l’importazione?' });
  expect(confirm).toHaveTextContent('Le 14 transazioni di questa importazione si cancellano.');
  expect(server.calls.some((c) => c.key.startsWith('DELETE'))).toBe(false);
  await user.click(within(confirm).getByRole('button', { name: 'Annulla importazione' }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'DELETE /vehicle-tx/imports/i1')).toBe(true),
  );
});
