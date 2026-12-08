import * as THREE from "three";
import type { Garment, PhotoMapping, Side } from "../garment/garment";
import { TorsoShape, YOKE_SIGMA } from "../garment/geometry";
import {
  MANNEQUIN,
  MANNEQUIN_ARM,
  MANNEQUIN_TORSO,
} from "../garment/mannequin";
import type { GarmentSpec, Neckline } from "../garment/spec";
import {
  analyzeGarment,
  SLEEVE_BINS,
  type GarmentLayout,
  type SleeveLayout,
} from "./analyze";
import { buildAtlas, type Atlas } from "./atlas";
import { loadImage, segmentGarmentAuto, type Cutout } from "./segment";

/**
 * Foto de producto 2D → prenda 3D lista para el probador.
 *
 *   foto ─► recorte (segment) ─► contorno (analyze) ─► medidas (spec)
 *        └► textura (atlas) ─► mapeo UV sobre la malla paramétrica
 *
 * El truco para que la foto "encaje" en 3D: la malla se evalúa una vez sobre
 * el maniquí canónico de frente y cada vértice se proyecta en la foto fila a
 * fila (cuello, hombros y bajo de la malla ↔ cuello, hombros y bajo de la
 * foto; bordes de la malla ↔ bordes de la silueta). Esas UV son fijas: en el
 * probador la malla se deforma con el cuerpo y la foto va con ella.
 */

/** Lo que la tienda sabe del producto y la foto no dice con seguridad. */
export interface ScanHints {
  /** Corte: "Ajustado", "Regular", "Oversize"… */
  fit?: string;
  neckline?: Neckline;
  hood?: boolean;
  placket?: boolean;
  ribbedBands?: boolean;
  /** Fuerza manga (0..1) si la foto no la deja clara (p. ej. mangas dobladas). */
  sleeve?: number;
}

export interface ScanResult {
  garment: Garment;
  cutout: Cutout;
  layout: GarmentLayout;
  atlas: Atlas;
  /** Ancho de hombros estimado en px de la imagen de trabajo. */
  shoulderPx: number;
  ms: number;
}

const FIT_EASE: Record<string, number> = {
  ajustado: 0.03,
  slim: 0.03,
  regular: 0.07,
  relaxed: 0.12,
  oversize: 0.17,
};

export async function scanGarment(
  id: string,
  source: Blob | string | ImageBitmap | HTMLImageElement,
  hints: ScanHints = {},
  options: { ml?: boolean } = {},
): Promise<ScanResult> {
  const image = await loadImage(source);
  const t0 = performance.now();
  // El segmentador de IA (MediaPipe + modelo de 6 MB) se descarga solo si hace falta.
  const ml =
    options.ml === false
      ? undefined
      : (c: HTMLCanvasElement, pts: { x: number; y: number }[]) =>
          import("./objectSegmenter").then((m) => m.segmentObject(c, pts));
  const cutout = await segmentGarmentAuto(image, ml);
  const layout = analyzeGarment(cutout);
  const atlas = buildAtlas(cutout, layout);
  const { spec, shoulderPx } = estimateSpec(cutout, layout, hints);
  const photo = buildMapping(layout, atlas, spec);
  return {
    garment: { id, spec, photo },
    cutout,
    layout,
    atlas,
    shoulderPx,
    ms: performance.now() - t0,
  };
}

// Caché por producto/color: escanear lleva ~100 ms y las texturas pesan.
const cache = new Map<string, Promise<ScanResult>>();
export function scanCached(
  id: string,
  url: string,
  hints?: ScanHints,
): Promise<ScanResult> {
  let p = cache.get(id);
  if (!p) {
    p = scanGarment(id, url, hints);
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

function estimateSpec(
  cut: Cutout,
  L: GarmentLayout,
  hints: ScanHints,
): { spec: GarmentSpec; shoulderPx: number } {
  const fitKey = (hints.fit ?? "regular").toLowerCase();
  const ease = FIT_EASE[fitKey] ?? 0.07;
  const harm = (L.armL + L.armR) / 2;

  // Ancho de hombro: el pecho del maniquí mide ~0.49·SW, más la holgura.
  // (calibrado con prendas de recetas conocidas: la foto aplana el pecho y lo
  // ensancha ~18 % respecto al contorno visto de frente en 3D)
  const chestFactor = 0.49 * (1 + 0.6 * ease) + 0.12 * ease;
  const sw = Math.max(8, (harm / chestFactor) * 1.18);

  const length = THREE.MathUtils.clamp(
    (L.yHem - L.yShoulder) / (MANNEQUIN_TORSO * sw),
    0.6,
    1.25,
  );

  let sleeve = 0;
  const sleeves = [L.sleeveImgL, L.sleeveImgR].filter(
    (s): s is SleeveLayout => !!s,
  );
  if (sleeves.length) {
    const len = Math.max(...sleeves.map((s) => s.length));
    // La manga se mide desde la sisa; la del motor, desde el hombro (+0.19).
    sleeve = THREE.MathUtils.clamp(
      len / (MANNEQUIN_ARM * sw) + 0.19,
      0.22,
      1.05,
    );
  }
  if (hints.sleeve !== undefined) sleeve = hints.sleeve;

  // Vuelo: cuánto se abre el bajo respecto a la cintura (medianas de varias
  // filas, para que un bajo con sombra o un lazo no lo disparen).
  const span = L.yHem - L.yArmpit;
  const halfWidths = (f0: number, f1: number) => {
    const v: number[] = [];
    for (
      let y = Math.round(L.yArmpit + span * f0);
      y <= L.yArmpit + span * f1;
      y++
    ) {
      const hw = (L.edgeR[y] - L.edgeL[y]) / 2;
      if (Number.isFinite(hw)) v.push(hw);
    }
    v.sort((p, q) => p - q);
    return v.length ? v[v.length >> 1] : NaN;
  };
  const waist = halfWidths(0.45, 0.62);
  const hemHalf = halfWidths(0.86, 0.95);
  const hemFlare =
    Number.isFinite(waist) && Number.isFinite(hemHalf)
      ? THREE.MathUtils.clamp((hemHalf - waist) / sw - 0.03, 0, 0.12)
      : 0;

  const shirttail = L.yHem - L.ySideHem > sw * 0.07;
  const dropShoulder = fitKey === "oversize" ? 0.6 : 0;

  const spec: GarmentSpec = {
    sleeve,
    length,
    ease,
    hemFlare,
    dropShoulder,
    neckline: hints.neckline ?? (sleeve === 0 ? "scoop" : "crew"),
    strapWidth: L.sleeveless
      ? THREE.MathUtils.clamp(L.strap / sw, 0.05, 0.12)
      : undefined,
    shirttail,
    ribbedBands: hints.ribbedBands,
    hood: hints.hood,
    placket: hints.placket,
    stiffness: 0.35,
    fabric: {
      pattern: "jersey",
      color: torsoColor(cut, L),
      roughness: 0.9,
      sheen: 0.4,
    },
  };
  return { spec, shoulderPx: sw };
}

function torsoColor(cut: Cutout, L: GarmentLayout): string {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let y = Math.round(L.yArmpit); y < L.yHem; y += 3) {
    const a = L.edgeL[y];
    const b = L.edgeR[y];
    if (!Number.isFinite(a)) continue;
    for (
      let x = Math.round(a + (b - a) * 0.15);
      x < a + (b - a) * 0.85;
      x += 3
    ) {
      const i = (y * cut.width + x) * 4;
      rs.push(cut.rgba[i]);
      gs.push(cut.rgba[i + 1]);
      bs.push(cut.rgba[i + 2]);
    }
  }
  const med = (v: number[]) =>
    v.length ? [...v].sort((p, q) => p - q)[v.length >> 1] : 128;
  return `#${[med(rs), med(gs), med(bs)].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}

function buildMapping(
  L: GarmentLayout,
  atlas: Atlas,
  spec: GarmentSpec,
): PhotoMapping {
  const shape = new TorsoShape();
  shape.configure(MANNEQUIN, {
    ease: spec.ease,
    hemFlare: spec.hemFlare,
    dropShoulder: spec.dropShoulder,
    length: spec.length,
    ribbedBands: !!spec.ribbedBands,
    scale: 1,
    useSilhouette: false,
  });
  const p = new THREE.Vector3();
  const halfAt = (sigma: number) => {
    shape.eval(0.25, sigma, p);
    const a = Math.abs(p.x - MANNEQUIN.shoulderMid.x);
    shape.eval(0.75, sigma, p);
    return Math.max(1e-3, (a + Math.abs(p.x - MANNEQUIN.shoulderMid.x)) / 2);
  };
  shape.eval(0.5, 0, p);
  const Yn = p.y;
  shape.eval(0.5, YOKE_SIGMA, p);
  const Ys = p.y;
  shape.eval(0.25, 1, p);
  const Yh = p.y;
  const aS = halfAt(YOKE_SIGMA);

  // Altura de la malla canónica → fila de la foto (tramos lineales).
  const photoY = (Y: number) =>
    Y >= Ys
      ? L.yShoulder +
        ((Y - Ys) / Math.max(1e-3, Yn - Ys)) * (L.yNeck - L.yShoulder)
      : L.yShoulder +
        ((Ys - Y) / Math.max(1e-3, Ys - Yh)) * (L.yHem - L.yShoulder);

  const edgeAt = (edge: Float32Array, y: number) => {
    const i = THREE.MathUtils.clamp(Math.round(y), 0, edge.length - 1);
    return edge[i];
  };

  const toUV = (x: number, y: number, back: boolean): [number, number] => {
    const u = (x - atlas.cropX + (back ? atlas.cropW : 0)) / (atlas.cropW * 2);
    const v = 1 - (y - atlas.cropY) / atlas.cropH;
    return [
      THREE.MathUtils.clamp(u, back ? 0.5 : 0, back ? 1 : 0.5),
      THREE.MathUtils.clamp(v, 0, 1),
    ];
  };

  // Un 3 % hacia dentro: el borde de la foto suele estar en sombra o con halo.
  const INSET = 0.97;

  const torsoUV = (
    u: number,
    sigma: number,
    front: boolean,
  ): [number, number] => {
    shape.eval(u, sigma, p);
    const X = p.x - MANNEQUIN.shoulderMid.x;
    const y = photoY(p.y);
    let x: number;
    if (sigma < YOKE_SIGMA) {
      // Canesú: escala uniforme a partir de la anchura en la sisa.
      const k = X < 0 ? L.armL / aS : L.armR / aS;
      x = L.cx + X * k * INSET;
    } else {
      const xi = THREE.MathUtils.clamp(X / halfAt(sigma), -1, 1) * INSET;
      x =
        xi < 0
          ? L.cx + xi * (L.cx - edgeAt(L.edgeL, y))
          : L.cx + xi * (edgeAt(L.edgeR, y) - L.cx);
    }
    return toUV(x, y, !front);
  };

  const sleeveUV = (side: Side, q: number, theta: number): [number, number] => {
    // La izquierda de quien la lleva sale a la derecha de la imagen.
    const s =
      side === "left"
        ? (L.sleeveImgR ?? L.sleeveImgL)
        : (L.sleeveImgL ?? L.sleeveImgR);
    if (!s) {
      // Sin manga en la foto (p. ej. dobladas por detrás): tela de la espalda.
      const px = atlas.patch.x + atlas.patch.size / 2;
      const py = atlas.patch.y + atlas.patch.size / 2;
      return toUV(
        px + Math.sin(theta) * atlas.patch.size * 0.4,
        py + q * atlas.patch.size * 0.4,
        true,
      );
    }
    const mirrored = (side === "left") !== (s === L.sleeveImgR);
    const along = THREE.MathUtils.clamp(q, 0, 1) * s.length * 0.97;
    const k = THREE.MathUtils.clamp(
      (along / s.length) * SLEEVE_BINS,
      0,
      SLEEVE_BINS - 1,
    );
    const i0 = Math.floor(k);
    const i1 = Math.min(SLEEVE_BINS - 1, i0 + 1);
    const t = k - i0;
    const wOut = THREE.MathUtils.lerp(s.wOut[i0], s.wOut[i1], t);
    const wIn = THREE.MathUtils.lerp(s.wIn[i0], s.wIn[i1], t);
    // θ = ±π/2 son los costados de la manga; con el barrido del motor, +π/2
    // queda hacia fuera en el brazo izquierdo y hacia dentro en el derecho.
    let f = Math.sin(theta) * (side === "left" ? 1 : -1);
    if (mirrored) f = -f;
    const off = (f > 0 ? f * wOut : f * wIn) * INSET;
    const x = s.root[0] + s.axis[0] * along + s.out[0] * off;
    const y = s.root[1] + s.axis[1] * along + s.out[1] * off;
    return toUV(x, y, false);
  };

  return { atlas: atlas.canvas, torsoUV, sleeveUV };
}

/** Dibuja el análisis sobre la foto (para el inspector y las pruebas). */
export function drawScanDebug(
  result: ScanResult,
  canvas: HTMLCanvasElement,
): void {
  const { cutout: cut, layout: L } = result;
  canvas.width = cut.width;
  canvas.height = cut.height;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(cut.width, cut.height);
  for (let i = 0; i < cut.width * cut.height; i++) {
    const a = cut.alpha[i] / 255;
    img.data[i * 4] = cut.rgba[i * 4] * a + 40 * (1 - a);
    img.data[i * 4 + 1] = cut.rgba[i * 4 + 1] * a + 44 * (1 - a);
    img.data[i * 4 + 2] = cut.rgba[i * 4 + 2] * a + 60 * (1 - a);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.lineWidth = Math.max(1.5, cut.width / 400);
  const hline = (y: number, color: string, label: string) => {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(L.bbox.x0 - 10, y);
    ctx.lineTo(L.bbox.x1 + 10, y);
    ctx.stroke();
    ctx.font = `${Math.round(cut.width / 45)}px sans-serif`;
    ctx.fillText(label, L.bbox.x1 + 12, y + 4);
  };
  hline(L.yNeck, "#7cf", "cuello");
  hline(L.yShoulder, "#fc6", "hombros");
  hline(L.yArmpit, "#f8a", "axilas");
  hline(L.yHem, "#8f8", "bajo");
  ctx.strokeStyle = "#fff";
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(L.cx, L.bbox.y0);
  ctx.lineTo(L.cx, L.bbox.y1);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = "#f5d";
  for (const edge of [L.edgeL, L.edgeR]) {
    ctx.beginPath();
    for (let y = Math.round(L.yNeck); y <= L.yHem; y++) {
      if (!Number.isFinite(edge[y])) continue;
      if (y === Math.round(L.yNeck)) ctx.moveTo(edge[y], y);
      else ctx.lineTo(edge[y], y);
    }
    ctx.stroke();
  }
  for (const s of [L.sleeveImgL, L.sleeveImgR]) {
    if (!s) continue;
    ctx.strokeStyle = "#ff5";
    ctx.beginPath();
    ctx.moveTo(s.root[0], s.root[1]);
    ctx.lineTo(
      s.root[0] + s.axis[0] * s.length,
      s.root[1] + s.axis[1] * s.length,
    );
    ctx.stroke();
    ctx.strokeStyle = "#5ff";
    ctx.beginPath();
    for (let k = 0; k < SLEEVE_BINS; k++) {
      const a = ((k + 0.5) / SLEEVE_BINS) * s.length;
      const bx = s.root[0] + s.axis[0] * a;
      const by = s.root[1] + s.axis[1] * a;
      ctx.moveTo(bx - s.out[0] * s.wIn[k], by - s.out[1] * s.wIn[k]);
      ctx.lineTo(bx + s.out[0] * s.wOut[k], by + s.out[1] * s.wOut[k]);
    }
    ctx.stroke();
  }
  const pt = result.atlas.patch;
  ctx.strokeStyle = "#0f0";
  ctx.strokeRect(pt.x, pt.y, pt.size, pt.size);
}
