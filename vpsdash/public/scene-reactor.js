// Изгледът „Реактор" (v1.20): сървърът е ядро от плазма, хъбовете обикалят по
// наклонени орбити. ЕДИН фрагментен шейдър (без геометрия, без библиотека).
// Местата са истински бутони отгоре; платното е украса (`aria-hidden`).
//
// Цената се пази нарочно: шумът (fbm) се смята САМО около ядрото, платното е в
// ~0.7 от резолюцията (сиянието не губи нищо), а кадрите ги дозира scene.js.
import { el } from './ui.js';
import { reactorLayout, clampX, deoverlap } from './looks.js';

const FULL_VS = `#version 300 es
out vec2 vUv;
void main(){ vec2 p=vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); vUv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;

const FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform vec2 uRes, uC; uniform float uT, uLoad, uSev, uShock, uZoom, uHover, uFocus, uTilt;
uniform vec4 uN[7]; uniform vec2 uR[7];
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float h31(vec3 p){ p=fract(p*.3183099+vec3(.1,.2,.3)); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n3(p); p=p*2.03+vec3(1.7,9.2,3.1); a*=.5; } return s; }
vec3 sevCol(float s){ vec3 m=vec3(.31,.89,.65), w=vec3(1.,.72,.2), d=vec3(1.,.22,.3); return s<1.? mix(m,w,s) : mix(w,d,clamp(s-1.,0.,1.)); }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
void main(){
  vec2 p=(vUv*uRes-.5*uRes)/uRes.y; vec2 c=uC; float r=length(p-c); float t=uT;
  vec3 tint=sevCol(uSev);
  vec3 col=vec3(.004,.02,.014);
  vec2 sg=floor(p*140.); float sh=h21(sg);
  if(sh>.994){ float tw=.5+.5*sin(t*(1.+sh*3.)+sh*40.); col+=vec3(.55,1.,.8)*(1.-smoothstep(0.,.5,length(fract(p*140.)-.5)))*tw*.55; }
  float R=.118*(1.+.035*sin(t*2.1))*(1.+.18*uLoad)*(1.+uZoom*.25)*clamp(uR[6].x/.42,.55,1.15);
  // хоризонтна мрежа — тече към нас по-бързо при натоварване
  float hy=c.y-R*1.7;
  if(p.y<hy){ float d=hy-p.y; float zz=.28/d; vec2 gp=vec2((p.x-c.x)*zz, zz+t*(.25+uLoad*.9));
    vec2 gg=abs(fract(gp)-.5)/fwidth(gp); float ln=1.-min(min(gg.x,gg.y),1.);
    col+=mix(vec3(.12,.5,.36),tint,.5)*ln*smoothstep(0.,.35,d)*.5; }
  col+=tint*.09*exp(-abs(p.y-hy)*30.);
  if(r<R){
    vec3 q3=vec3((p-c)/R*.9, t*(.22+uLoad*1.1));
    float f=fbm(q3+fbm(q3*1.6+t*.2)*1.8);
    float sh2=sqrt(1.-pow(r/R,2.)); float fb=smoothstep(.28,.92,f);
    vec3 hot=mix(vec3(.9,1.,.95),tint,.3)*1.7;
    col=mix(tint*.16,tint*1.05,fb)+hot*pow(fb,3.)*1.1; col*=.5+.8*sh2;
    col+=tint*pow(1.-sh2,2.2)*1.9+hot*pow(sh2,7.)*.45;
  } else if(r<R*3.6){
    float a=atan(p.y-c.y,p.x-c.x);
    float fl=fbm(vec3(cos(a)*2.2,sin(a)*2.2,t*.5-r/R*.6));
    float cor=max(0.,1.-(r-R)/(R*(.35+1.6*fl*(.55+uLoad))));
    col+=tint*(pow(cor,2.4)*1.3+.006/(r-R+.006)*.5*R/.118);
  } else col+=tint*.006/(r-R+.006)*.5*R/.118;
  if(uShock<3.){ float rr=R+uShock*.42; col+=vec3(1.,.25,.3)*exp(-pow((r-rr)*38.,2.))*(1.-uShock/3.)*1.6; }
  vec2 qq=rot(uTilt)*(p-c);
  for(int i=0;i<7;i++){
    vec2 ab=uR[i]*(1.+uZoom*1.6);
    float e=length(qq/ab); float d=abs(e-1.)*min(ab.x,ab.y);
    float back=step(0.,qq.y); float occl=back*step(r,R*1.02);
    float ang=atan(qq.y/ab.y,qq.x/ab.x);
    float dash=.55+.45*step(.35,fract(ang*(18.+float(i)*4.)/6.2832+t*.03*(mod(float(i),2.)*2.-1.)));
    vec3 rc=mix(vec3(.31,.89,.65),sevCol(uN[i].z),step(.5,uN[i].z));
    float hl=(abs(uHover-float(i))<.5||abs(uFocus-float(i))<.5)?2.2:1.;
    float w=smoothstep(.0035,0.,d)*.75+exp(-d*160.)*.22;
    col+=rc*w*dash*mix(1.,.38,back)*(1.-occl)*hl*(1.-uZoom*.55);
    vec2 np=uN[i].xy; float dn=length(p-np); float nb=1.-uN[i].w; float nocc=nb*step(length(np-c),R);
    vec3 nc=mix(vec3(.6,1.,.85),sevCol(uN[i].z),step(.5,uN[i].z));
    col+=nc*(smoothstep(.009,.005,dn)*1.6+.00045/(dn*dn+.00045)*.55)*mix(1.,.45,nb)*(1.-nocc)*hl*(1.-uZoom);
  }
  if(uZoom>.01){ float a=atan(p.y-c.y,p.x-c.x); float sk=pow(h21(vec2(floor(a*90.),3.)),24.); col+=tint*sk*uZoom*smoothstep(.08,.7,r)*.9*fract(-r*2.+t*1.5); }
  float vg=smoothstep(1.25,.3,length((vUv-.5)*vec2(uRes.x/uRes.y,1.)));
  col*=mix(.25,1.,vg);
  // критично: ръбът „диша" в червено с ~0.4 Hz — далеч от прага за стробоскоп
  col+=vec3(1.,.15,.2)*(1.-vg)*smoothstep(1.5,2.,uSev)*(.25+.2*sin(t*2.6));
  col+=(h21(vUv*uRes+t)-.5)*.025;
  o=vec4(1.-exp(-col*1.25),1.);
}`;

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

// → { frame(f), destroy() } или null (няма WebGL2 / шейдърът не мина).
export function mountReactor(host, { hubs, onPick, onLost, lowPower = false }) {
  const cv = el('canvas', { class: 'scene-gl', 'aria-hidden': 'true' });
  host.appendChild(cv);
  const g = cv.getContext('webgl2', { antialias: false, premultipliedAlpha: false });
  let program;
  try {
    if (!g) throw new Error('няма WebGL2');
    program = prog(g, FULL_VS, FS);
  } catch (e) {
    // Причината отива в конзолата — панелът пада на „Топокарта“, без празен екран.
    console.warn('Реактор: сцената не тръгна —', e.message);
    cv.remove();
    return null;
  }
  const U = {};
  for (const n of ['uRes', 'uC', 'uT', 'uLoad', 'uSev', 'uShock', 'uZoom', 'uHover', 'uFocus', 'uTilt', 'uN', 'uR']) U[n] = g.getUniformLocation(program, n);
  const vao = g.createVertexArray();
  let lost = false;
  // Само ИСТИНСКА загуба (драйвер, GPU) сваля изгледа. Нашият destroy() също
  // губи контекста (за да го върне на браузъра) — без `gone` старата сцена
  // сваляше новата при смяна на изгледа (хванато в браузър).
  let gone = false;
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; if (!gone) onLost?.(); });

  let hover = -1;
  const pins = hubs.map((h, i) => {
    const n = el('span', { class: 'n', 'aria-hidden': 'true' });
    const sr = el('span', { class: 'sr-only' });
    const b = el('button', { class: 'sc-pin', title: h.q, onclick: () => onPick(h.id) }, [el('span', { class: 'mk', 'aria-hidden': 'true' }), el('span', { text: h.label }), n, sr]);
    b.dataset.hub = h.id;
    b.addEventListener('pointerenter', () => (hover = i));
    b.addEventListener('pointerleave', () => (hover = -1));
    b.addEventListener('focus', () => (hover = i));
    b.addEventListener('blur', () => (hover = -1));
    host.appendChild(b);
    return { b, n, sr };
  });

  const nodes = new Float32Array(28), rings = new Float32Array(14);
  let zoom = 0, sev = 0, shock = 9, lastLevel = 0;

  // f = { t, dt, region, panel, focus (id|null), states, level, load, words(sev,n) }
  function frame(f) {
    if (lost) return;
    const W = host.clientWidth, H = host.clientHeight;
    if (!W || !H) return;
    const scale = (lowPower ? 0.4 : 0.7) * Math.min(1.5, window.devicePixelRatio || 1);
    const cw = Math.max(1, Math.round(W * scale)), ch = Math.max(1, Math.round(H * scale));
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    const k = f.dt ? Math.min(1, f.dt * 3.2) : 1;
    zoom += ((f.panel ? 1 : 0) - zoom) * k;
    const lvl = f.level ?? 0;
    if (lvl === 2 && lastLevel < 2) shock = 0;
    lastLevel = lvl;
    sev += (lvl - sev) * (f.dt ? Math.min(1, f.dt * 2.5) : 1);
    shock += f.dt || 0;
    const L = reactorLayout({ W, H, region: f.region, t: f.t, zoom });
    const focusIdx = hubs.findIndex((h) => h.id === f.focus);
    hubs.forEach((h, i) => {
      const s = f.states[h.id] || {};
      const n = L.nodes[i];
      nodes.set([n.px, n.py, SEV[s.sev] || 0, n.front ? 1 : 0], i * 4);
      rings.set(L.rings[i], i * 2);
      const p = pins[i];
      p.b.dataset.sev = s.sev || '';
      p.n.textContent = s.sev ? `${s.sev === 'danger' ? '■' : '▲'} ${s.n}` : '';
      p.sr.textContent = s.sev ? `: ${f.words(s.sev, s.n)}` : '';
      p.b.style.zIndex = n.front ? '3' : '2';
      p.b.classList.toggle('back', !n.front);
    });
    // Етикетите: над точката, цели в сцената, без застъпване.
    const items = L.nodes.map((n, i) => {
      const w = pins[i].b.offsetWidth || 90;
      return { x: clampX(n.X, w, W), y: n.Y - 12, w, h: pins[i].b.offsetHeight || 34 };
    });
    const ys = deoverlap(items, { top: f.region.y0 + 4, bottom: f.region.y1 });
    items.forEach((it, i) => {
      pins[i].b.style.left = `${it.x.toFixed(1)}px`;
      pins[i].b.style.top = `${ys[i].toFixed(1)}px`;
    });
    g.viewport(0, 0, cw, ch);
    g.useProgram(program);
    g.bindVertexArray(vao);
    g.uniform2f(U.uRes, cw, ch);
    g.uniform2f(U.uC, L.cx, L.cy);
    g.uniform1f(U.uT, f.t);
    g.uniform1f(U.uLoad, f.load ?? 0.3);
    g.uniform1f(U.uSev, sev);
    g.uniform1f(U.uShock, shock);
    g.uniform1f(U.uZoom, zoom);
    g.uniform1f(U.uHover, hover);
    g.uniform1f(U.uFocus, focusIdx);
    g.uniform1f(U.uTilt, L.tilt);
    g.uniform4fv(U.uN, nodes);
    g.uniform2fv(U.uR, rings);
    g.drawArrays(g.TRIANGLES, 0, 3);
  }

  return {
    frame,
    destroy() {
      gone = true;
      g.getExtension('WEBGL_lose_context')?.loseContext();
      cv.remove();
      for (const p of pins) p.b.remove();
    },
  };
}
