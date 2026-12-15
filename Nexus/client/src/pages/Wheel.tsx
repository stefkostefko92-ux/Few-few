import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { wheelArcs, landingRotation } from '../lib/wheelGeometry';
import WheelDisc, { tone } from '../components/WheelDisc';

// Сегментите идват от сървъра (routes/wheel.ts) с РЕАЛНИЯ шанс и наградата за нивото.
// Преди: еднакви резени (джакпотът 1% изглеждаше като 12.5%) и отрязани надписи.
interface Segment { id: string; kind: string; label: string; chance: number; amount: number }
interface SpinResult { id?: string; kind: string; label: string; goldDelta: number; xpDelta: number; energyDelta: number; itemSlug?: string | null; levelUp?: { toLevel: number }; unlocked?: unknown }

type Translate = (key: string, opts?: Record<string, unknown>) => string;

const SPIN_MS = 4600;

export default function Wheel(): React.ReactElement {
  const { t } = useTranslation();
  const toast = useStore((s) => s.toast);
  const refresh = useStore((s) => s.refreshCharacter);
  const showUnlocks = useStore((s) => s.showUnlocks);
  const [canSpin, setCanSpin] = useState(false);
  const [segments, setSegments] = useState<Segment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<SpinResult | null>(null);
  const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const spinMs = reduced ? 700 : SPIN_MS;

  async function load() {
    setFailed(false);
    try {
      const r = await api.get<{ canSpin: boolean; segments: Segment[] }>('/wheel');
      setCanSpin(r.canSpin);
      setSegments(r.segments);
    } catch (e: any) {
      setFailed(true);
      toast(e.message, 'error');
    }
  }
  useEffect(() => { load(); }, []);

  // Ъглите следват реалните шансове; най-малкият резен е поне ~4°, за да се вижда.
  const arcs = useMemo(() => wheelArcs(segments ?? []), [segments]);

  async function spin() {
    if (!canSpin || spinning || !arcs.length) return;
    setSpinning(true);
    setResult(null);
    try {
      const r = await api.post<SpinResult>('/wheel/spin');
      const hit = arcs.find((a) => (r.id ? a.seg.id === r.id : a.seg.kind === r.kind && a.seg.label === r.label)) ?? arcs[0];
      // Лек случаен отклон вътре в резена — иначе стрелката винаги спира точно в средата.
      const jitter = (Math.random() - 0.5) * (hit.a1 - hit.a0) * 0.6;
      setRotation((cur) => landingRotation(cur, hit.mid + jitter, reduced ? 1 : 6));
      await new Promise((res) => setTimeout(res, spinMs));
      setResult(r);
      toast(`${segName(r.id, r.label, t)}: ${describeReward(r, t)}`, 'success');
      if (r.levelUp) toast(t('wheel.levelUpToast', { level: r.levelUp.toLevel }), 'success');
      showUnlocks(r.unlocked as any);
      setCanSpin(false);
      await refresh();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setSpinning(false);
    }
  }

  return (
    <div className="panel wheel-panel">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">{t('wheel.title')}</h2>
          <div className="panel-subtitle">{canSpin ? t('wheel.subtitleCanSpin') : t('wheel.subtitleComeBack')}</div>
        </div>
      </div>

      {failed && (
        <div className="wheel-error">
          <button className="btn" onClick={load}>{t('common.retry', { defaultValue: 'Retry' })}</button>
        </div>
      )}

      {segments && (
        <div className="wheel-layout">
          <div className="wheel-stage">
            <WheelDisc
              arcs={arcs}
              label={(seg) => t(`wheel.short.${seg.id}`, { defaultValue: segName(seg.id, seg.label, t) })}
              rotation={rotation}
              spinMs={spinMs}
              ready={canSpin && !spinning}
              hubLabel={t('wheel.hub')}
              ariaLabel={t('wheel.title')}
              onHub={spin}
            />
            <button className="btn btn-primary btn-lg wheel-spin" disabled={!canSpin || spinning} onClick={spin}>
              {spinning ? t('wheel.spinning') : canSpin ? t('wheel.spinButton') : t('wheel.locked')}
            </button>
            {result && (
              <div className="wheel-result" role="status">
                <strong>{segName(result.id, result.label, t)}</strong>
                <span>{describeReward(result, t)}</span>
              </div>
            )}
          </div>

          <div className="wheel-odds">
            <div className="wheel-odds-title">{t('wheel.oddsTitle')}</div>
            <ul>
              {[...arcs].sort((a, b) => b.seg.chance - a.seg.chance).map(({ seg }) => (
                <li key={seg.id} className={result?.id === seg.id ? 'hit' : undefined}>
                  <span className="wheel-swatch" style={{ background: `linear-gradient(135deg, ${tone(seg.id)[0]}, ${tone(seg.id)[1]})` }} />
                  <span className="wheel-odds-name">{segName(seg.id, seg.label, t)}</span>
                  <span className="wheel-odds-reward">{previewReward(seg, t)}</span>
                  <span className="wheel-odds-chance">{formatChance(seg.chance)}</span>
                </li>
              ))}
            </ul>
            <p className="wheel-odds-note">{t('wheel.oddsNote')}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function segName(id: string | undefined, fallback: string, t: Translate): string {
  return id ? t(`wheel.seg.${id}`, { defaultValue: fallback }) : fallback;
}

function previewReward(seg: Segment, t: Translate): string {
  if (seg.kind === 'gold' || seg.kind === 'jackpot') return t('wheel.goldReward', { n: seg.amount.toLocaleString() });
  if (seg.kind === 'xp') return t('wheel.xpReward', { n: seg.amount.toLocaleString() });
  if (seg.kind === 'energy') return t('wheel.energyReward', { n: seg.amount });
  if (seg.kind === 'potion') return t('wheel.potionReward');
  return t('wheel.ringReward');
}

function formatChance(p: number): string {
  const pct = p * 100;
  return `${pct >= 10 ? Math.round(pct) : pct.toFixed(1).replace(/\.0$/, '')}%`;
}

function describeReward(r: SpinResult, t: Translate): string {
  const parts: string[] = [];
  if (r.goldDelta > 0) parts.push(t('wheel.goldReward', { n: r.goldDelta.toLocaleString() }));
  if (r.xpDelta > 0) parts.push(t('wheel.xpReward', { n: r.xpDelta.toLocaleString() }));
  if (r.energyDelta > 0) parts.push(t('wheel.energyReward', { n: r.energyDelta }));
  if (r.itemSlug) parts.push(r.kind === 'potion' ? t('wheel.potionReward') : t('wheel.ringReward'));
  // Енергия при пълна лента: сървърът дава 0 — казваме го, вместо празен тост.
  if (!parts.length && r.kind === 'energy') parts.push(t('wheel.energyFull'));
  return parts.join('  ·  ');
}
