// Изгледът „Нощен град" (v1.20): машината е град през нощта. Квартал = хъб,
// кула = секция, височина = активност, прозорци = заявки, улици = трафик.
// Чист WebGL2: един куб, инстанциран за всички сгради; небе, земя, лъчи над
// кварталите с аларма и частици по улиците. Планът на града е в looks.js
// (`cityPlan`, детерминистичен и тестван); тук е само рисуването.
import { el } from './ui.js';
import { cityPlan, clampX, deoverlap } from './looks.js';

const persp = (fy, a, n, f) => { const t = 1 / Math.tan(fy / 2); return [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lookAt = (e, t) => { const z = norm(sub(e, t)), x = norm(cross([0, 1, 0], z)), y = cross(z, x); return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]; };
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const project = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, w]; };

const COMMON = `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec3 sevCol(float s){ return s<1.5 ? vec3(1.,.72,.22) : vec3(1.,.22,.3); }`;
const FOG = '1.-exp(-length(vW-uCam)*.0135)';

const VS_B = `#version 300 es
layout(location=0) in vec3 aL; layout(location=1) in vec3 aN; layout(location=2) in vec4 aA; layout(location=3) in vec4 aB;
uniform mat4 uVP; uniform float uDH[7];
out vec3 vW, vL, vN, vS; flat out vec4 vB;
void main(){ int di=int(aB.y); float h=aB.x*(di>=0?uDH[di]:1.);
  vec3 w=vec3(aA.x+(aL.x-.5)*aA.z, aL.y*h, aA.y+(aL.z-.5)*aA.w);
  vW=w; vL=aL; vN=aN; vS=vec3(aA.z,h,aA.w); vB=aB; gl_Position=uVP*vec4(w,1.); }`;
const FS_B = `#version 300 es
precision highp float;
in vec3 vW, vL, vN, vS; flat in vec4 vB; out vec4 o;
uniform float uT, uSel; uniform float uDSev[7], uDim[7], uAct[7]; uniform vec3 uCam;
${COMMON}
void main(){
  int di=int(vB.y); float sv=di>=0?uDSev[di]:0., dim=di>=0?uDim[di]:0., act=di>=0?uAct[di]:.25;
  vec3 dd=min(vL,1.-vL)*vS;
  float ed = abs(vN.y)>.5 ? min(dd.x,dd.z) : abs(vN.x)>.5 ? min(dd.y,dd.z) : min(dd.x,dd.y);
  vec3 mint=vec3(.35,1.,.72);
  vec3 col=vec3(.008,.024,.019)+vec3(.02,.07,.05)*max(0.,dot(vN,normalize(vec3(.4,.8,.3))));
  vec3 wc = sv>.5 ? sevCol(sv) : mix(mint, vec3(1.,.84,.55), step(.9,h21(vec2(vB.w*7.1,3.))));
  if (abs(vN.y)<.5) {
    float u = abs(vN.x)>.5 ? vW.z : vW.x;
    vec2 gc=vec2(u/.42, vW.y/.52), cell=floor(gc), f=fract(gc);
    float win=step(.2,f.x)*step(f.x,.8)*step(.25,f.y)*step(f.y,.75);
    float lit=step(1.-(.2+act*.6), h21(cell+vB.w*13.7+floor(uT*.12+h21(cell+vB.w)*9.)));
    col += wc*win*lit*step(.6,vW.y)*.95;
  }
  bool sel = vB.z>=0. && abs(vB.z-uSel)<.5;
  vec3 ec = sv>.5 ? sevCol(sv) : mint;
  col += ec*exp(-ed*(sel?6.:13.))*(sel ? 1.5+.6*sin(uT*4.) : (vB.z>=0. ? .7 : .3));
  col *= mix(1.,.16,dim);
  col = mix(col, vec3(.006,.03,.022), ${FOG});
  o=vec4(1.-exp(-col*1.3),1.);
}`;
const VS_G = `#version 300 es
layout(location=0) in vec2 aP; uniform mat4 uVP; out vec3 vW;
void main(){ vW=vec3(aP.x,0.,aP.y); gl_Position=uVP*vec4(vW,1.); }`;
const FS_G = `#version 300 es
precision highp float; in vec3 vW; out vec4 o;
uniform vec3 uCam; uniform vec2 uDC[7]; uniform float uDSev[7], uDim[7];
${COMMON}
void main(){
  vec2 gp=vW.xz/4.; vec2 gg=abs(fract(gp+.5)-.5)/fwidth(gp);
  float ln=1.-min(min(gg.x,gg.y),1.);
  vec3 col=vec3(.005,.018,.014)+vec3(.12,.5,.36)*ln*.3;
  for(int i=0;i<7;i++){ float d=length(vW.xz-uDC[i]); vec3 c=uDSev[i]>.5?sevCol(uDSev[i]):vec3(.31,.89,.65);
    col += c*(smoothstep(7.8,6.,d)*.035 + exp(-abs(d-7.4)*4.)*.12)*(1.-uDim[i]*.85); }
  col = mix(col, vec3(.006,.03,.022), ${FOG});
  o=vec4(1.-exp(-col*1.3),1.);
}`;
const VS_S = `#version 300 es
out vec2 vUv;
void main(){ vec2 p=vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); vUv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;
const FS_S = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform vec2 uRes; uniform float uT;
${COMMON}
void main(){ vec3 col=mix(vec3(.02,.1,.07),vec3(.002,.008,.006),smoothstep(.15,.85,vUv.y));
  vec2 sg=floor(vUv*uRes/3.); float s=h21(sg); if(s>.996&&vUv.y>.45) col+=vec3(.6,1.,.8)*(.4+.4*sin(uT+s*50.));
  o=vec4(col,1.); }`;
const VS_L = `#version 300 es
layout(location=0) in vec3 aL; layout(location=2) in vec4 aA; layout(location=3) in vec4 aB;
uniform mat4 uVP; out float vY; flat out vec4 vB;
void main(){ vY=aL.y; vB=aB; vec3 w=vec3(aA.x+(aL.x-.5)*.5, aA.z+aL.y*aA.w, aA.y+(aL.z-.5)*.5); gl_Position=uVP*vec4(w,1.); }`;
const FS_L = `#version 300 es
precision highp float; in float vY; flat in vec4 vB; out vec4 o; uniform float uT;
${COMMON}
void main(){ vec3 c = vB.x>.5 ? sevCol(vB.x) : vec3(.35,1.,.72);
  float a = pow(1.-vY,1.7)*(vB.x>.5 ? .55+.35*sin(uT*2.2+vB.y) : .22+.1*sin(uT*1.3));
  o=vec4(c*a,1.); }`;
const VS_P = `#version 300 es
layout(location=0) in vec4 aO; layout(location=1) in vec4 aK;
uniform mat4 uVP; uniform float uT, uNet, uPx; out float vA; flat out float vK;
void main(){ float s=mod(aK.z+uT*aK.y*uNet, aK.x); vec3 w=vec3(aO.x+aO.z*s,.2,aO.y+aO.w*s);
  gl_Position=uVP*vec4(w,1.); gl_PointSize=clamp(uPx*95./gl_Position.w,1.5,9.); vA=smoothstep(0.,2.,s)*smoothstep(aK.x,aK.x-2.,s); vK=aK.w; }`;
const FS_P = `#version 300 es
precision highp float; in float vA; flat in float vK; out vec4 o;
void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,0.,d)*vA; vec3 c=vK>.85?vec3(1.,.8,.4):vec3(.5,1.,.82); o=vec4(c*a,1.); }`;

function prog(g, vs, fs) {
  const sh = (type, src) => {
    const s = g.createShader(type);
    g.shaderSource(s, src);
    g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s) || 'шейдър');
    return s;
  };
  const p = g.createProgram();
  g.attachShader(p, sh(g.VERTEX_SHADER, vs));
  g.attachShader(p, sh(g.FRAGMENT_SHADER, fs));
  g.linkProgram(p);
  if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p) || 'програма');
  return p;
}

const SEV = { danger: 2, warn: 1 };

export function mountCity(host, { hubs, onPick, onLost, lowPower = false }) {
  const cv = el('canvas', { class: 'scene-gl city-gl', 'aria-hidden': 'true' });
  host.appendChild(cv);
  const g = cv.getContext('webgl2', { antialias: !lowPower });
  let P;
  try {
    if (!g) throw new Error('няма WebGL2');
    P = { b: prog(g, VS_B, FS_B), g: prog(g, VS_G, FS_G), s: prog(g, VS_S, FS_S), l: prog(g, VS_L, FS_L), p: prog(g, VS_P, FS_P) };
  } catch (e) {
    // Причината отива в конзолата — панелът пада на „Топокарта“, без празен екран.
    console.warn('Нощен град: сцената не тръгна —', e.message);
    cv.remove();
    return null;
  }
  let lost = false;
  // Само ИСТИНСКА загуба (драйвер, GPU) сваля изгледа. Нашият destroy() също
  // губи контекста (за да го върне на браузъра) — без `gone` старата сцена
  // сваляше новата при смяна на изгледа (хванато в браузър).
  let gone = false;
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; if (!gone) onLost?.(); });

  const plan = cityPlan(hubs);
  const B = plan.buildings;
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // куб 0..1 без дъно
  const F = [[[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [[-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]], [[0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]], [[0, 0, 1], [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]]], [[0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]]];
  const cubeV = [], cubeI = [];
  F.forEach(([n, vs], f) => { vs.forEach((v) => cubeV.push(...v, ...n)); cubeI.push(f * 4, f * 4 + 1, f * 4 + 2, f * 4, f * 4 + 2, f * 4 + 3); });
  const buf = (data, target = g.ARRAY_BUFFER) => { const b = g.createBuffer(); g.bindBuffer(target, b); g.bufferData(target, data, g.STATIC_DRAW); return b; };
  const cubeVB = buf(new Float32Array(cubeV)), cubeIB = buf(new Uint16Array(cubeI), g.ELEMENT_ARRAY_BUFFER);
  const instB = buf(new Float32Array(B.flat()));
  function cubeVao(withN, ib) {
    const v = g.createVertexArray();
    g.bindVertexArray(v);
    g.bindBuffer(g.ARRAY_BUFFER, cubeVB);
    g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 3, g.FLOAT, false, 24, 0);
    if (withN) { g.enableVertexAttribArray(1); g.vertexAttribPointer(1, 3, g.FLOAT, false, 24, 12); }
    g.bindBuffer(g.ARRAY_BUFFER, ib);
    g.enableVertexAttribArray(2); g.vertexAttribPointer(2, 4, g.FLOAT, false, 32, 0); g.vertexAttribDivisor(2, 1);
    g.enableVertexAttribArray(3); g.vertexAttribPointer(3, 4, g.FLOAT, false, 32, 16); g.vertexAttribDivisor(3, 1);
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, cubeIB);
    g.bindVertexArray(null);
    return v;
  }
  const vaoB = cubeVao(true, instB);
  const beamB = g.createBuffer();
  const vaoL = cubeVao(false, beamB);
  const vaoG = g.createVertexArray();
  g.bindVertexArray(vaoG);
  buf(new Float32Array([-140, -140, 140, -140, 140, 140, -140, -140, 140, 140, -140, 140]));
  g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 8, 0);
  const NP = 700, pd = [];
  for (let i = 0; i < NP; i++) {
    const k = Math.round(-10 + rnd() * 20) * 4, along = rnd() < 0.5, dir = rnd() < 0.5 ? 1 : -1, L = 92;
    pd.push(...(along ? [k, -46 * dir, 0, dir] : [-46 * dir, k, dir, 0]), L, 2 + rnd() * 5, rnd() * L, rnd());
  }
  const vaoP = g.createVertexArray();
  g.bindVertexArray(vaoP);
  buf(new Float32Array(pd));
  g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 4, g.FLOAT, false, 32, 0);
  g.enableVertexAttribArray(1); g.vertexAttribPointer(1, 4, g.FLOAT, false, 32, 16);
  const vaoS = g.createVertexArray();
  g.bindVertexArray(null);
  const loc = {};
  const U = (p, n) => (loc[p + n] ??= g.getUniformLocation(P[p], n));

  const labs = hubs.map((h) => {
    const nm = el('span', { class: 'nm' }, [el('span', { text: h.label }), el('span', { class: 'n', 'aria-hidden': 'true' })]);
    const sr = el('span', { class: 'sr-only' });
    const b = el('button', { class: 'sc-lab', title: h.q, onclick: () => onPick(h.id) }, [nm, el('span', { class: 'stem', 'aria-hidden': 'true' }), sr]);
    b.dataset.hub = h.id;
    host.appendChild(b);
    return { b, n: nm.querySelector('.n'), sr };
  });

  // камера: влачене = въртене; сама бавно обикаля, докато никой не пипа
  let yaw = 0.7, pitch = 0.46, userUntil = 0, drag = null, tNow = 0;
  const cam = { yaw, pitch, dist: 84, tgt: [2, 11, 2] };
  cv.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY, yaw, pitch]; cv.setPointerCapture(e.pointerId); cv.classList.add('dragging'); });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    yaw = drag[2] - (e.clientX - drag[0]) * 0.006;
    pitch = Math.max(0.22, Math.min(1.2, drag[3] + (e.clientY - drag[1]) * 0.004));
    userUntil = tNow + 5;
  });
  const end = () => { drag = null; cv.classList.remove('dragging'); };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);

  const DH = new Float32Array(7).fill(1), DIM = new Float32Array(7), ACT = new Float32Array(7).fill(0.3), DSEV = new Float32Array(7);
  const DC = new Float32Array(plan.centers.flat());

  function actOf(id, f) {
    const v = { pulse: f.rx == null ? null : Math.min(1, f.rx / 2e6), work: f.cpu, data: f.disk, defense: 0.25 + (f.level || 0) * 0.1, release: 0.3, analysis: 0.22, control: 0.38 }[id];
    return v == null ? 0.3 : v;
  }

  function frame(f) {
    if (lost) return;
    tNow = f.t;
    const W = host.clientWidth, H = host.clientHeight;
    if (!W || !H) return;
    const dpr = lowPower ? 0.6 : Math.min(1.5, window.devicePixelRatio || 1);
    const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    const k = f.dt ? Math.min(1, f.dt * 2.6) : 1;
    const fi = hubs.findIndex((h) => h.id === f.focus);
    const focus = f.panel ? fi : -1;
    hubs.forEach((h, i) => {
      ACT[i] += (actOf(h.id, f) - ACT[i]) * k;
      DH[i] = 0.82 + 0.42 * ACT[i];
      DIM[i] += ((focus >= 0 && focus !== i ? 1 : 0) - DIM[i]) * k;
      DSEV[i] = SEV[f.states[h.id]?.sev] || 0;
    });
    if (!f.panel && f.dt && f.t > userUntil && !drag && !f.still) yaw += f.dt * 0.045;
    const narrow = W <= 820;
    let tgt = [2, narrow ? 16 : 11, 2], dist = 84, pt = pitch;
    if (focus >= 0) { const [cx, cz] = plan.centers[focus]; tgt = [cx, 6, cz]; dist = 50; pt = 0.48; }
    const asp = W / H;
    const fitD = (dist / Math.min(1, asp * 1.15)) * (narrow ? 0.82 : 1);
    cam.yaw += (yaw - cam.yaw) * k; cam.pitch += (pt - cam.pitch) * k; cam.dist += (fitD - cam.dist) * k;
    for (let j = 0; j < 3; j++) cam.tgt[j] += (tgt[j] - cam.tgt[j]) * k;
    const eye = [cam.tgt[0] + cam.dist * Math.cos(cam.pitch) * Math.sin(cam.yaw), cam.tgt[1] + cam.dist * Math.sin(cam.pitch), cam.tgt[2] + cam.dist * Math.cos(cam.pitch) * Math.cos(cam.yaw)];
    // Изместване на обектива: центърът на кадъра е в средата на ВИДИМАТА част
    // (без рейла и отворения панел), не в средата на екрана.
    const r = f.region;
    const shift = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ((r.x0 + r.x1) / W) - 1, 1 - ((r.y0 + r.y1) / H), 0, 1];
    const VP = mul(shift, mul(persp(0.62, asp, 0.5, 400), lookAt(eye, cam.tgt)));

    g.viewport(0, 0, cw, ch);
    g.clearColor(0.002, 0.008, 0.006, 1);
    g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
    g.disable(g.DEPTH_TEST);
    g.useProgram(P.s); g.bindVertexArray(vaoS);
    g.uniform2f(U('s', 'uRes'), cw, ch); g.uniform1f(U('s', 'uT'), f.t);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.enable(g.DEPTH_TEST); g.depthMask(true); g.disable(g.BLEND);
    g.useProgram(P.g); g.bindVertexArray(vaoG);
    g.uniformMatrix4fv(U('g', 'uVP'), false, VP); g.uniform3fv(U('g', 'uCam'), eye); g.uniform2fv(U('g', 'uDC'), DC);
    g.uniform1fv(U('g', 'uDSev'), DSEV); g.uniform1fv(U('g', 'uDim'), DIM);
    g.drawArrays(g.TRIANGLES, 0, 6);
    g.useProgram(P.b); g.bindVertexArray(vaoB);
    g.uniformMatrix4fv(U('b', 'uVP'), false, VP); g.uniform3fv(U('b', 'uCam'), eye);
    g.uniform1fv(U('b', 'uDH'), DH); g.uniform1fv(U('b', 'uDSev'), DSEV); g.uniform1fv(U('b', 'uDim'), DIM); g.uniform1fv(U('b', 'uAct'), ACT);
    g.uniform1f(U('b', 'uT'), f.t); g.uniform1f(U('b', 'uSel'), f.panel && fi >= 0 && f.sectionIdx >= 0 ? plan.towerOf[fi][f.sectionIdx] ?? -1 : -1);
    g.drawElementsInstanced(g.TRIANGLES, cubeI.length, g.UNSIGNED_SHORT, 0, B.length);
    g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE); g.depthMask(false);
    const beams = [];
    hubs.forEach((h, i) => {
      const b = B[plan.tallest[i]];
      if (i === 0 || DSEV[i] > 0) beams.push(b[0], b[1], b[4] * DH[i], DSEV[i] > 0 ? 70 : 38, DSEV[i], i * 1.7, 0, 0);
    });
    g.bindBuffer(g.ARRAY_BUFFER, beamB); g.bufferData(g.ARRAY_BUFFER, new Float32Array(beams), g.DYNAMIC_DRAW);
    g.useProgram(P.l); g.bindVertexArray(vaoL);
    g.uniformMatrix4fv(U('l', 'uVP'), false, VP); g.uniform1f(U('l', 'uT'), f.t);
    g.drawElementsInstanced(g.TRIANGLES, cubeI.length, g.UNSIGNED_SHORT, 0, beams.length / 8);
    g.useProgram(P.p); g.bindVertexArray(vaoP);
    g.uniformMatrix4fv(U('p', 'uVP'), false, VP); g.uniform1f(U('p', 'uT'), f.t);
    g.uniform1f(U('p', 'uNet'), 0.6 + Math.min(2.4, (f.rx || 0) / 1.5e6)); g.uniform1f(U('p', 'uPx'), dpr);
    g.drawArrays(g.POINTS, 0, NP);
    g.depthMask(true); g.disable(g.BLEND);

    // етикетите следват кварталите — цели в сцената, без застъпване
    const items = [];
    hubs.forEach((h, i) => {
      const b = B[plan.tallest[i]];
      const [x, y, w] = project(VP, plan.centers[i][0], b[4] * DH[i] + 1.2, plan.centers[i][1]);
      const L = labs[i];
      const s = f.states[h.id] || {};
      L.b.dataset.sev = s.sev || '';
      L.b.dataset.dim = String(focus >= 0 && focus !== i);
      L.n.textContent = s.sev ? ` ${s.sev === 'danger' ? '■' : '▲'} ${s.n}` : '';
      L.sr.textContent = s.sev ? `: ${f.words(s.sev, s.n)}` : '';
      L.b.hidden = w <= 0;
      if (w > 0) {
        const bw = L.b.offsetWidth || 90;
        // y = долният ръб на ИМЕТО (дръжката отдолу е 28px и може да се застъпва)
        items.push({ i, x: clampX(((x + 1) / 2) * W, bw, W), y: ((1 - y) / 2) * H - 28, w: bw, h: 30 });
      }
    });
    const ys = deoverlap(items, { top: r.y0 + 4, bottom: r.y1 - 28 });
    items.forEach((it, j) => { labs[it.i].b.style.left = `${it.x.toFixed(1)}px`; labs[it.i].b.style.top = `${(ys[j] + 28).toFixed(1)}px`; });
  }

  return {
    frame,
    destroy() {
      gone = true;
      g.getExtension('WEBGL_lose_context')?.loseContext();
      cv.remove();
      for (const L of labs) L.b.remove();
    },
  };
}
