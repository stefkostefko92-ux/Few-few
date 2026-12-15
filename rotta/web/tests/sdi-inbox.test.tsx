import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockServer } from './helpers';
import { SUPPORT, inboxPage, received, sdiModules } from './sdi-fixture';

/**
 * Received invoices (SPEC inv. 106): the list data only, the file downloaded from Invoicetronic after a
 * confirmation and never kept; platform support sees the list but does not download.
 */
beforeEach(() => {
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

const base = (list: object[] | object[][], on = true) => ({
  'GET /modules': () => ({ status: 200, json: sdiModules(on) }),
  'GET /sdi/inbox': Array.isArray(list[0])
    ? (list as object[][]).map((l) => () => ({ status: 200, json: { invoices: l } }))
    : () => ({ status: 200, json: { invoices: list } }),
});

test('lists supplier, VAT number, documents and date; the file is downloaded after a confirmation', async () => {
  const server = mockServer({
    ...base([[received()], [received({ downloadedAt: '2026-12-06T10:00:00.000Z' })]]),
    'GET /sdi/inbox/r1/xml': () => ({ status: 200, json: {} }),
  });
  const user = userEvent.setup();
  inboxPage();
  expect(await screen.findByRole('heading', { level: 1, name: 'Fatture ricevute' })).toBeVisible();
  const item = (await screen.findByText('Gasolio Nord Srl')).closest('li')!;
  expect(item).toHaveTextContent('IT07654321098');
  expect(item).toHaveTextContent('n. A-17 del 1 dic 2026');
  expect(item).toHaveTextContent('Ricevuta il 2 dic 2026');
  await user.click(within(item).getByRole('button', { name: 'Scarica il file' }));
  const dialog = await screen.findByRole('dialog', { name: 'Scaricare il file?' });
  expect(dialog).toHaveTextContent('Rotta non lo conserva');
  await user.click(within(dialog).getByRole('button', { name: 'Scarica il file' }));
  await vi.waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
  expect(server.calls.some((c) => c.key === 'GET /sdi/inbox/r1/xml')).toBe(true);
  expect(await screen.findByText('Scaricata il 6 dic 2026')).toBeVisible();
});

test('a subcontractor is marked by VAT number; test files are marked', async () => {
  mockServer(base([received({ carrierId: 'k1', mode: 'TEST' })]));
  inboxPage();
  const item = (await screen.findByText('Gasolio Nord Srl')).closest('li')!;
  expect(within(item).getByText('Subvettore')).toBeVisible();
  expect(within(item).getByText('Prova')).toBeVisible();
});

test('platform support sees the list but no download', async () => {
  mockServer(base([received()]));
  inboxPage(SUPPORT);
  expect(await screen.findByText('Gasolio Nord Srl')).toBeVisible();
  expect(
    screen.getByText('Il supporto della piattaforma non scarica i file delle fatture ricevute.'),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Scarica il file' })).toBeNull();
});

test('module off: the stored list stays readable, downloading is not offered', async () => {
  mockServer(base([received()], false));
  inboxPage();
  expect(await screen.findByText('Gasolio Nord Srl')).toBeVisible();
  expect(screen.getByText(/Le fatture elettroniche SdI non sono attive/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Scarica il file' })).toBeNull();
});

test('empty list invites nothing more than an explanation', async () => {
  mockServer(base([]));
  inboxPage();
  expect(await screen.findByText('Nessuna fattura ricevuta.')).toBeVisible();
});
