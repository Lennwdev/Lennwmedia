/**
 * Recorte de la prenda en una foto de producto (fondo liso, típico de
 * e-commerce: plano cenital o maniquí invisible).
 *
 * 1. Si la imagen ya trae transparencia (PNG recortado), se usa tal cual.
 * 2. Si no, se modela el fondo con los píxeles del borde y se inunda desde
 *    fuera: un píxel es fondo si se parece al color del fondo o continúa un
 *    degradado suave del vecino ya marcado (sombras de estudio, viñeteado).
 * 3. Limpieza: componente conexa mayor, apertura morfológica y borde suave.
 *
 * En producción, si las fotos son difíciles (fondos con textura, prendas del
 * color del fondo), este paso se sustituye por un modelo de segmentación
 * (p. ej. un U²-Net/BiRefNet en el backend o en ONNX Runtime Web).
 */

export interface Cutout {
  width: number;
  height: number;
  /** Píxeles RGBA de la foto a la resolución de trabajo. */
  rgba: Uint8ClampedArray;
  /** Máscara binaria de la prenda (1 = prenda). */
  mask: Uint8Array;
  /** Alfa suavizado (0..255) para componer sin dientes de sierra. */
  alpha: Uint8ClampedArray;
  /** Color del fondo estimado (o null si la foto traía transparencia). */
  background: [number, number, number] | null;
  /** Método usado: transparencia, color de fondo o modelo de IA. */
  method: 'alpha' | 'color' | 'ml';
  /** Lienzo de trabajo (para el segmentador de IA). */
  canvas: HTMLCanvasElement;
}

export const WORK_SIZE = 1024;

export async function loadImage(source: Blob | string | ImageBitmap | HTMLImageElement): Promise<ImageBitmap | HTMLImageElement> {
  if (source instanceof Blob) return createImageBitmap(source);
  if (typeof source === 'string') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.src = source;
    await img.decode();
    return img;
  }
  return source;
}

/**
 * Recorte completo: por color y, si no es fiable, con el segmentador de IA.
 * `ml` permite inyectar el segmentador (y desactivarlo en pruebas).
 */
export async function segmentGarmentAuto(
  image: ImageBitmap | HTMLImageElement,
  ml?: (canvas: HTMLCanvasElement, points: { x: number; y: number }[]) => Promise<Uint8Array | null>,
): Promise<Cutout> {
  const cut = segmentGarment(image);
  if (!ml || cut.method !== 'color' || clearlySeparated(cut)) return cut;
  // Trazo sobre la prenda: cruz en el centro de la foto (las fotos de producto
  // centran la prenda).
  const pts: { x: number; y: number }[] = [];
  for (let k = 0; k <= 8; k++) pts.push({ x: 0.5, y: 0.3 + (k / 8) * 0.4 });
  for (let k = 0; k <= 6; k++) pts.push({ x: 0.38 + (k / 6) * 0.24, y: 0.45 });
  const mask = await ml(cut.canvas, pts).catch(() => null);
  if (!mask || !mlAddsGarment(cut, mask)) return cut;
  return finishCutout(cut.canvas, cut.rgba, cut.width, cut.height, mask, cut.background, 'ml');
}

/**
 * La prenda se distingue claramente del fondo: buena parte de la imagen y un
 * color lejano al del fondo. Entonces el recorte por color (más nítido) basta.
 */
function clearlySeparated(cut: Cutout): boolean {
  const n = cut.width * cut.height;
  let area = 0;
  const d: number[] = [];
  const [br, bg, bb] = cut.background!;
  for (let i = 0; i < n; i++) {
    if (!cut.mask[i]) continue;
    area++;
    if (i % 7 === 0) d.push(colorDist(cut.rgba[i * 4], cut.rgba[i * 4 + 1], cut.rgba[i * 4 + 2], br, bg, bb));
  }
  // Además, poca prenda del color del fondo (rayas crudas, detalles blancos).
  const nearBg = d.filter((v) => v < 20).length / Math.max(1, d.length);
  return area > n * 0.12 && median(d) > 45 && nearBg < 0.1;
}

/**
 * ¿Lo que el modelo añade al recorte por color es prenda o fondo? El fondo de
 * estudio es plano y de su color exacto; una prenda clara tiene textura,
 * sombras y un tono algo distinto.
 */
function mlAddsGarment(cut: Cutout, ml: Uint8Array): boolean {
  const n = cut.width * cut.height;
  const [br, bg, bb] = cut.background!;
  let mlArea = 0;
  let extra = 0;
  let sumD = 0;
  let sumL = 0;
  let sumL2 = 0;
  for (let i = 0; i < n; i++) {
    if (!ml[i]) continue;
    mlArea++;
    if (cut.mask[i]) continue;
    extra++;
    const r = cut.rgba[i * 4];
    const g = cut.rgba[i * 4 + 1];
    const b = cut.rgba[i * 4 + 2];
    sumD += colorDist(r, g, b, br, bg, bb);
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    sumL += l;
    sumL2 += l * l;
  }
  if (mlArea < n * 0.06) return false;
  if (extra < n * 0.01) return false; // no aporta nada: el de color es más nítido
  const meanD = sumD / extra;
  const std = Math.sqrt(Math.max(0, sumL2 / extra - (sumL / extra) ** 2));
  if (typeof location !== 'undefined' && location.search.includes('scandebug')) {
    console.log('[segment] ML extra', (extra / n).toFixed(3), 'dist', meanD.toFixed(2), 'std', std.toFixed(2));
  }
  return meanD > 3.5 || std > 2.5;
}

export function segmentGarment(image: ImageBitmap | HTMLImageElement): Cutout {
  const iw = 'naturalWidth' in image ? image.naturalWidth : image.width;
  const ih = 'naturalHeight' in image ? image.naturalHeight : image.height;
  const k = Math.min(1, WORK_SIZE / Math.max(iw, ih));
  const width = Math.max(8, Math.round(iw * k));
  const height = Math.max(8, Math.round(ih * k));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, width, height);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const n = width * height;

  const mask: Uint8Array = new Uint8Array(n);
  let background: [number, number, number] | null = null;

  // ¿Trae transparencia útil?
  let transparent = 0;
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3] < 128) transparent++;
  if (transparent > n * 0.05) {
    for (let i = 0; i < n; i++) mask[i] = rgba[i * 4 + 3] >= 128 ? 1 : 0;
  } else {
    background = floodBackground(rgba, width, height, mask);
  }
  return finishCutout(canvas, rgba, width, height, mask, background, background ? 'color' : 'alpha');
}

function finishCutout(
  canvas: HTMLCanvasElement,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  raw: Uint8Array,
  background: [number, number, number] | null,
  method: Cutout['method'],
): Cutout {
  let mask = largestComponent(raw, width, height);
  mask = open(mask, width, height);
  mask = fillHoles(mask, width, height, rgba, background);
  const alpha = softEdge(mask, width, height);
  return { width, height, rgba, mask, alpha, background, method, canvas };
}

function floodBackground(rgba: Uint8ClampedArray, w: number, h: number, mask: Uint8Array): [number, number, number] {
  // Modelo del fondo: mediana de los píxeles del borde.
  const border: number[][] = [];
  const pushPx = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    border.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
  };
  for (let x = 0; x < w; x += 2) {
    pushPx(x, 0);
    pushPx(x, h - 1);
  }
  for (let y = 0; y < h; y += 2) {
    pushPx(0, y);
    pushPx(w - 1, y);
  }
  const med = [0, 1, 2].map((c) => median(border.map((p) => p[c]))) as [number, number, number];
  const dists = border.map((p) => colorDist(p[0], p[1], p[2], med[0], med[1], med[2]));
  const spread = median(dists);
  // Fondos de estudio muy limpios → umbral estricto (prendas blancas sobre blanco).
  const tGlobal = Math.min(60, Math.max(7, spread * 3 + 7));
  const tLocal = 3.5;

  // Barrera de bordes: el relleno no cruza contornos marcados (Sobel en luminancia).
  const lum = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) lum[p] = 0.299 * rgba[p * 4] + 0.587 * rgba[p * 4 + 1] + 0.114 * rgba[p * 4 + 2];
  const edge = new Uint8Array(w * h);
  const gThresh = Math.max(10, spread * 4);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const gx = lum[p - w + 1] + 2 * lum[p + 1] + lum[p + w + 1] - lum[p - w - 1] - 2 * lum[p - 1] - lum[p + w - 1];
      const gy = lum[p + w - 1] + 2 * lum[p + w] + lum[p + w + 1] - lum[p - w - 1] - 2 * lum[p - w] - lum[p - w + 1];
      if (Math.hypot(gx, gy) / 4 > gThresh) edge[p] = 1;
    }

  // Inundación desde el borde (BFS). 1 = fondo durante el relleno.
  const bg = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const seed = (x: number, y: number) => {
    const p = y * w + x;
    if (bg[p]) return;
    const i = p * 4;
    if (colorDist(rgba[i], rgba[i + 1], rgba[i + 2], med[0], med[1], med[2]) < tGlobal * 1.6) {
      bg[p] = 1;
      queue[tail++] = p;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x, 0);
    seed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    seed(0, y);
    seed(w - 1, y);
  }
  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    const y = (p - x) / w;
    const i = p * 4;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    for (let d = 0; d < 4; d++) {
      const nx = d === 0 ? x - 1 : d === 1 ? x + 1 : x;
      const ny = d === 2 ? y - 1 : d === 3 ? y + 1 : y;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const q = ny * w + nx;
      if (bg[q]) continue;
      const j = q * 4;
      const dg = colorDist(rgba[j], rgba[j + 1], rgba[j + 2], med[0], med[1], med[2]);
      const dl = colorDist(rgba[j], rgba[j + 1], rgba[j + 2], r, g, b);
      if (edge[q] && dg > tGlobal * 0.5) continue;
      if (dg < tGlobal || (dl < tLocal && dg < tGlobal * 1.8)) {
        bg[q] = 1;
        queue[tail++] = q;
      }
    }
  }
  for (let p = 0; p < w * h; p++) mask[p] = bg[p] ? 0 : 1;
  return med;
}

/** Distancia de color con pesos perceptivos aproximados. */
function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const rm = (r1 + r2) / 2;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db) / 3;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function largestComponent(mask: Uint8Array, w: number, h: number): Uint8Array {
  const label = new Int32Array(w * h);
  const queue = new Int32Array(w * h);
  let best = 0;
  let bestSize = 0;
  let next = 1;
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || label[s]) continue;
    const id = next++;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    label[s] = id;
    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      if (x > 0 && mask[p - 1] && !label[p - 1]) (label[p - 1] = id), (queue[tail++] = p - 1);
      if (x < w - 1 && mask[p + 1] && !label[p + 1]) (label[p + 1] = id), (queue[tail++] = p + 1);
      if (p >= w && mask[p - w] && !label[p - w]) (label[p - w] = id), (queue[tail++] = p - w);
      if (p < w * (h - 1) && mask[p + w] && !label[p + w]) (label[p + w] = id), (queue[tail++] = p + w);
    }
    if (tail > bestSize) {
      bestSize = tail;
      best = id;
    }
  }
  const out = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) out[p] = label[p] === best ? 1 : 0;
  return out;
}

/** Erosión + dilatación 3×3: quita pelusas del borde sin mover el contorno. */
function open(mask: Uint8Array, w: number, h: number): Uint8Array {
  const morph = (src: Uint8Array, erode: boolean) => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = erode ? 1 : 0;
        for (let dy = -1; dy <= 1 && v === (erode ? 1 : 0); dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = Math.min(w - 1, Math.max(0, x + dx));
            const ny = Math.min(h - 1, Math.max(0, y + dy));
            const m = src[ny * w + nx];
            if (erode && !m) {
              v = 0;
              break;
            }
            if (!erode && m) {
              v = 1;
              break;
            }
          }
        out[y * w + x] = v;
      }
    return out;
  };
  return morph(morph(mask, true), false);
}

/**
 * Agujeros interiores pequeños (pliegues, ojales, brillos) pasan a ser prenda.
 * Los grandes con color de fondo se respetan: son huecos reales, como el que
 * queda entre una manga y el cuerpo cuando el puño toca el bajo.
 */
function fillHoles(
  mask: Uint8Array,
  w: number,
  h: number,
  rgba: Uint8ClampedArray,
  background: [number, number, number] | null,
): Uint8Array {
  const out = Uint8Array.from(mask);
  const seen = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let maskArea = 0;
  for (let p = 0; p < w * h; p++) maskArea += mask[p];
  for (let s = 0; s < w * h; s++) {
    if (mask[s] || seen[s]) continue;
    let head = 0;
    let tail = 0;
    let touchesBorder = false;
    let sumD = 0;
    queue[tail++] = s;
    seen[s] = 1;
    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesBorder = true;
      if (background) sumD += colorDist(rgba[p * 4], rgba[p * 4 + 1], rgba[p * 4 + 2], background[0], background[1], background[2]);
      if (x > 0 && !mask[p - 1] && !seen[p - 1]) (seen[p - 1] = 1), (queue[tail++] = p - 1);
      if (x < w - 1 && !mask[p + 1] && !seen[p + 1]) (seen[p + 1] = 1), (queue[tail++] = p + 1);
      if (y > 0 && !mask[p - w] && !seen[p - w]) (seen[p - w] = 1), (queue[tail++] = p - w);
      if (y < h - 1 && !mask[p + w] && !seen[p + w]) (seen[p + w] = 1), (queue[tail++] = p + w);
    }
    if (touchesBorder) continue;
    const small = tail < maskArea * 0.004;
    const notBackground = background ? sumD / tail > 25 : false;
    if (small || notBackground) for (let i = 0; i < tail; i++) out[queue[i]] = 1;
  }
  return out;
}

function softEdge(mask: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = Math.min(w - 1, Math.max(0, x + dx));
          const ny = Math.min(h - 1, Math.max(0, y + dy));
          s += mask[ny * w + nx];
        }
      out[y * w + x] = (s / 9) * 255;
    }
  return out;
}
