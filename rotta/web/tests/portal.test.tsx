import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { PortalLink } from '@/customers/PortalLink';
import { ImportCsv } from '@/trips/ImportCsv';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Customer portal link and CSV import (SPEC inv. 73–74). */
afterEach(() => vi.unstubAllGlobals());

const wrap = (ui: React.ReactNode) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>{ui}</SessionProvider>
    </I18nProvider>,
  );

test('the portal link is shown once, after creation', async () => {
  mockServer({
    'GET /customers/c1/portal-link': [
      () => ({ status: 200, json: { link: null } }),
      () => ({
        status: 200,
        json: {
          link: {
            createdAt: '2026-12-02T10:00:00Z',
            expiresAt: '2027-12-02T10:00:00Z',
            lastUsedAt: null,
          },
        },
      }),
    ],
    'POST /customers/c1/portal-link': () => ({
      status: 201,
      json: { url: 'https://rotta.carbonstealth.eu/c/abc' },
    }),
  });
  wrap(<PortalLink customer={{ id: 'c1', name: 'Ceramiche' }} onClose={() => undefined} />);
  expect(await screen.findByText('Nessun link attivo.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Crea il link' }));
  expect(await screen.findByLabelText('Link del portale')).toHaveValue(
    'https://rotta.carbonstealth.eu/c/abc',
  );
  expect(screen.getByText(/non verrà mostrato di nuovo/)).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Revoca' })).toBeInTheDocument();
});

test('the CSV is checked first; errors block the import', async () => {
  const server = mockServer({
    'POST /trips/import': () => ({
      status: 200,
      json: {
        dryRun: true,
        trips: 0,
        stops: 0,
        errors: [{ line: 3, field: 'cliente', code: 'CUSTOMER_NOT_FOUND' }],
        preview: [],
      },
    }),
  });
  wrap(<ImportCsv onClose={() => undefined} />);
  const file = new File(['data;consegna_nome;consegna_indirizzo\n'], 'ordini.csv', {
    type: 'text/csv',
  });
  await userEvent.upload(screen.getByLabelText(/File CSV/), file);
  expect(await screen.findByText('Riga 3, cliente: cliente non trovato')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Importa' })).toBeDisabled();
  expect(server.calls.filter((c) => c.key === 'POST /trips/import')).toHaveLength(1);
});
