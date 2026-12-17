import type { ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './icons';

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <h1 className="text-[28px] leading-tight font-extrabold tracking-tight">{title}</h1>
      {/* По долния ръб: полетата с етикет (дати, година) и бутоните са на една линия. */}
      {children && <div className="flex flex-wrap items-end gap-2">{children}</div>}
    </div>
  );
}

/**
 * `scrollLabel` — a table that scrolls sideways: it becomes a named region reachable with Tab, so the keyboard
 * can scroll it too (WCAG 2.1.1, axe `scrollable-region-focusable`).
 */
export function Panel({
  children,
  className = '',
  scrollLabel,
}: {
  children: ReactNode;
  className?: string;
  scrollLabel?: string;
}) {
  return (
    <section
      className={`rounded-3xl border border-line bg-panel shadow-panel ${className}`}
      {...(scrollLabel ? { tabIndex: 0, role: 'region', 'aria-label': scrollLabel } : {})}
    >
      {children}
    </section>
  );
}

/** Празен екран: покана за действие, не настроение. */
export function Empty({
  icon,
  text,
  action,
}: {
  icon: IconName;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center text-ink-2">
      <Icon name={icon} size={32} className="text-ink-3" />
      <p>{text}</p>
      {action}
    </div>
  );
}

export function Notice({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'error' | 'ok';
  children: ReactNode;
}) {
  const cls =
    tone === 'error'
      ? 'bg-danger-soft text-danger'
      : tone === 'ok'
        ? 'bg-ok-soft text-ok'
        : 'bg-road text-ink-2';
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-2xl px-4 py-3 text-[14px] ${cls}`}
    >
      {children}
    </p>
  );
}

export function Chip({
  tone,
  children,
}: {
  tone: 'live' | 'ok' | 'danger' | 'muted' | 'sky';
  children: ReactNode;
}) {
  const cls = {
    live: 'bg-amber-soft text-amber',
    ok: 'bg-ok-soft text-ok',
    danger: 'bg-danger-soft text-danger',
    muted: 'bg-road text-ink-2',
    sky: 'bg-road text-sky-ink',
  }[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${cls}`}
    >
      {children}
    </span>
  );
}
