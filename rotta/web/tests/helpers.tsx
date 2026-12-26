import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { vi } from 'vitest';

/** Подменен сървър: отговорите по „METHOD /path“; всяка заявка се записва. */
export type Route = (body: unknown) => { status: number; json: unknown };

export function mockServer(routes: Record<string, Route | Route[]>) {
  const calls: { key: string; body: unknown; search: string }[] = [];
  const queues = new Map<string, Route[]>(
    Object.entries(routes).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]),
  );
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const key = `${init?.method ?? 'GET'} ${url.pathname.replace('/api/v1', '')}`;
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ key, body, search: url.search });
    const q = queues.get(key);
    const route = q && (q.length > 1 ? q.shift() : q[0]);
    const out = route ? route(body) : { status: 404, json: { error: 'NOT_FOUND' } };
    return new Response(JSON.stringify(out.json), {
      status: out.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls };
}

export function renderWithQuery(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>), client };
}

export const ME = {
  user: { id: 'u1', name: 'Giulia Bianchi', email: 'giulia@trasporti.it' },
  company: { id: 'c1', name: 'Trasporti Esempio Srl' },
  companies: [{ id: 'c1', name: 'Trasporti Esempio Srl' }],
  role: 'MANAGER',
  platformAdmin: false,
  support: null,
  prefs: { locale: 'it', theme: 'light' },
  invitations: [],
};
