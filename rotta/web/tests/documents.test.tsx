import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { CompanySettings } from '@/settings/Company';
import type { Me } from '@/api/schemas';
import { gramsToKgInput, parseKgToGrams } from '@/lib/format';
import { emptyStop, toInput, validate } from '@/editor/model';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Company details and consignment-note fields (SPEC inv. 70). */
afterEach(() => vi.unstubAllGlobals());

const profile = {
  name: 'Trasporti Esempio Srl',
  vatNumber: 'IT01234567890',
  legalName: null,
  taxCode: null,
  address: null,
  postalCode: null,
  city: null,
  province: null,
  country: 'IT',
  phone: null,
  email: null,
  pec: null,
  alboNumber: null,
  iban: null,
  reaOffice: null,
  reaNumber: null,
};
const page = (me: Me) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <CompanySettings />
      </SessionProvider>
    </I18nProvider>,
  );

test('admins save the carrier details; empty fields are sent as null', async () => {
  const server = mockServer({
    'GET /company-profile': () => ({ status: 200, json: { profile } }),
    'PUT /company-profile': (b) => ({
      status: 200,
      json: { profile: { ...profile, ...(b as object) } },
    }),
  });
  page({ ...ME, role: 'ADMIN' } as Me);
  await userEvent.type(await screen.findByLabelText('Ragione sociale'), 'Trasporti Esempio S.r.l.');
  await userEvent.type(screen.getByLabelText('Comune'), 'Bologna');
  await userEvent.click(screen.getByRole('button', { name: 'Salva i dati aziendali' }));
  expect(await screen.findByText('Dati aziendali salvati.')).toBeInTheDocument();
  expect(server.calls.find((c) => c.key === 'PUT /company-profile')?.body).toEqual({
    legalName: 'Trasporti Esempio S.r.l.',
    taxCode: null,
    address: null,
    postalCode: null,
    city: 'Bologna',
    province: null,
    country: 'IT',
    phone: null,
    email: null,
    pec: null,
    alboNumber: null,
    iban: null,
    reaOffice: null,
    reaNumber: null,
  });
  expect(screen.getByText('IT01234567890')).toBeInTheDocument();
});

test('managers only read the carrier details', async () => {
  mockServer({ 'GET /company-profile': () => ({ status: 200, json: { profile } }) });
  page(ME as Me);
  expect(await screen.findByLabelText('Ragione sociale')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Salva i dati aziendali' })).toBeNull();
});

test('weight in kg becomes whole grams without floating point', () => {
  expect(parseKgToGrams('8450,5')).toBe(8_450_500);
  expect(parseKgToGrams('0.001')).toBe(1);
  expect(parseKgToGrams('12')).toBe(12_000);
  expect(parseKgToGrams('1,2345')).toBeNull();
  expect(parseKgToGrams('-1')).toBeNull();
  expect(gramsToKgInput(8_450_500)).toBe('8450,5');
  expect(gramsToKgInput(12_000)).toBe('12');
  expect(gramsToKgInput(null)).toBe('');
  const d = { ...emptyStop(), name: 'A', address: 'B', weightKg: 'x' };
  expect(validate(d).weight).toBe(true);
  const ok = toInput({ ...d, weightKg: '1,5', packaging: ' Pallet ' }, '2026-12-02', 1);
  expect(ok.grossWeightGrams).toBe(1500);
  expect(ok.packaging).toBe('Pallet');
  expect(ok.consignorName).toBeNull();
});
