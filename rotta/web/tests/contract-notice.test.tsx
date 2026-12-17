import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '@/i18n/I18n';
import { ContractNoticePanel } from '@/master/ContractNotice';
import { addDays, todayIso } from '@/lib/format';
import { mockServer, renderWithQuery } from './helpers';

/**
 * Contract change notice in the master panel (SPEC inv. 110, art. 8.2): the version comes from the code, the
 * date is at least 30 days ahead, the email text is shown before sending, failed rows can be sent again.
 */
afterEach(() => vi.unstubAllGlobals());

const CHANGES = {
  it: ['Nuove funzioni facoltative (art. 8.3).', 'Nuovo sub-responsabile (art. 6).'],
  en: ['New optional features (art. 8.3).', 'New sub-processor (art. 6).'],
  bg: ['Нови функции по избор (т. 8.3).', 'Нов подизпълнител (чл. 6).'],
};
const NOTICE = {
  id: 'n1',
  version: '2026-12.6',
  previousVersion: '2026-12.5',
  effectiveOn: '2027-01-15',
  createdAt: '2026-12-06T10:00:00.000Z',
  counts: { sent: 12, pending: 0, failed: 2 },
  failed: [
    { companyName: 'Trasporti Senza Titolare', email: null, error: 'NO_OWNER' },
    { companyName: 'Autotrasporti Neri', email: 'neri@example.invalid', error: 'SEND_FAILED' },
  ],
  later: [],
};
const list = (notices: object[]) => ({
  status: 200,
  json: { contractVersion: '2026-12.6', changes: CHANGES, minDays: 30, notices },
});
const render = () =>
  renderWithQuery(
    <I18nProvider locale="it">
      <ContractNoticePanel />
    </I18nProvider>,
  );
const confirm = async (code: string) => {
  const dialog = await screen.findByRole('dialog', { name: 'Conferma con password e codice' });
  await userEvent.type(within(dialog).getByLabelText('Password attuale'), 'pw-master');
  await userEvent.type(within(dialog).getByLabelText('Codice'), code);
  await userEvent.click(within(dialog).getByRole('button', { name: /Conferma/ }));
  return dialog;
};

test('110: the master sees the email text and sends the notice with a date 30 days ahead', async () => {
  const server = mockServer({
    'GET /master/contract-notices': [
      () => list([]),
      () => list([{ ...NOTICE, counts: { sent: 0, pending: 14, failed: 0 }, failed: [] }]),
    ],
    'POST /master/contract-notices': () => ({ status: 201, json: { notice: { id: 'n1' } } }),
  });
  render();
  expect(await screen.findByText('Versione nel codice: 2026-12.6')).toBeVisible();
  expect(screen.getByText('Nuovo sub-responsabile (art. 6).')).toBeVisible();
  const date = screen.getByLabelText('Efficace dal');
  const min = addDays(todayIso(), 30);
  expect(date).toHaveValue(min);
  expect(date).toHaveAttribute('min', min);
  await userEvent.click(screen.getByRole('button', { name: 'Invia l’avviso' }));
  await confirm('123456');
  expect(
    await screen.findByText('Avviso inviato: le email partono in pochi minuti.'),
  ).toBeVisible();
  expect(server.calls.find((c) => c.key === 'POST /master/contract-notices')?.body).toEqual({
    effectiveOn: min,
    password: 'pw-master',
    totpCode: '123456',
  });
  expect(
    await screen.findByText('Per la versione 2026-12.6 l’avviso è già stato inviato.'),
  ).toBeVisible();
});

test('110: a date too soon is explained; a wrong code keeps the dialog open', async () => {
  mockServer({
    'GET /master/contract-notices': () => list([]),
    'POST /master/contract-notices': [
      () => ({ status: 401, json: { error: 'REAUTH_FAILED' } }),
      () => ({ status: 400, json: { error: 'NOTICE_TOO_SOON' } }),
    ],
  });
  render();
  await userEvent.click(await screen.findByRole('button', { name: 'Invia l’avviso' }));
  const dialog = await confirm('000000');
  expect(await within(dialog).findByText('Password o codice non corretti.')).toBeVisible();
  await userEvent.clear(within(dialog).getByLabelText('Codice'));
  await userEvent.type(within(dialog).getByLabelText('Codice'), '654321');
  await userEvent.click(within(dialog).getByRole('button', { name: /Conferma/ }));
  expect(await screen.findByText('La data deve essere almeno 30 giorni da oggi.')).toBeVisible();
});

test('110: the sent notice lists what did not leave and sends it again', async () => {
  const server = mockServer({
    'GET /master/contract-notices': () => list([NOTICE]),
    'POST /master/contract-notices/n1/resend': () => ({ status: 202, json: { ok: true } }),
  });
  render();
  expect(await screen.findByText('Versione 2026-12.6, efficace dal 15 gennaio 2027')).toBeVisible();
  expect(screen.getByText('Inviate: 12 · in attesa: 0 · non inviate: 2')).toBeVisible();
  expect(screen.getByText(/Trasporti Senza Titolare: nessun titolare attivo/)).toBeVisible();
  expect(screen.getByText(/neri@example\.invalid: invio non riuscito/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Invia l’avviso' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Invia di nuovo' }));
  await confirm('123456');
  expect(await screen.findByText(/Nuovo tentativo in corso/)).toBeVisible();
  expect(server.calls.some((c) => c.key === 'POST /master/contract-notices/n1/resend')).toBe(true);
});

test('110: a mail sent late shows its own, later date', async () => {
  mockServer({
    'GET /master/contract-notices': () =>
      list([
        {
          ...NOTICE,
          failed: [],
          later: [
            {
              companyName: 'Autotrasporti Neri',
              email: 'neri@example.invalid',
              effectiveOn: '2027-01-25',
            },
          ],
        },
      ]),
  });
  render();
  expect(
    await screen.findByText(
      'Inviate in ritardo: per loro la nuova versione vale da una data successiva',
    ),
  ).toBeVisible();
  expect(
    screen.getByText('Autotrasporti Neri — neri@example.invalid: dal 25 gennaio 2027'),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Invia di nuovo' })).toBeNull();
});
