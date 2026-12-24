/**
 * Печатът и инкрустацията на дъската на Магнат: етикетите на полетата (хартия с мастилени
 * ленти), медальонът в центъра (цвят + релеф + металност от една и съща рисунка),
 * точките на зара (вдлъбнати) и меката контактна сянка. Всичко е canvas — без SVG и без
 * външни картинки. Тежките карти (медальонът) се рисуват веднъж при построяване на сцената.
 */
import {
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";
import { BOARD, GROUP_COLORS } from "@aso/shared";

/* ── височина → нормали ──────────────────────────────────────────────────── */

export function heightCanvas(S: number, fn: (u: number, v: number) => number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const v = Math.max(0, Math.min(1, fn(x / S, y / S))) * 255;
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export function heightToNormal(
  src: HTMLCanvasElement,
  strength: number,
  wrap = true,
): CanvasTexture {
  const W = src.width;
  const Hh = src.height;
  const sd = src.getContext("2d")!.getImageData(0, 0, W, Hh).data;
  const out = document.createElement("canvas");
  out.width = W;
  out.height = Hh;
  const octx = out.getContext("2d")!;
  const od = octx.createImageData(W, Hh);
  const at = (x: number, y: number) => {
    const xx = wrap ? ((x % W) + W) % W : Math.max(0, Math.min(W - 1, x));
    const yy = wrap ? ((y % Hh) + Hh) % Hh : Math.max(0, Math.min(Hh - 1, y));
    return sd[(yy * W + xx) * 4]! / 255;
  };
  for (let y = 0; y < Hh; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * W + x) * 4;
      od.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      od.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      od.data[i + 2] = (1 / len) * 0.5 * 255 + 127.5;
      od.data[i + 3] = 255;
    }
  }
  octx.putImageData(od, 0, 0);
  const tex = new CanvasTexture(out);
  tex.wrapS = tex.wrapT = wrap ? RepeatWrapping : ClampToEdgeWrapping;
  tex.colorSpace = NoColorSpace;
  return tex;
}

/* ── етикети на полетата ─────────────────────────────────────────────────── */

/**
 * Избира разбивка на реда (1–3 реда) и размер на шрифта, който запълва кутията и
 * гарантирано се побира по ширина и височина — никое име не прелива.
 */
function fitText(
  ctx: CanvasRenderingContext2D,
  name: string,
  maxW: number,
  maxH: number,
  maxFont: number,
): { lines: string[]; font: number } {
  const base = 100;
  const fontStr = (f: number) => `800 ${f}px Manrope, system-ui, sans-serif`;
  const words = name.split(" ");
  const candidates: string[][] = [[name]];
  for (let k = 1; k < words.length; k++)
    candidates.push([words.slice(0, k).join(" "), words.slice(k).join(" ")]);
  if (words.length >= 3) {
    const a = Math.ceil(words.length / 3);
    candidates.push([
      words.slice(0, a).join(" "),
      words.slice(a, 2 * a).join(" "),
      words.slice(2 * a).join(" "),
    ]);
  }
  let best = { lines: [name], font: 8 };
  for (const lines of candidates) {
    ctx.font = fontStr(base);
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const f = Math.min(maxFont, (maxW / widest) * base, maxH / (lines.length * 1.18));
    if (f > best.font) best = { lines, font: f };
  }
  return best;
}

/** Мастилото на печата: по-тихо от екранния цвят, както излиза от офсет на кремава хартия. */
function printInk(hex: string): { top: string; bottom: string } {
  const c = new Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  const top = new Color().setHSL(hsl.h, Math.min(1, hsl.s * 0.98), Math.min(0.56, hsl.l * 0.88));
  const bottom = new Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.1), hsl.l * 0.72);
  return { top: top.getStyle(), bottom: bottom.getStyle() };
}

export interface LabelOpts {
  /** Размер на полето в единици на дъската (лице × дълбочина, преди завъртането). */
  lw: number;
  lh: number;
  /** Пиксели на единица. */
  k: number;
  anisotropy: number;
  /** Цвят на лентата за специални полета (корнер/шанс/данък…). */
  accent: string;
}

/** Етикет (име + цена), завъртян да се чете отвън дъската; платното е с пропорцията на полето. */
export function labelTexture(idx: number, side: number, o: LabelOpts): CanvasTexture {
  const tl = BOARD[idx]!;
  const corner = o.lw === o.lh;
  const W = Math.round(o.lw * o.k);
  const Hc = Math.round(o.lh * o.k);
  const odd = side % 2 === 1;
  const c = document.createElement("canvas");
  c.width = odd ? Hc : W;
  c.height = odd ? W : Hc;
  const ctx = c.getContext("2d")!;
  const sc = o.k / 180;

  ctx.save();
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((side * Math.PI) / 2);
  ctx.translate(-W / 2, -Hc / 2);

  // кремава хартия с леко влакно
  const paper = ctx.createLinearGradient(0, 0, 0, Hc);
  paper.addColorStop(0, "#f2e9d4");
  paper.addColorStop(1, "#e8ddc4");
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, Hc);
  ctx.strokeStyle = "rgba(90,66,36,0.045)";
  ctx.lineWidth = Math.max(1, sc * 0.8);
  let seed = idx * 977 + 13; // детерминирано влакно: същият етикет всеки път
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < (W * Hc) / 1100; i++) {
    const x = rnd() * W;
    const y = rnd() * Hc;
    const a = rnd() * Math.PI;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 7 * sc, y + Math.sin(a) * 7 * sc);
    ctx.stroke();
  }

  const banded = tl.type === "prop" || !corner;
  const bandHex = tl.type === "prop" ? (GROUP_COLORS[tl.group] ?? "#999") : o.accent;
  const bandH = banded ? Hc * 0.2 : 0;
  const inset = W * 0.065;

  if (corner) {
    // ъглово поле: печатна рамка и топъл тон от цвета на полето
    const wash = ctx.createRadialGradient(W / 2, Hc / 2, W * 0.1, W / 2, Hc / 2, W * 0.75);
    wash.addColorStop(0, "rgba(255,255,255,0)");
    wash.addColorStop(
      1,
      `${new Color(o.accent).getStyle().replace("rgb(", "rgba(").replace(")", ",0.30)")}`,
    );
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, W, Hc);
    ctx.strokeStyle = printInk(o.accent).bottom;
    ctx.lineWidth = 5 * sc;
    ctx.strokeRect(inset, inset, W - 2 * inset, Hc - 2 * inset);
    ctx.lineWidth = 1.5 * sc;
    ctx.strokeRect(inset * 1.5, inset * 1.5, W - 3 * inset, Hc - 3 * inset);
  } else if (banded) {
    const ink = printInk(bandHex);
    const g = ctx.createLinearGradient(0, 0, 0, bandH);
    g.addColorStop(0, ink.top);
    g.addColorStop(1, ink.bottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, bandH);
    ctx.fillStyle = "rgba(30,18,8,0.38)";
    ctx.fillRect(0, bandH - 2.5 * sc, W, 2.5 * sc);
    ctx.fillStyle = "rgba(255,250,235,0.35)";
    ctx.fillRect(0, bandH, W, 1.5 * sc);
    // тънка рамка под лентата, както на отпечатан картон
    ctx.strokeStyle = "rgba(70,48,24,0.30)";
    ctx.lineWidth = 1.5 * sc;
    ctx.strokeRect(inset, bandH + inset * 0.6, W - 2 * inset, Hc - bandH - inset * 1.6);
  }

  ctx.fillStyle = "#1a120a";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const top = banded ? bandH + inset * 1.2 : inset * 2;
  const bottom = tl.price > 0 ? Hc * 0.76 : Hc - inset * 2;
  const { lines, font } = fitText(ctx, tl.name, W * 0.8, (bottom - top) * 0.94, 96 * (o.k / 180));
  ctx.font = `800 ${font}px Manrope, system-ui, sans-serif`;
  const lh = font * 1.18;
  const cy = (top + bottom) / 2;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, cy - ((lines.length - 1) * lh) / 2 + i * lh));
  if (tl.price > 0) {
    ctx.strokeStyle = "rgba(106,68,33,0.5)";
    ctx.lineWidth = 1.5 * sc;
    ctx.beginPath();
    ctx.moveTo(W * 0.36, Hc * 0.81);
    ctx.lineTo(W * 0.64, Hc * 0.81);
    ctx.stroke();
    ctx.font = `800 ${54 * sc}px Manrope, system-ui, sans-serif`;
    ctx.fillStyle = "#6a4421";
    ctx.fillText(`${tl.price}`, W / 2, Hc * 0.89);
  }
  ctx.restore();

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.generateMipmaps = true; // остри и четими под ъгъл: мипове + анизотропия
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.anisotropy = o.anisotropy;
  return tex;
}

/* ── медальон в центъра ──────────────────────────────────────────────────── */

type PaintMode = "color" | "height" | "orm";

/**
 * Една рисунка → три карти: цвят, височина (релеф) и ORM (грапавост/металност). Златото е
 * метал и стои по-високо; абаносът и сукното са матови и по-ниско; буквите са най-високо.
 */
function paintMedallion(ctx: CanvasRenderingContext2D, S: number, mode: PaintMode): void {
  const R = S / 2;
  const cx = R;
  const cy = R;
  const F = (col: string, h: number, r: number, m: number): string =>
    mode === "color"
      ? col
      : mode === "height"
        ? `rgb(${(h * 255) | 0},${(h * 255) | 0},${(h * 255) | 0})`
        : `rgb(255,${(r * 255) | 0},${(m * 255) | 0})`;
  const GOLD = F("#cfa84e", 0.8, 0.26, 1);
  const EBONY = F("#1c130d", 0.55, 0.42, 0);
  const WHITE = F("#d6cdb4", 0.46, 0.72, 0);
  const GREEN = F("#27583a", 0.46, 0.74, 0);
  const RED = F("#86302a", 0.46, 0.74, 0);
  if (mode === "height") ctx.filter = `blur(${Math.max(0.6, S / 700)}px)`;

  const disc = (r: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  };
  ctx.fillStyle = EBONY;
  ctx.fillRect(0, 0, S, S);
  disc(R * 0.985, GOLD);
  disc(R * 0.945, EBONY);
  // перлен кант по абаносовия пръстен
  ctx.fillStyle = F("#cfa84e", 0.72, 0.3, 1);
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * R * 0.87, cy + Math.sin(a) * R * 0.87, R * 0.017, 0, Math.PI * 2);
    ctx.fill();
  }
  disc(R * 0.8, GOLD);

  // трицветно сукно в медальона
  const r0 = R * 0.785;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r0, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = WHITE;
  ctx.fillRect(0, cy - r0, S, (2 * r0) / 3);
  ctx.fillStyle = GREEN;
  ctx.fillRect(0, cy - r0 / 3, S, (2 * r0) / 3);
  ctx.fillStyle = RED;
  ctx.fillRect(0, cy + r0 / 3, S, (2 * r0) / 3);
  if (mode !== "orm") {
    // гилоше: тънки концентрични линии — гравирано и в цвета, и в релефа
    ctx.strokeStyle = mode === "color" ? "rgba(0,0,0,0.07)" : "rgba(0,0,0,0.12)";
    ctx.lineWidth = Math.max(1, S / 700);
    for (let r = r0 * 0.12; r < r0; r += r0 * 0.045) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();

  // звезди над и под лентата
  const star = (x: number, y: number, r: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r : r * 0.42;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  };
  star(cx, cy - R * 0.54, R * 0.075, EBONY);
  star(cx, cy + R * 0.56, R * 0.075, GOLD);

  // лента с надпис
  const rw = R * 1.42;
  const rh = R * 0.58;
  ctx.fillStyle = EBONY;
  ctx.fillRect(cx - rw / 2, cy - rh / 2, rw, rh);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = R * 0.012;
  ctx.strokeRect(cx - rw / 2 + R * 0.03, cy - rh / 2 + R * 0.03, rw - R * 0.06, rh - R * 0.06);
  ctx.fillStyle = F("#e2bf6a", 0.97, 0.24, 1);
  ctx.font = `900 ${S * 0.13}px "Playfair Display", Georgia, serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (mode === "height") {
    ctx.shadowColor = "rgba(255,255,255,0.9)";
    ctx.shadowBlur = S * 0.006;
  }
  (ctx as unknown as { letterSpacing: string }).letterSpacing = `${S * 0.006}px`;
  ctx.fillText("МАГНАТ", cx, cy + S * 0.006);
  ctx.filter = "none";
}

export interface MedallionMaps {
  map: CanvasTexture;
  normalMap: CanvasTexture;
  ormMap: CanvasTexture;
}

/** Медальонът като три карти; `S` е размерът на цветната карта (релефът е на 3/4 от него). */
export function medallionMaps(S: number, anisotropy: number): MedallionMaps {
  const draw = (size: number, mode: PaintMode): HTMLCanvasElement => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    paintMedallion(c.getContext("2d")!, size, mode);
    return c;
  };
  const map = new CanvasTexture(draw(S, "color"));
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = anisotropy;
  const normalMap = heightToNormal(draw(Math.round(S * 0.75), "height"), 3.2, false);
  normalMap.anisotropy = anisotropy;
  const ormMap = new CanvasTexture(draw(Math.round(S / 2), "orm"));
  ormMap.colorSpace = NoColorSpace;
  return { map, normalMap, ormMap };
}

/* ── зар и контактна сянка ───────────────────────────────────────────────── */

const PIP: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [
    [0.27, 0.27],
    [0.73, 0.73],
  ],
  3: [
    [0.27, 0.27],
    [0.5, 0.5],
    [0.73, 0.73],
  ],
  4: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  5: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.5, 0.5],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  6: [
    [0.27, 0.25],
    [0.73, 0.25],
    [0.27, 0.5],
    [0.73, 0.5],
    [0.27, 0.75],
    [0.73, 0.75],
  ],
};

/** Шестте лица: слонова кост с издълбани точки (цвят + нормали на вдлъбнатините). */
export function dieFaces(S: number): { map: CanvasTexture; normalMap: CanvasTexture }[] {
  return [1, 2, 3, 4, 5, 6].map((v) => {
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S * 0.75);
    g.addColorStop(0, "#f4eddb");
    g.addColorStop(1, "#dfd3b8");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    for (const [px, py] of PIP[v]!) {
      const pg = ctx.createRadialGradient(px * S, py * S, 0, px * S, py * S, S * 0.105);
      pg.addColorStop(0, "#120a08");
      pg.addColorStop(0.8, "#2a1a14");
      pg.addColorStop(1, "#4a342a");
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(px * S, py * S, S * 0.105, 0, Math.PI * 2);
      ctx.fill();
    }
    const map = new CanvasTexture(c);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    const normalMap = heightToNormal(
      heightCanvas(128, (u, w) => {
        let h = 0.62;
        for (const [px, py] of PIP[v]!) {
          const d = Math.hypot(u - px, w - py) / 0.105;
          if (d < 1) h -= 0.42 * (1 - d * d) ** 0.7; // чаша: стръмна при ръба, плоска на дъното
        }
        return h;
      }),
      3.0,
      false,
    );
    return { map, normalMap };
  });
}

/** Мека кръгла сянка под сграда: приземява миниатюрата върху картона. */
export function blobTexture(): CanvasTexture {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, "rgba(10,6,2,0.55)");
  g.addColorStop(0.45, "rgba(10,6,2,0.38)");
  g.addColorStop(1, "rgba(10,6,2,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}
