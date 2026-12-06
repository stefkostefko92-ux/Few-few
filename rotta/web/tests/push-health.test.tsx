import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Integrations } from '@/master/Integrations';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Диагностиката на push в мастър панела (SPEC инв. 63, 87): броеве и код на грешката, без идентификатори. */

afterEach(() => vi.unstubAllGlobals());

const MASTER = { ...ME, company: null, companies: [], role: null, platformAdmin: true } as Me;
const none = { source: 'none', value: null, secretSet: false, updatedAt: null, updatedBy: null };
const firebase = {
  source: 'panel',
  value: { projectId: 'rotta-prod', appId: '1:1:android:1', apiKey: 'AIza-public', senderId: '1' },
  secretSet: true,
  updatedAt: '2026-12-02T10:00:00.000Z',
  updatedBy: 'Stefan',
};
const settings = { settings: { smtp: none, opencage: none, osrm: none, firebase, vertex: none } };
const health = (over: Record<string, unknown> = {}) => ({
  enabled: true,
  appConfigured: true,
  devices: { active: 12, withPush: 11, okLast24h: 9 },
  lastError: null,
  ...over,
});

async function firebaseCard(): Promise<HTMLElement> {
  const h = await screen.findByRole('heading', { name: 'Notifiche · Firebase' });
  return h.closest('section') as HTMLElement;
}

const render = () =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={MASTER}>
        <Integrations />
      </SessionProvider>
    </I18nProvider>,
  );

test('the Firebase card shows how many phones get the signal', async () => {
  mockServer({
    'GET /master/settings': () => ({ status: 200, json: settings }),
    'GET /master/settings/firebase/health': () => ({ status: 200, json: health() }),
  });
  render();
  const card = await firebaseCard();
  const box = await within(card).findByRole('region', { name: 'Stato delle notifiche' });
  expect(within(box).getByText('Telefoni attivi')).toBeInTheDocument();
  expect(within(box).getByText('12')).toBeInTheDocument();
  expect(within(box).getByText('Registrati per le notifiche')).toBeInTheDocument();
  expect(within(box).getByText('11')).toBeInTheDocument();
  expect(within(box).getByText('Raggiunti nelle ultime 24 ore')).toBeInTheDocument();
  expect(within(box).getByText('9')).toBeInTheDocument();
  expect(within(box).queryByRole('alert')).not.toBeInTheDocument();
});

test('without Firebase or without the app data it says why phones are not woken', async () => {
  mockServer({
    'GET /master/settings': () => ({ status: 200, json: settings }),
    'GET /master/settings/firebase/health': [
      () => ({ status: 200, json: health({ enabled: false, appConfigured: false }) }),
      () => ({ status: 200, json: health({ appConfigured: false }) }),
    ],
  });
  render();
  const card = await firebaseCard();
  expect(await within(card).findByText(/Firebase non è configurato/)).toBeInTheDocument();
  await userEvent.click(within(card).getByRole('button', { name: /Aggiorna/ }));
  expect(await within(card).findByText(/Mancano i dati dell'app/)).toBeInTheDocument();
});

test('the last error is explained in words, with its code and time', async () => {
  mockServer({
    'GET /master/settings': () => ({ status: 200, json: settings }),
    'GET /master/settings/firebase/health': [
      () => ({
        status: 200,
        json: health({ lastError: { code: 'THIRD_PARTY_AUTH_ERROR', at: '2026-12-03T08:15:00Z' } }),
      }),
      () => ({
        status: 200,
        json: health({ lastError: { code: 'SOMETHING_NEW', at: '2026-12-03T08:15:00Z' } }),
      }),
    ],
  });
  render();
  const card = await firebaseCard();
  expect(
    await within(card).findByText(/Google ha rifiutato il service account/),
  ).toBeInTheDocument();
  expect(within(card).getByText(/THIRD_PARTY_AUTH_ERROR/)).toBeInTheDocument();
  await userEvent.click(within(card).getByRole('button', { name: /Aggiorna/ }));
  expect(await within(card).findByText(/SOMETHING_NEW/)).toBeInTheDocument();
});

test('a failed health request does not break the card', async () => {
  mockServer({ 'GET /master/settings': () => ({ status: 200, json: settings }) });
  render();
  const card = await firebaseCard();
  expect(within(card).getByRole('button', { name: /Salva/ })).toBeInTheDocument();
  expect(
    await within(card).findByText('Stato delle notifiche non disponibile.'),
  ).toBeInTheDocument();
});
