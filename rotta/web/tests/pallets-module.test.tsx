import { afterEach, expect, test, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pallets } from '@/pages/Pallets';
import type { Me } from '@/api/schemas';
import { ME, mockServer } from './helpers';
import { wrap } from './fuel-fixture';

/** “Buoni pallet” is a module the owner turns on with the agreement (SPEC inv. 100, 102). */
afterEach(() => vi.unstubAllGlobals());

const modules = (enabled: boolean) => ({
  contractVersion: '2026-12.6',
  modules: [
    {
      module: 'PALLET_VOUCHERS',
      enabled,
      contractVersion: enabled ? '2026-12.6' : null,
      enabledAt: enabled ? '2026-12-06T09:00:00.000Z' : null,
    },
  ],
});

test('module off: the owner turns it on with the agreement, password and code; others only read who can', async () => {
  const server = mockServer({
    'GET /modules': () => ({ status: 200, json: modules(false) }),
    'POST /modules/PALLET_VOUCHERS/enable': () => ({ status: 200, json: { enabled: true } }),
  });
  const user = userEvent.setup();
  wrap(<Pallets />, { ...ME, role: 'OWNER' } as Me);
  expect(await screen.findByText(/I buoni pallet registrano i dati/)).toBeInTheDocument();
  expect(server.calls.some((c) => c.key.startsWith('GET /pallets/'))).toBe(false);
  expect(screen.getByRole('link', { name: 'Leggi l’accordo (PDF)' })).toHaveAttribute(
    'href',
    '/legale/accordo-art28-2026-12.6.pdf',
  );
  // Приемането обхваща и условията (т. 8.3): и двата текста са на един клик.
  expect(screen.getByRole('link', { name: 'Leggi le condizioni (PDF)' })).toHaveAttribute(
    'href',
    '/legale/condizioni-abbonamento-2026-12.6.pdf',
  );
  expect(screen.getByText(/delle condizioni e dell’accordo/)).toBeInTheDocument();
  const on = screen.getByRole('button', { name: 'Attiva i buoni pallet' });
  expect(on).toBeDisabled();
  await user.click(screen.getByRole('checkbox'));
  await user.type(screen.getByLabelText('Password'), 'segreta-lunga');
  await user.type(screen.getByLabelText(/TOTP/), '123456');
  await user.click(on);
  await vi.waitFor(() =>
    expect(
      server.calls.find((c) => c.key === 'POST /modules/PALLET_VOUCHERS/enable')?.body,
    ).toEqual({
      acceptContractVersion: '2026-12.6',
      password: 'segreta-lunga',
      totpCode: '123456',
    }),
  );
});

test('module off: a dispatcher sees what it is and that the owner turns it on', async () => {
  mockServer({ 'GET /modules': () => ({ status: 200, json: modules(false) }) });
  wrap(<Pallets />, { ...ME, role: 'DISPATCHER' } as Me);
  expect(await screen.findByText(/I buoni pallet registrano i dati/)).toBeInTheDocument();
  expect(screen.getByText('Solo il titolare può attivarlo o disattivarlo.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Nuovo buono' })).toBeNull();
});
