import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { BrandSettings } from '@/settings/Brand';
import { BrandMark } from '@/ui/BrandMark';
import { contrast, initials, inkOn } from '@/lib/contrast';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Логото и цветът на фирмата (SPEC инв. 62). */

afterEach(() => vi.unstubAllGlobals());

const wrap = (me: Me, ui: React.ReactNode) => (
  <I18nProvider locale="it">
    <SessionProvider me={me}>{ui}</SessionProvider>
  </I18nProvider>
);
const brand = (over: object = {}) => ({
  brand: { name: 'Trasporti Esempio Srl', color: null, logo: null, ...over },
});

test('the letters on any brand colour are white or black, whichever reads better — always 4.5:1 or more', () => {
  expect(inkOn('#FFD400')).toBe('#000000');
  expect(inkOn('#1A5FB4')).toBe('#FFFFFF');
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  for (let r = 0; r < 256; r += 17) {
    for (let g = 0; g < 256; g += 17) {
      for (let b = 0; b < 256; b += 17) {
        const c = `#${hex(r)}${hex(g)}${hex(b)}`.toUpperCase();
        expect(contrast(c, inkOn(c)), c).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
  expect(initials('Trasporti Rossi S.r.l.')).toBe('TR');
  expect(initials('Autolinee — Bianchi')).toBe('AB');
});

test('without a logo the mark shows the initials on the brand colour; with one, the image', () => {
  const { rerender } = renderWithQuery(
    <BrandMark brand={{ name: 'Trasporti Esempio Srl', color: '#1A5FB4', logo: null }} />,
  );
  const mark = screen.getByTestId('brand-initials');
  expect(mark).toHaveTextContent('TE');
  expect(mark).toHaveStyle({ color: '#FFFFFF' });
  rerender(
    <BrandMark
      alt="Logo"
      brand={{
        name: 'Trasporti Esempio Srl',
        color: null,
        logo: { sha256: 'ab'.repeat(32), updatedAt: '2026-12-02T10:00:00.000Z' },
      }}
    />,
  );
  expect(screen.getByRole('img', { name: 'Logo' })).toHaveAttribute(
    'src',
    '/api/v1/brand/logo?v=abababababababab',
  );
});

test('an admin saves the colour in capitals; a wrong file says why', async () => {
  const server = mockServer({
    'GET /brand': () => ({ status: 200, json: brand() }),
    'PUT /brand': (body) => ({
      status: 200,
      json: brand({ color: (body as { color: string }).color }),
    }),
    'PUT /brand/logo': () => ({ status: 415, json: { error: 'UNSUPPORTED_MEDIA' } }),
  });
  renderWithQuery(wrap({ ...(ME as Me), role: 'ADMIN' }, <BrandSettings />));
  const hex = await screen.findByRole('textbox', { name: 'Colore in esadecimale' });
  await userEvent.clear(hex);
  await userEvent.type(hex, '#1a5fb4');
  await userEvent.click(screen.getByRole('button', { name: /Salva il colore/ }));
  expect(server.calls.find((c) => c.key === 'PUT /brand')?.body).toEqual({ color: '#1A5FB4' });
  expect(await screen.findByRole('button', { name: /Togli il colore/ })).toBeInTheDocument();

  const file = new File(['%PDF'], 'logo.pdf', { type: 'image/png' });
  await userEvent.upload(screen.getByLabelText('Logo'), file);
  expect(await screen.findByText('Solo PNG, JPEG o WebP.')).toBeInTheDocument();
});

test('below admin the brand is shown, not changed', async () => {
  mockServer({ 'GET /brand': () => ({ status: 200, json: brand({ color: '#FFD400' }) }) });
  renderWithQuery(wrap(ME as Me, <BrandSettings />));
  expect(await screen.findByText('Lo cambia un amministratore.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Salva il colore/ })).not.toBeInTheDocument();
  expect(screen.getByTestId('brand-initials')).toHaveStyle({ color: '#000000' });
});
