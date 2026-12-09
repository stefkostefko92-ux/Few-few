import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '@/api/client';
import { useReports, useTakeReport } from '@/api/driverReports';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { notifyDesktop, playAlert, useSoundLeader } from '@/lib/alertSound';
import { onReportSignal } from '@/lib/reportSignals';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Page';
import { ReportBody } from './ReportBody';

/**
 * Изскачащият прозорец за DISPATCHER и нагоре (SPEC инв. 81): новите сигнали, дошли по потока на живо, докато
 * са отворени. Поет сигнал (от когото и да е) изчезва, щом списъкът се прочете наново. Звъни веднъж — само разделът
 * с заключването — и само ако потребителят не е спрял звука.
 */
const SHOWN = 3;

export function ReportAlerts() {
  const { t } = useI18n();
  const me = useSession();
  const enabled = Boolean(me.company) && !me.support && can(me, 'DISPATCHER');
  const isLeader = useSoundLeader(enabled);
  const open = useReports('open', enabled);
  const take = useTakeReport();
  const [arrived, setArrived] = useState<string[]>([]);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const announced = useRef(new Set<string>());
  const [failed, setFailed] = useState<string | null>(null);
  const byId = new Map((open.data?.pages ?? []).flatMap((p) => p.reports).map((r) => [r.id, r]));

  // Поемането идва със `taken` и не стига дотук (lib/live.ts) — тук са само новите.
  useEffect(() => {
    if (!enabled) return;
    return onReportSignal((id) => setArrived((a) => (a.includes(id) ? a : [id, ...a])));
  }, [enabled]);

  const visible = arrived.flatMap((id) => {
    const r = byId.get(id);
    return r && !hidden.has(id) ? [r] : [];
  });
  const visibleKey = visible.map((r) => r.id).join(',');

  useEffect(() => {
    const fresh = visible.filter((r) => !announced.current.has(r.id));
    if (!fresh.length) return;
    for (const r of fresh) announced.current.add(r.id);
    if (!isLeader()) return;
    if (me.prefs.alertSound !== false) void playAlert();
    for (const r of fresh) notifyDesktop(t('reports.notify'), t(`reports.kind.${r.kind}`), r.id);
    // visibleKey носи съдържанието на visible.
  }, [visibleKey]);

  if (!enabled || !visible.length) return null;
  return (
    <section
      aria-label={t('reports.popup')}
      className="fixed right-4 bottom-4 z-50 flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2"
    >
      {visible.slice(0, SHOWN).map((r) => (
        <div
          key={r.id}
          role="alert"
          className="rounded-2xl border border-line-strong bg-panel p-4 shadow-[0_8px_30px_rgba(0,0,0,0.18)]"
        >
          <ReportBody report={r} />
          {failed === r.id && (
            <div className="mt-2">
              <Notice tone="error">{t('reports.takeFailed')}</Notice>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              small
              variant="primary"
              icon="Check"
              disabled={take.isPending}
              onClick={() => {
                setFailed(null);
                // 409 не е грешка за показване: друг го е поел и прозорецът изчезва с новия списък.
                take.mutate(r.id, {
                  onError: (e) =>
                    setFailed(e instanceof ApiError && e.code === 'ALREADY_TAKEN' ? null : r.id),
                });
              }}
            >
              {t('reports.take')}
            </Button>
            <Link
              to="/segnalazioni"
              className="rounded-full px-3 py-1.5 text-[14px] font-semibold text-sky-ink hover:bg-road"
            >
              {t('reports.open')}
            </Link>
            <Button small onClick={() => setHidden((h) => new Set(h).add(r.id))}>
              {t('reports.dismiss')}
            </Button>
          </div>
        </div>
      ))}
      {visible.length > SHOWN && (
        <Link
          to="/segnalazioni"
          className="self-end rounded-full bg-panel px-3 py-1.5 text-[13px] font-semibold text-sky-ink shadow"
        >
          {t('reports.more', { n: visible.length - SHOWN })}
        </Link>
      )}
    </section>
  );
}
