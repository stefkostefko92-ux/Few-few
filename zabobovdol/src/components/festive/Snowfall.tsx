"use client";

import { useEffect, useRef } from "react";

// Тих сняг върху тъмните части на сайта (героят на началната, футърът).
// Слой отгоре: aria-hidden, без кликове, absolute — не заема място (нула CLS).
// Не тръгва при „по-малко движение“ и висок контраст (остават статичните
// снежинки от CSS); спира, когато не се вижда или разделът е скрит; отказва се
// сам на слаб телефон (под ~25 кадъра/сек).
type Flake = { x: number; y: number; r: number; vy: number; amp: number; ph: number; fq: number; a: number };

export function Snowfall({ density = 1 }: { density?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const root = document.documentElement;
    if (!canvas || root.dataset.season !== "christmas") return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches) return;
    // „Контраст“ и „Без движение“ (лентата за четене) спират снега, докато са включени.
    const blocked = () => root.classList.contains("hc") || root.classList.contains("still");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0, h = 0, raf = 0, last = 0, visible = false, stopped = false;
    let flakes: Flake[] = [];
    let slow = 0, frames = 0;

    const spawn = (y: number): Flake => {
      // Дребни и бледи (r ≤ 2,2 px, прозрачност ≤ 0,65): по-едра бяла точка до
      // текста се чете като запетая или ударение (преглед на Дизайнера).
      const r = 0.7 + Math.random() ** 2 * 1.5;
      return { x: Math.random() * w, y, r, vy: 14 + r * 12, amp: 6 + Math.random() * 14, ph: Math.random() * 6.28, fq: 0.3 + Math.random() * 0.5, a: 0.3 + (r / 2.2) * 0.35 };
    };
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width; h = rect.height;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(110, Math.max(12, ((w * h) / 11000) * density)));
      flakes = Array.from({ length: n }, () => spawn(Math.random() * h));
    };
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#fff";
      for (const f of flakes) {
        ctx.globalAlpha = f.a;
        ctx.beginPath();
        ctx.arc(f.x + Math.sin(f.ph + t * f.fq) * f.amp, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      // Слаб телефон: ако първите ~3 s вървят под 25 кадъра — спираме.
      if (frames < 180) { frames++; if (dt > 0.04) slow++; if (frames === 180 && slow > 90) return stop(); }
      for (const f of flakes) {
        f.y += f.vy * dt;
        if (f.y > h + f.r) Object.assign(f, spawn(-f.r));
      }
      draw(now / 1000);
      raf = requestAnimationFrame(tick);
    };
    const run = () => {
      cancelAnimationFrame(raf);
      if (stopped || blocked() || !visible || document.hidden) {
        if (blocked()) ctx.clearRect(0, 0, w, h);
        return;
      }
      last = 0;
      raf = requestAnimationFrame(tick);
    };
    function stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      ctx?.clearRect(0, 0, w, h);
    }

    const ro = new ResizeObserver(() => { if (!stopped) resize(); });
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; run(); });
    const onVis = () => run();
    const onReduce = () => { if (reduce.matches) stop(); };
    // „Контраст“/„Без движение“ включени или изключени по време на разглеждане.
    const mo = new MutationObserver(() => run());

    // Стартът е след първото рисуване и когато браузърът е свободен — не пречи на LCP.
    const start = () => {
      resize();
      ro.observe(canvas);
      io.observe(canvas);
      document.addEventListener("visibilitychange", onVis);
      reduce.addEventListener("change", onReduce);
      mo.observe(root, { attributes: true, attributeFilter: ["class"] });
    };
    const hasIdle = "requestIdleCallback" in window;
    const idle = hasIdle ? window.requestIdleCallback(start, { timeout: 2000 }) : window.setTimeout(start, 800);

    return () => {
      if (hasIdle) window.cancelIdleCallback(idle); else window.clearTimeout(idle);
      stopped = true;
      cancelAnimationFrame(raf);
      ro.disconnect(); io.disconnect(); mo.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      reduce.removeEventListener("change", onReduce);
    };
  }, [density]);

  return <canvas ref={ref} aria-hidden className="xmas-deco xmas-snow" />;
}
