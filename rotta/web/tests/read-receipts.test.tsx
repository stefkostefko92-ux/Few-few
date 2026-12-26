import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import type { Me } from '@/api/schemas';
import { I18nProvider } from '@/i18n/I18n';
import { todayIso } from '@/lib/format';
import { ReadReceipts } from '@/settings/ReadReceipts';
import { ME, mockServer, renderWithQuery } from './helpers';

/** „Letta“ на фирмата (SPEC инв. 86): изключена по подразбиране, включва я само OWNER. */

afterEach(() => vi.unstubAllGlobals());

const off = { enabled: false, noticeDate: null, since: null };
const on = { enabled: true, noticeDate: '2026-12-01', since: '2026-12-03T10:00:00.000Z' };

const show = (role: string) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={{ ...(ME as Me), role } as Me}>
        <ReadReceipts />
      </SessionProvider>
    </I18nProvider>,
  );

test('off by default; the owner turns it on with the notice date, password and code', async () => {
  const { calls } = mockServer({
    'GET /read-receipts': () => ({ status: 200, json: { readReceipts: off } }),
    'PUT /read-receipts': () => ({ status: 200, json: { readReceipts: on } }),
  });
  const user = userEvent.setup();
  show('OWNER');
  expect(await screen.findByText(/Disattivata/)).toBeInTheDocument();
  expect(screen.getByText(/Non si salva l'ora/)).toBeInTheDocument();
  await user.click(screen.getByRole('checkbox', { name: 'Attiva la conferma di lettura' }));
  await user.type(
    screen.getByLabelText("Data di consegna dell'informativa agli autisti"),
    '2026-12-01',
  );
  await user.type(screen.getByLabelText('Password attuale'), 'la-mia-password');
  await user.type(screen.getByLabelText('Codice'), '123456');
  await user.click(screen.getByRole('button', { name: 'Salva' }));
  expect(
    await screen.findByText(/Attiva\. Informativa consegnata agli autisti il/),
  ).toBeInTheDocument();
  expect(calls.find((c) => c.key === 'PUT /read-receipts')?.body).toEqual({
    enabled: true,
    noticeDate: '2026-12-01',
    password: 'la-mia-password',
    totpCode: '123456',
  });
});

test('turning it off warns that the saved reads are deleted and sends no date', async () => {
  const { calls } = mockServer({
    'GET /read-receipts': () => ({ status: 200, json: { readReceipts: on } }),
    'PUT /read-receipts': () => ({ status: 200, json: { readReceipts: off } }),
  });
  const user = userEvent.setup();
  show('OWNER');
  await user.click(await screen.findByRole('checkbox', { name: 'Attiva la conferma di lettura' }));
  expect(screen.getByText(/si cancellano tutte le conferme/)).toBeInTheDocument();
  expect(screen.queryByLabelText("Data di consegna dell'informativa agli autisti")).toBeNull();
  await user.type(screen.getByLabelText('Password attuale'), 'la-mia-password');
  await user.type(screen.getByLabelText('Codice'), '654321');
  await user.click(screen.getByRole('button', { name: 'Salva' }));
  expect(await screen.findByText(/Disattivata/)).toBeInTheDocument();
  expect(calls.find((c) => c.key === 'PUT /read-receipts')?.body).toEqual({
    enabled: false,
    password: 'la-mia-password',
    totpCode: '654321',
  });
});

test('a wrong code is said in words; the notice date cannot go past today', async () => {
  mockServer({
    'GET /read-receipts': () => ({ status: 200, json: { readReceipts: off } }),
    'PUT /read-receipts': () => ({ status: 401, json: { error: 'REAUTH_FAILED' } }),
  });
  const user = userEvent.setup();
  show('OWNER');
  await user.click(await screen.findByRole('checkbox', { name: 'Attiva la conferma di lettura' }));
  const date = screen.getByLabelText("Data di consegna dell'informativa agli autisti");
  expect(date).toHaveAttribute('max', todayIso());
  await user.type(date, '2026-12-01');
  await user.type(screen.getByLabelText('Password attuale'), 'x');
  await user.type(screen.getByLabelText('Codice'), '111111');
  await user.click(screen.getByRole('button', { name: 'Salva' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Password o codice di verifica non corretti.',
  );
});

test('a manager sees whether it is on but cannot change it', async () => {
  mockServer({ 'GET /read-receipts': () => ({ status: 200, json: { readReceipts: on } }) });
  show('MANAGER');
  expect(
    await screen.findByText(/Attiva\. Informativa consegnata agli autisti il/),
  ).toBeInTheDocument();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.getByText('La cambia solo il titolare (OWNER).')).toBeInTheDocument();
});
