// Дневна статистика на визитката — само брой преглеждания на ден, без лични данни.
// Повторните посещения се отсяват преди това (public.js, хеш само в паметта).
import db from './db.js';

const bump = db.prepare(
  `INSERT INTO profile_views_daily (profile_id, day, views) VALUES (?, date('now'), 1)
   ON CONFLICT(profile_id, day) DO UPDATE SET views = views + 1`
);

export function recordView(profileId) {
  db.prepare('UPDATE profiles SET views = views + 1 WHERE id = ?').run(profileId);
  bump.run(profileId);
}

/**
 * Последните `days` дни (включително днес, UTC), всеки ден присъства — и дните без
 * преглеждания (0), иначе графиката лъже с липсващи точки.
 */
export function dailyViews(profileId, days = 30) {
  const rows = db
    .prepare(
      `SELECT day, views FROM profile_views_daily
        WHERE profile_id = ? AND day >= date('now', ?)`
    )
    .all(profileId, `-${days - 1} days`);
  const byDay = new Map(rows.map((r) => [r.day, r.views]));
  const out = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i)
    );
    const day = d.toISOString().slice(0, 10);
    out.push({ day, views: byDay.get(day) || 0 });
  }
  return out;
}

// Готова за изгледа графика: дневните числа за <canvas> (data-views) + сборове.
export function viewsChart(profileId, days = 30) {
  const series = dailyViews(profileId, days);
  const max = Math.max(1, ...series.map((p) => p.views));
  const sum = (n) => series.slice(-n).reduce((a, p) => a + p.views, 0);
  return {
    series,
    max,
    // Пропорциите на <canvas> в таблото; рисува го public/app.js (никога SVG).
    width: 300,
    height: 64,
    values: series.map((p) => p.views).join(','),
    last7: sum(7),
    last30: sum(30),
    // Предходните 7 дни — за посоката („+3 спрямо предишната седмица“).
    prev7: series.slice(-14, -7).reduce((a, p) => a + p.views, 0),
  };
}
