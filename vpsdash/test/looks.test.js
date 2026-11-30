// Изгледите на панела (v1.20): „Топокарта" · „Реактор" · „Нощен град".
//
// Спецификация — критерии за приемане (тестват се тук, чистите функции в
// public/looks.js; сцените са рисуване и се проверяват в браузър):
//  К1. Изборът е на браузъра (`csd.look`), три стойности. Непозната или липсваща
//      стойност → подразбиране: „Реактор" при WebGL2, иначе „Топокарта".
//      Сцена без WebGL2 НИКОГА не се избира — празен екран е по-лош от лек изглед.
//      Софтуерен WebGL (без видеокарта: SwiftShader, llvmpipe) не получава сцена
//      по подразбиране — тя гори процесора; изричният избор се уважава.
//  К2. Градът: всеки хъб е квартал, всяка секция — кула (точно толкова кули,
//      колкото секции); планът е детерминистичен; сградите не се застъпват;
//      кулите на секциите са по-високи от пълнежа в квартала си.
//  К3. Етикетите (местата, кварталите) не се застъпват и не излизат от сцената.
//  К4. Реакторът: 7 места, орбитите растат навън, ядрото е в средата на
//      ВИДИМАТА област (без рейла, лентата и панела) и местата са вътре в нея.
//  К5. „Не знам" не е нула: липсваща проба дава null, не 0 — HUD-ът казва „—".
//      Нивото на тревога при непрочетени аларми е null, не „спокойно".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOKS, resolveLook, isSoftwareRenderer, sceneLoad, alertLevel, clampX, deoverlap, reactorLayout, cityPlan } from '../public/looks.js';
import { HUBS } from '../public/nav.js';

test('К1: три изгледа; непознатото пада на подразбирането; сцена без WebGL2 не се избира', () => {
  assert.deepEqual(LOOKS.map((l) => l.id), ['topo', 'reactor', 'city']);
  for (const bad of [null, undefined, '', 'brutal', '__proto__', 'constructor', 'REACTOR']) {
    assert.equal(resolveLook(bad, { webgl2: true }), 'reactor', String(bad));
    assert.equal(resolveLook(bad, { webgl2: false }), 'topo', String(bad));
  }
  assert.equal(resolveLook('city', { webgl2: true }), 'city');
  assert.equal(resolveLook('city', { webgl2: false }), 'topo', 'градът без WebGL2 би бил празен екран');
  assert.equal(resolveLook('reactor', { webgl2: false }), 'topo');
  assert.equal(resolveLook('topo', { webgl2: true }), 'topo', 'изричният избор на лекия изглед се пази');
  assert.equal(resolveLook(null, { webgl2: true, software: true }), 'topo', 'без видеокарта подразбирането е лекият изглед');
  assert.equal(resolveLook('city', { webgl2: true, software: true }), 'city', 'изричният избор се уважава и без видеокарта');
  assert.equal(isSoftwareRenderer('Google SwiftShader'), true);
  assert.equal(isSoftwareRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'), true);
  assert.equal(isSoftwareRenderer('llvmpipe (LLVM 15.0.7, 256 bits)'), true);
  assert.equal(isSoftwareRenderer('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)'), false);
  assert.equal(isSoftwareRenderer('Apple GPU'), false);
  assert.equal(isSoftwareRenderer(''), false, 'непознат рендер не е присъда');
});

test('К2: всеки хъб е квартал с точно толкова кули, колкото секции', () => {
  const p = cityPlan(HUBS);
  assert.equal(p.centers.length, HUBS.length);
  HUBS.forEach((h, i) => {
    assert.equal(p.towerOf[i].length, h.sections.length, h.id);
    for (const b of p.towerOf[i]) assert.equal(p.buildings[b][5], i, 'кулата е в своя квартал');
    assert.ok(p.towerOf[i].includes(p.tallest[i]), 'най-високата кула е секция');
  });
});

test('К2: планът е детерминистичен, сградите не се застъпват, кулите стърчат над пълнежа', () => {
  const a = cityPlan(HUBS), b = cityPlan(HUBS);
  assert.deepEqual(a.buildings, b.buildings, 'същият вход → същият град (иначе се мени при всяко презареждане)');
  const B = a.buildings;
  assert.ok(B.length > 120, `сгради: ${B.length}`);
  for (let i = 0; i < B.length; i++) {
    for (let j = i + 1; j < B.length; j++) {
      const [x1, z1, w1, d1] = B[i], [x2, z2, w2, d2] = B[j];
      const sep = Math.abs(x1 - x2) >= (w1 + w2) / 2 + 0.3 || Math.abs(z1 - z2) >= (d1 + d2) / 2 + 0.3;
      assert.ok(sep, `сгради ${i} и ${j} се застъпват`);
    }
  }
  HUBS.forEach((h, i) => {
    const mine = B.filter((x) => x[5] === i);
    const towers = mine.filter((x) => x[6] >= 0).map((x) => x[4]);
    const fill = mine.filter((x) => x[6] < 0).map((x) => x[4]);
    if (fill.length) assert.ok(Math.min(...towers) > Math.max(...fill), `${h.id}: пълнежът е по-висок от кула`);
  });
});

test('К3: етикетите не се застъпват и не излизат от сцената', () => {
  let s = 3;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let round = 0; round < 200; round++) {
    const W = 1440, H = 820;
    const items = Array.from({ length: 7 }, () => {
      const w = 80 + rnd() * 90;
      return { x: clampX(rnd() * W, w, W), y: 140 + rnd() * 560, w, h: 30 };
    });
    const ys = deoverlap(items, { top: 60, bottom: H });
    const r = items.map((it, i) => ({ l: it.x - it.w / 2, r: it.x + it.w / 2, t: ys[i] - it.h, b: ys[i] }));
    for (const q of r) assert.ok(q.l >= 0 && q.r <= W && q.t >= 60 && q.b <= H, 'етикет извън сцената');
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
      const hit = r[i].l < r[j].r && r[j].l < r[i].r && r[i].t < r[j].b && r[j].t < r[i].b;
      assert.ok(!hit, `рунд ${round}: етикети ${i} и ${j} се застъпват`);
    }
  }
  assert.deepEqual(deoverlap([{ x: 100, y: 300, w: 80, h: 30 }, { x: 600, y: 300, w: 80, h: 30 }]), [300, 300], 'несблъскващите се не мърдат');
  assert.equal(clampX(-50, 100, 1000), 56);
  assert.equal(clampX(990, 100, 1000), 944);
});

test('К4: реакторът — 7 места вътре във видимата област, орбитите растат навън', () => {
  for (const [W, H, region] of [
    [1440, 900, { x0: 64, y0: 72, x1: 1440, y1: 864 }],
    [1440, 900, { x0: 64, y0: 72, x1: 520, y1: 864 }],
    [390, 760, { x0: 0, y0: 60, x1: 390, y1: 690 }],
    [1024, 640, { x0: 64, y0: 72, x1: 1024, y1: 604 }],
  ]) {
    for (const t of [0, 7.3, 41]) {
      const L = reactorLayout({ W, H, region, t });
      assert.equal(L.nodes.length, 7);
      for (let i = 1; i < 7; i++) assert.ok(L.rings[i][0] > L.rings[i - 1][0], 'орбитите растат навън');
      const cxPx = L.cx * H + W / 2, cyPx = H / 2 - L.cy * H;
      assert.ok(Math.abs(cxPx - (region.x0 + region.x1) / 2) < 0.5 && Math.abs(cyPx - (region.y0 + region.y1) / 2) < 0.5, 'ядрото е в средата на видимото');
      for (const n of L.nodes) {
        assert.ok(n.X >= region.x0 && n.X <= region.x1 && n.Y >= region.y0 && n.Y <= region.y1, `място извън видимото: ${W}×${H} t=${t}`);
        assert.equal(n.front, n.qy < 0);
      }
    }
  }
});

test('К5: липсващата проба е null, не нула; непрочетените аларми не са „спокойно"', () => {
  assert.deepEqual(sceneLoad(null), { cpu: null, mem: null, disk: null, rx: null, load: null });
  assert.deepEqual(sceneLoad({ cpuPct: null, mem: {}, disks: [], net: {} }), { cpu: null, mem: null, disk: null, rx: null, load: null });
  const s = sceneLoad({ cpuPct: 140, mem: { used: 4, total: 16 }, disks: [{ usePercent: 40 }, { usePercent: 91 }], net: { rxBps: 2048 } });
  assert.equal(s.cpu, 1, 'над 100% се притиска');
  assert.equal(s.mem, 0.25);
  assert.equal(s.disk, 0.91, 'най-пълният дял');
  assert.equal(s.rx, 2048);
  assert.equal(s.load, 0.625);
  assert.equal(sceneLoad({ cpuPct: 50, mem: null, disks: [], net: {} }).load, 0.5, 'частично знание не се закръгля');
  assert.equal(alertLevel(null), null);
  assert.equal(alertLevel([]), 0);
  assert.equal(alertLevel([{ severity: 'info' }]), 0, 'аномалиите не будят');
  assert.equal(alertLevel([{ severity: 'warning' }]), 1);
  assert.equal(alertLevel([{ severity: 'warning' }, { severity: 'critical' }]), 2);
});
