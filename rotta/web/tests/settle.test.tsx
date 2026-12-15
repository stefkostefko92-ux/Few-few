import { afterEach, expect, test, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import { useQuery } from '@tanstack/react-query';
import { I18nProvider } from '@/i18n/I18n';
import { Settle } from '@/ui/Settle';
import { renderWithQuery } from './helpers';

/** Страница от няколко заявки се показва наведнъж, без да бута секциите (SPEC инв. 75, CLS). */
afterEach(() => vi.useRealTimers());

function Slow({ name, wait }: { name: string; wait: Promise<string> }) {
  const q = useQuery({ queryKey: ['settle', name], queryFn: () => wait });
  return <p>{q.data ?? `${name} pending`}</p>;
}

function deferred() {
  let resolve: (v: string) => void = () => undefined;
  const promise = new Promise<string>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const ui = (children: React.ReactNode, maxMs?: number) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <Settle maxMs={maxMs}>{children}</Settle>
    </I18nProvider>,
  );

test('children stay hidden until every first query has answered, then appear together', async () => {
  const a = deferred();
  const b = deferred();
  ui(
    <>
      <Slow name="a" wait={a.promise} />
      <Slow name="b" wait={b.promise} />
    </>,
  );
  expect(screen.getByRole('status')).toHaveTextContent('Caricamento');
  expect(screen.queryByText('a pending')).not.toBeVisible();
  await act(async () => a.resolve('A ready'));
  expect(await screen.findByText('A ready')).not.toBeVisible();
  expect(screen.getByRole('status')).toBeInTheDocument();
  await act(async () => b.resolve('B ready'));
  expect(await screen.findByText('B ready')).toBeVisible();
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByText('A ready')).toBeVisible();
});

test('a slow query does not hold the page beyond the cap', async () => {
  vi.useFakeTimers();
  const never = deferred();
  ui(<Slow name="slow" wait={never.promise} />, 1500);
  expect(screen.getByText('slow pending')).not.toBeVisible();
  await act(async () => {
    vi.advanceTimersByTime(1500);
  });
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByText('slow pending')).toBeVisible();
});

test('nothing to load: shown at once', () => {
  ui(<p>static</p>);
  expect(screen.getByText('static')).toBeVisible();
});
