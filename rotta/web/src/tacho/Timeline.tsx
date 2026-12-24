import type { TachoDriver, TachoKind } from '@/api/tacho';
import { useI18n } from '@/i18n/I18n';

/** 24 часа на ред: цветни отрязъци по дейност (UTC, като тахографа); без SVG — div-ове с проценти. */
export const KIND_CLASS: Record<TachoKind, string> = {
  DRIVING: 'bg-amber',
  WORK: 'bg-sky',
  AVAILABLE: 'bg-ok',
  REST: 'bg-road',
  UNKNOWN: 'bg-line-strong',
};
const DAY = 86_400_000;

export const hm = (min: number): string =>
  `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}`;

export function Timeline({ data }: { data: TachoDriver }) {
  const { t, tag } = useI18n();
  return (
    <ul className="flex flex-col gap-2">
      {data.days.map((d) => {
        const start = Date.parse(`${d.date}T00:00:00Z`);
        const segs = data.activities
          .map((a) => ({
            kind: a.kind,
            s: Math.max(Date.parse(a.start), start),
            e: Math.min(Date.parse(a.end), start + DAY),
          }))
          .filter((a) => a.e > a.s);
        return (
          <li key={d.date} className="grid grid-cols-[96px_1fr_72px] items-center gap-3">
            <span className="num text-[13px] text-ink-2">
              {new Date(`${d.date}T12:00:00Z`).toLocaleDateString(tag, {
                weekday: 'short',
                day: '2-digit',
                month: '2-digit',
              })}
            </span>
            <div
              className="relative h-5 overflow-hidden rounded-md border border-line bg-panel"
              role="img"
              aria-label={`${t('tacho.kind.DRIVING')} ${hm(d.driving)}`}
            >
              {segs.map((a) => (
                <span
                  key={a.s}
                  className={`absolute inset-y-0 ${KIND_CLASS[a.kind]}`}
                  style={{
                    left: `${((a.s - start) / DAY) * 100}%`,
                    width: `${((a.e - a.s) / DAY) * 100}%`,
                  }}
                  title={`${t(`tacho.kind.${a.kind}`)} ${new Date(a.s).toISOString().slice(11, 16)}–${new Date(a.e).toISOString().slice(11, 16)} UTC`}
                />
              ))}
            </div>
            <span className="num text-right text-[13px] font-semibold">{hm(d.driving)}</span>
          </li>
        );
      })}
    </ul>
  );
}
