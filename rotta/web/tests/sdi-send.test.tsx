import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addDays, todayIso } from '@/lib/format';
import { mockServer } from './helpers';
import { invoicePage, issued, sdiModules, state, sub } from './sdi-fixture';

/**
 * Sending an issued invoice to SdI (SPEC inv. 106): the confirmation names the key environment, a manually marked
 * invoice needs the explicit "not sent elsewhere" check, the 12-day warning does not block, the outcomes explain
 * what to do, and the manual "sent" mark is locked only while SdI drives the state.
 */
afterEach(() => vi.unstubAllGlobals());

const base = (invoice: object, subs: object[] | object[][], on = true) => ({
  'GET /modules': () => ({ status: 200, json: sdiModules(on) }),
  'GET /sdi': () => ({ status: 200, json: state() }),
  'GET /invoices/i1': () => ({ status: 200, json: { invoice } }),
  'GET /invoices/i1/sdi': Array.isArray(subs[0])
    ? (subs as object[][]).map((s) => () => ({ status: 200, json: { submissions: s } }))
    : () => ({ status: 200, json: { submissions: subs } }),
});

test('module off: the manual help stays and there is no send button', async () => {
  mockServer(base(issued(), [], false));
  invoicePage();
  expect(await screen.findByText(/Senza il modulo SdI Rotta non trasmette/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Invia allo SdI' })).toBeNull();
});

test('sends after a confirmation that names the key environment; the attempt then locks the manual mark', async () => {
  const server = mockServer({
    ...base(issued(), [[], [sub()]]),
    'POST /invoices/i1/sdi': () => ({ status: 202, json: { submission: sub() } }),
  });
  const user = userEvent.setup();
  invoicePage();
  await user.click(await screen.findByRole('button', { name: 'Invia allo SdI' }));
  const dialog = await screen.findByRole('dialog', { name: 'Inviare la fattura allo SdI?' });
  expect(dialog).toHaveTextContent('con la tua chiave di produzione');
  expect(within(dialog).queryByText(/Sono passati più di 12 giorni/)).toBeNull();
  await user.click(within(dialog).getByRole('button', { name: 'Invia allo SdI' }));
  expect(await screen.findByText('In coda')).toBeVisible();
  const post = server.calls.find((c) => c.key === 'POST /invoices/i1/sdi');
  expect(post?.body).toBeUndefined();
  expect(screen.getByRole('checkbox', { name: 'Inviata allo SdI' })).toBeDisabled();
  expect(screen.getByText('Lo stato «inviata» lo dà lo SdI.')).toBeVisible();
});

test('a manually marked invoice is sent only after the explicit "not sent elsewhere" check', async () => {
  const server = mockServer({
    ...base(issued({ sentAt: '2026-12-06T09:30:00Z' }), [[], [sub()]]),
    'POST /invoices/i1/sdi': () => ({ status: 202, json: { submission: sub() } }),
  });
  const user = userEvent.setup();
  invoicePage();
  await user.click(await screen.findByRole('button', { name: 'Invia allo SdI' }));
  const dialog = await screen.findByRole('dialog', { name: 'Inviare la fattura allo SdI?' });
  expect(dialog).toHaveTextContent('lo SdI la scarterebbe come doppia');
  const go = within(dialog).getByRole('button', { name: 'Invia allo SdI' });
  expect(go).toBeDisabled();
  await user.click(
    within(dialog).getByRole('checkbox', {
      name: 'Questa fattura NON è stata trasmessa allo SdI da un altro canale',
    }),
  );
  await user.click(go);
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /invoices/i1/sdi')?.body).toEqual({
      confirmNotAtSdi: true,
    }),
  );
});

test('more than 12 days after the invoice date: the warning shows, sending is still possible', async () => {
  const server = mockServer({
    ...base(issued({ issueDate: addDays(todayIso(), -13) }), []),
    'POST /invoices/i1/sdi': () => ({ status: 202, json: { submission: sub() } }),
  });
  const user = userEvent.setup();
  invoicePage();
  await user.click(await screen.findByRole('button', { name: 'Invia allo SdI' }));
  const dialog = await screen.findByRole('dialog', { name: 'Inviare la fattura allo SdI?' });
  expect(dialog).toHaveTextContent('art. 21, c. 4 DPR 633/1972');
  await user.click(within(dialog).getByRole('button', { name: 'Invia allo SdI' }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'POST /invoices/i1/sdi')).toBe(true),
  );
});

test('a server refusal stays in the dialog in plain words', async () => {
  mockServer({
    ...base(issued(), []),
    'POST /invoices/i1/sdi': () => ({ status: 409, json: { error: 'SDI_FILE_NAME_TAKEN' } }),
  });
  const user = userEvent.setup();
  invoicePage();
  await user.click(await screen.findByRole('button', { name: 'Invia allo SdI' }));
  const dialog = await screen.findByRole('dialog', { name: 'Inviare la fattura allo SdI?' });
  await user.click(within(dialog).getByRole('button', { name: 'Invia allo SdI' }));
  expect(await within(dialog).findByText(/Il nome del file è già usato/)).toBeVisible();
});

test('rejected: the 5-day deadline, the SdI codes and "send again"; the manual mark stays free', async () => {
  mockServer(
    base(issued(), [
      sub({
        status: 'REJECTED',
        identifier: '987654',
        nextAttemptAt: null,
        outcomeAt: '2026-12-03T10:00:00.000Z',
        errors: [{ code: '00305', description: 'IdFiscaleIVA del cessionario non valido' }],
      }),
    ]),
  );
  invoicePage();
  expect(await screen.findByText('Scartata')).toBeVisible();
  expect(screen.getByText(/inviala di nuovo entro il 8 dic 2026/)).toBeVisible();
  expect(screen.getByText('Identificativo SdI 987654')).toBeVisible();
  expect(screen.getByText('00305').closest('li')).toHaveTextContent(
    '00305 IdFiscaleIVA del cessionario non valido',
  );
  expect(screen.getByRole('button', { name: 'Invia di nuovo' })).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Inviata allo SdI' })).toBeEnabled();
});

test('not deliverable: the customer must be told, with the PDF copy one click away', async () => {
  mockServer(base(issued(), [sub({ status: 'NOT_DELIVERABLE', nextAttemptAt: null })]));
  invoicePage();
  expect(await screen.findByText('Non recapitata, ma emessa')).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Comunica al cliente: scarica la copia PDF' }),
  ).toHaveAttribute('href', '/api/v1/invoices/i1/pdf');
  expect(screen.queryByRole('button', { name: 'Invia di nuovo' })).toBeNull();
});

test('a stopped check names the reason and frees the manual mark', async () => {
  mockServer(base(issued(), [sub({ status: 'SENT', nextAttemptAt: null, error: 'KEY' })]));
  invoicePage();
  expect(
    await screen.findByText(
      'L’esito non si legge più (la chiave non è valida o non ha i permessi): controllalo in Invoicetronic.',
    ),
  ).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Inviata allo SdI' })).toBeEnabled();
});
