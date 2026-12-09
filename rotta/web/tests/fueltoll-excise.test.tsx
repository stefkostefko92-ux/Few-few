import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExcisePanel } from '@/fueltoll/ExcisePanel';
import { ExciseRates } from '@/master/ExciseRates';
import type { Me } from '@/api/schemas';
import { ME, mockServer } from './helpers';
import { wrap } from './fuel-fixture';

/**
 * Fuel cards and tolls around the module (SPEC inv. 103): the excise estimate with its reasons and the ADM amounts
 * in the master panel. The margin and the Euro class of the truck are in `fueltoll-margin.test.tsx`.
 */
afterEach(() => vi.unstubAllGlobals());

const NOTICE =
  'Stima indicativa (art. 24-ter TUA): non è una dichiarazione né un consiglio fiscale.';
const row = (o: object) => ({
  vehicleId: 'v1',
  plate: 'FX123AB',
  massKg: 44_000,
  euroClass: 'EURO6',
  dieselMl: 0,
  unknownCountryMl: 0,
  hvoMl: 0,
  foreignMl: 0,
  otherMl: 0,
  km: null,
  cappedMl: null,
  periods: [],
  estimateCents: null,
  reasons: [],
  ...o,
});

test('excise: the notice, the indicative deadline, the estimate, why a truck is not counted and the CSV', async () => {
  const server = mockServer({
    'GET /excise/estimate': () => ({
      status: 200,
      json: {
        from: '2026-10-01',
        to: '2026-12-31',
        deadline: '2027-02-01',
        notice: NOTICE,
        rows: [
          row({
            dieselMl: 1_200_000,
            km: 4_000,
            cappedMl: 1_200_000,
            estimateCents: 25_702,
            unknownCountryMl: 50_000,
            hvoMl: 30_000,
          }),
          row({
            vehicleId: 'v2',
            plate: 'GG456CD',
            massKg: null,
            euroClass: 'EURO4',
            dieselMl: 300_000,
            reasons: ['MASS_UNKNOWN', 'EURO_EXCLUDED', 'KM_UNKNOWN'],
          }),
        ],
        totals: { vehicles: 2, estimateCents: 25_702 },
      },
    }),
  });
  wrap(<ExcisePanel />);
  // Текстът на езика на потребителя, не копието на сървъра (то е за CSV и за клиентите на API).
  const note = screen.getByRole('note');
  expect(note).toHaveTextContent(
    'per la compensazione solo tramite E.D.I. dal 1° ottobre 2026 — con i dati delle fatture elettroniche dei fornitori, che devono riportare la targa del mezzo.',
  );
  expect(note).not.toHaveTextContent('tracciabilità');
  expect(
    await screen.findByText(
      /^Termine indicativo per il trimestre: .*1.*2027\. La data esatta è nella nota informativa dell’ADM\.$/,
    ),
  ).toBeVisible();
  expect(
    screen.getByText(
      'Km stimati dalle letture dei viaggi; il dato da dichiarare è la differenza del contachilometri tra fine e inizio trimestre.',
    ),
  ).toBeVisible();
  const ok = screen.getByText('FX123AB').closest('tr')!;
  expect(ok).toHaveTextContent('Euro VI');
  expect(ok).toHaveTextContent('1200');
  expect(ok).toHaveTextContent('257,02');
  expect(ok).toHaveTextContent('di cui 50 l senza paese, contati come in Italia: verifica');
  expect(ok).toHaveTextContent(
    '30 l HVO: rimborsabili, ma l’importo dipende dalle informazioni del fornitore; non inclusi nella stima',
  );
  const out = screen.getByText('GG456CD').closest('tr')!;
  expect(within(out).getByText('Massa del mezzo non indicata')).toHaveClass('text-danger');
  expect(out).toHaveTextContent('Euro IV o inferiore: escluso');
  expect(out).toHaveTextContent('Mancano le letture del contachilometri nei viaggi');
  // Без сума: тире, не 0,00 — „не може да се смята“ не е „нищо“.
  expect(out.querySelectorAll('td')[5]).toHaveTextContent('—');
  expect(screen.getByText('Totale (2 mezzi)').closest('tr')).toHaveTextContent('257,02');
  const year = screen.getByLabelText('Anno') as HTMLSelectElement;
  expect(year.options[0]?.value).toBe('2026');
  await userEvent.selectOptions(screen.getByLabelText('Trimestre'), '1');
  await vi.waitFor(() => expect(server.calls.at(-1)?.search).toMatch(/^\?year=\d{4}&quarter=1$/));
  expect(screen.getByRole('link', { name: 'Scarica CSV' }).getAttribute('href')).toMatch(
    /^\/api\/v1\/excise\/estimate\?year=\d{4}&quarter=1&format=csv$/,
  );
});

test('excise: an empty quarter says so; the notice is there before the data', async () => {
  mockServer({
    'GET /excise/estimate': () => ({
      status: 200,
      json: {
        from: '2026-10-01',
        to: '2026-12-31',
        deadline: '2027-01-31',
        notice: NOTICE,
        rows: [],
        totals: { vehicles: 0, estimateCents: 0 },
      },
    }),
  });
  wrap(<ExcisePanel />);
  expect(screen.getByRole('note')).toHaveTextContent('non è una dichiarazione');
  expect(await screen.findByText('Nessun rifornimento di gasolio nel trimestre.')).toBeVisible();
});

test('master: ADM amounts per 1000 litres, checked before the password; an overlap is said in words', async () => {
  const server = mockServer({
    'GET /master/excise-rates': () => ({
      status: 200,
      json: {
        items: [
          {
            id: 'r1',
            fromDate: '2026-10-01',
            toDate: '2026-12-31',
            centsPer1000L: 21_418,
            admProtocol: '123456/RU',
            publishedOn: '2026-10-02',
            sourceUrl: 'https://www.adm.gov.it/',
          },
        ],
      },
    }),
    'POST /master/excise-rates': [
      () => ({ status: 409, json: { error: 'RATE_OVERLAP' } }),
      (b) => ({ status: 201, json: { item: { id: 'r2', ...(b as object) } } }),
    ],
    'DELETE /master/excise-rates/r1': () => ({ status: 200, json: { ok: true } }),
  });
  const user = userEvent.setup();
  wrap(<ExciseRates />, { ...ME, platformAdmin: true } as Me);
  expect(await screen.findByText('214,18 €')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /123456\/RU/ })).toHaveAttribute(
    'rel',
    'noopener noreferrer',
  );

  await user.type(screen.getByLabelText('Dal'), '2027-01-01');
  await user.type(screen.getByLabelText('Al'), '2026-12-01');
  await user.type(screen.getByLabelText(/Rimborso per 1000 litri/), '1000,01');
  await user.type(screen.getByLabelText(/Indirizzo della nota/), 'http://www.adm.gov.it/');
  await user.click(screen.getByRole('button', { name: 'Salva' }));
  expect(screen.getByText('La fine è prima dell’inizio.')).toBeInTheDocument();
  expect(screen.getByText('Importo da 0,01 a 1000 €.')).toBeInTheDocument();
  expect(screen.getByText('Indica il protocollo.')).toBeInTheDocument();
  expect(screen.getByText('Serve un indirizzo che inizia con https://.')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();

  await user.clear(screen.getByLabelText('Al'));
  await user.type(screen.getByLabelText('Al'), '2027-03-31');
  await user.clear(screen.getByLabelText(/Rimborso per 1000 litri/));
  await user.type(screen.getByLabelText(/Rimborso per 1000 litri/), '214,18');
  await user.type(screen.getByLabelText('Protocollo ADM'), ' 9999/RU ');
  await user.clear(screen.getByLabelText(/Indirizzo della nota/));
  await user.type(screen.getByLabelText(/Indirizzo della nota/), 'https://www.adm.gov.it/n');
  const reauth = async (code: string) => {
    await user.click(screen.getByRole('button', { name: 'Salva' }));
    const d = await screen.findByRole('dialog', { name: 'Conferma con password e codice' });
    await user.type(within(d).getByLabelText('Password attuale'), 'pw');
    await user.type(within(d).getByLabelText('Codice'), code);
    await user.click(within(d).getByRole('button', { name: /Conferma/ }));
  };
  await reauth('123456');
  expect(await screen.findByText('Il periodo si sovrappone a uno già inserito.')).toBeVisible();
  await reauth('654321');
  expect(await screen.findByText('Salvato.')).toBeVisible();
  const posts = server.calls.filter((c) => c.key === 'POST /master/excise-rates');
  expect(posts[1]?.body).toEqual({
    fromDate: '2027-01-01',
    toDate: '2027-03-31',
    centsPer1000L: 21_418,
    admProtocol: '9999/RU',
    publishedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    sourceUrl: 'https://www.adm.gov.it/n',
    password: 'pw',
    totpCode: '654321',
  });

  await user.click(screen.getByRole('button', { name: 'Elimina' }));
  const confirm = await screen.findByRole('dialog', { name: 'Elimina' });
  expect(confirm).toHaveTextContent('Le stime di quel periodo tornano senza importo.');
  await user.click(within(confirm).getByRole('button', { name: 'Elimina' }));
  const again = await screen.findByRole('dialog', { name: 'Conferma con password e codice' });
  await user.type(within(again).getByLabelText('Password attuale'), 'pw');
  await user.type(within(again).getByLabelText('Codice'), '111222');
  await user.click(within(again).getByRole('button', { name: /Conferma/ }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'DELETE /master/excise-rates/r1')?.body).toEqual({
      password: 'pw',
      totpCode: '111222',
    }),
  );
});
