import type { TrackSegment } from '@/api/map';
import { useI18n } from '@/i18n/I18n';
import { TRACK_COLOR } from './features';

/**
 * Легендата на пътя (SPEC инв. 83): плътната линия е пътят по улиците (оценка), пунктирът — права между две
 * проби, точката — записана проба. Видът линия е в легендата само ако го има на картата. Образците са CSS, не SVG.
 */
export function TrackLegend({ segments }: { segments: TrackSegment[] }) {
  const { t } = useI18n();
  const road = segments.some((s) => s.kind === 'road');
  const straight = segments.some((s) => s.kind === 'straight');
  const line = (style: 'solid' | 'dashed') => (
    <span
      aria-hidden
      className="inline-block w-7 shrink-0"
      style={{ borderTop: `3px ${style} ${TRACK_COLOR}` }}
    />
  );
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-2">
      {road && (
        <li className="flex items-center gap-2">
          {line('solid')}
          {t('track.legend.road')}
        </li>
      )}
      {straight && (
        <li className="flex items-center gap-2">
          {line('dashed')}
          {t('track.legend.straight')}
        </li>
      )}
      <li className="flex items-center gap-2">
        <span
          aria-hidden
          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ background: TRACK_COLOR }}
        />
        {t('track.legend.point')}
      </li>
    </ul>
  );
}
