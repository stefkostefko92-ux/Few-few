import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { ChecklistEditor } from '@/settings/Checklist';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Чеклистът преди тръгване в настройките (SPEC инв. 58). */

afterEach(() => vi.unstubAllGlobals());

const template = {
  template: {
    id: 't1',
    required: false,
    items: [{ id: 'i1', seq: 1, text: 'Pneumatici e luci a posto', critical: true }],
  },
};

const page = (me: Me) => (
  <I18nProvider locale="it">
    <SessionProvider me={me}>
      <ChecklistEditor />
    </SessionProvider>
  </I18nProvider>
);

test('a manager adds a question, makes the check required and saves the whole list', async () => {
  const { calls } = mockServer({
    'GET /checklist': () => ({ status: 200, json: template }),
    'PUT /checklist': () => ({
      status: 200,
      json: {
        template: {
          id: 't2',
          required: true,
          items: [
            { id: 'i2', seq: 1, text: 'Pneumatici e luci a posto', critical: true },
            { id: 'i3', seq: 2, text: 'Documenti a bordo', critical: false },
          ],
        },
      },
    }),
  });
  renderWithQuery(page(ME as Me));
  expect(await screen.findByDisplayValue('Pneumatici e luci a posto')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Aggiungi domanda' }));
  await userEvent.type(screen.getByRole('textbox', { name: 'Domanda 2' }), 'Documenti a bordo');
  await userEvent.click(
    screen.getByRole('checkbox', { name: 'Obbligatorio prima di «Inizia viaggio»' }),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Salva' }));
  expect(await screen.findByText(/Salvato\./)).toBeInTheDocument();
  const put = calls.find((c) => c.key === 'PUT /checklist');
  expect(put?.body).toEqual({
    required: true,
    items: [
      { text: 'Pneumatici e luci a posto', critical: true },
      { text: 'Documenti a bordo', critical: false },
    ],
  });
});

test('a dispatcher reads the questions without editing them', async () => {
  mockServer({ 'GET /checklist': () => ({ status: 200, json: template }) });
  renderWithQuery(page({ ...ME, role: 'DISPATCHER' } as Me));
  expect(await screen.findByText('Pneumatici e luci a posto')).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Salva' })).toBeNull();
});
