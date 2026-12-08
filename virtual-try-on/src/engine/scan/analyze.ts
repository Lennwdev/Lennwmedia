import type { Cutout } from './segment';

/**
 * Lectura del contorno de una prenda superior fotografiada de frente.
 * Todas las medidas están en píxeles de la imagen de trabajo; "izquierda" y
 * "derecha" son de la imagen (la manga derecha de la imagen es la izquierda
 * de quien la lleva).
 */
export interface SleeveLayout {
  /** Centro de la sisa (raíz de la manga). */
  root: [number, number];
  /** Dirección de la manga (unitaria, hacia el puño). */
  axis: [number, number];
  /** Perpendicular unitaria que apunta hacia fuera del cuerpo. */
  out: [number, number];
  /** Largo desde la sisa hasta el puño. */
  length: number;
  /** Semiancho hacia fuera / hacia dentro en SLEEVE_BINS tramos. */
  wOut: Float32Array;
  wIn: Float32Array;
  pixels: number;
}

export interface GarmentLayout {
  width: number;
  height: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  /** Eje vertical de la prenda. */
  cx: number;
  /** Parte más alta del cuello (cuello trasero o capucha). */
  yNeck: number;
  /** Línea de hombros (costura hombro-manga). */
  yShoulder: number;
  /** Altura de las axilas (donde la manga se separa del cuerpo). */
  yArmpit: number;
  /** Bajo en el centro y en los costados. */
  yHem: number;
  ySideHem: number;
  /** Bordes del cuerpo (sin mangas) en cada fila de la imagen. */
  edgeL: Float32Array;
  edgeR: Float32Array;
  /** Semianchos del cuerpo en la sisa (lado izquierdo y derecho de la imagen). */
  armL: number;
  armR: number;
  sleeveless: boolean;
  /** Mangas por lado de la imagen. */
  sleeveImgL: SleeveLayout | null;
  sleeveImgR: SleeveLayout | null;
  /** Ancho de tirante (prendas sin manga), en px. */
  strap: number;
}

export const SLEEVE_BINS = 24;

export function analyzeGarment(cut: Cutout): GarmentLayout {
  const { width: w, height: h, mask } = cut;

  // Caja y tramos por fila.
  let x0 = w;
  let x1 = -1;
  let y0 = h;
  let y1 = -1;
  const runs: [number, number][][] = [];
  for (let y = 0; y < h; y++) {
    const row: [number, number][] = [];
    let start = -1;
    for (let x = 0; x <= w; x++) {
      const m = x < w ? mask[y * w + x] : 0;
      if (m && start < 0) start = x;
      if (!m && start >= 0) {
        row.push([start, x - 1]);
        start = -1;
      }
    }
    runs.push(row);
    if (row.length) {
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      x0 = Math.min(x0, row[0][0]);
      x1 = Math.max(x1, row[row.length - 1][1]);
    }
  }
  if (y1 < 0) throw new Error('No se ha encontrado ninguna prenda en la imagen.');
  const bh = y1 - y0 + 1;
  const bw = x1 - x0 + 1;

  const runAt = (y: number, x: number): [number, number] | null => {
    if (y < 0 || y >= h) return null;
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (const r of runs[y]) {
      const d = x < r[0] ? r[0] - x : x > r[1] ? x - r[1] : 0;
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    return bestD <= bw * 0.08 ? best : null;
  };

  // Eje central: punto medio del tramo del cuerpo en la parte baja.
  const xb = (x0 + x1) / 2;
  const mids: number[] = [];
  for (let y = Math.round(y0 + bh * 0.55); y <= y0 + bh * 0.85; y++) {
    const r = runAt(y, xb);
    if (r) mids.push((r[0] + r[1]) / 2);
  }
  const cx = mids.length ? median(mids) : xb;

  // Ancho del tramo central por fila.
  const runW = new Float32Array(h);
  const runL = new Float32Array(h).fill(NaN);
  const runR = new Float32Array(h).fill(NaN);
  for (let y = y0; y <= y1; y++) {
    const r = runAt(y, cx);
    if (r && r[0] <= cx && r[1] >= cx) {
      runL[y] = r[0];
      runR[y] = r[1] + 1;
      runW[y] = r[1] - r[0] + 1;
    }
  }

  // Mangas superpuestas al cuerpo (plano cenital con los brazos caídos encima):
  // no hay hueco entre manga y cuerpo, pero cerca del bajo, donde los puños se
  // separan, el ancho salta de golpe. El cuerpo real es el de las filas del bajo.
  let overlapY = -1;
  let baseL = NaN;
  let baseR = NaN;
  {
    const ls: number[] = [];
    const rs: number[] = [];
    const ws: number[] = [];
    for (let y = Math.round(y1 - bh * 0.07); y <= y1 - bh * 0.02; y++)
      if (runW[y]) ws.push(runW[y]), ls.push(runL[y]), rs.push(runR[y]);
    const baseW = median(ws);
    // Los puños deben verse como tramos separados a ambos lados del cuerpo (un
    // bajo redondeado también estrecha el ancho, pero en un solo tramo).
    let split = 0;
    for (let y = Math.round(y1 - bh * 0.07); y <= y1 - bh * 0.02; y++) {
      const c = runs[y].filter((r) => r[1] < runL[y]).length > 0 && runs[y].filter((r) => r[0] > runR[y]).length > 0;
      if (c) split++;
    }
    if (ws.length > 3 && split > ws.length * 0.5) {
      let streak = 0;
      for (let y = Math.round(y1 - bh * 0.08); y > y0 + bh * 0.45; y--) {
        streak = runW[y] > baseW * 1.25 ? streak + 1 : 0;
        if (streak >= 3) {
          overlapY = y + 2;
          baseL = median(ls);
          baseR = median(rs);
          break;
        }
      }
    }
  }

  // Axilas: subiendo desde la cintura, el primer ensanche brusco (la manga se
  // une al cuerpo). Si en cambio el cuerpo se estrecha mucho, no tiene mangas.
  // Se empieza a media altura: más abajo puede haber lazos o cinturones que
  // ensanchan el cuerpo y confunden la búsqueda.
  const yStart = Math.round(y0 + bh * 0.5);
  let yArmpit = -1;
  let sleeveless = false;
  // Ventana corta: una sisa recorta el ancho de golpe; una blusa trapecio se
  // estrecha poco a poco y no debe confundirse con una prenda sin mangas.
  const win = Math.max(5, Math.round(bh * 0.06));
  for (let y = overlapY > 0 ? -1 : yStart; y > y0 + bh * 0.08; y--) {
    const wy = runW[y];
    if (!wy) continue;
    const below: number[] = [];
    for (let k = 3; k <= 14; k++) if (runW[y + k]) below.push(runW[y + k]);
    let maxW = 0;
    for (let k = 1; k <= win; k++) maxW = Math.max(maxW, runW[y + k] || 0);
    if (below.length < 4) continue;
    const base = median(below);
    const slope = (wy - (runW[y + 4] || wy)) / 4;
    const jump = wy > base * 1.1 + 3;
    const fast = slope > Math.max(1.6, base * 0.006);
    if (jump || fast) {
      // Confirmación: más arriba debe seguir ensanchándose.
      const up = runW[Math.max(y0, y - 8)];
      if (up > wy + base * 0.06 || jump) {
        yArmpit = y + 1;
        break;
      }
    }
    if (maxW && wy < maxW * 0.8) {
      sleeveless = true;
      for (let yy = y; yy <= y + win; yy++) {
        if (runW[yy] >= maxW * 0.95) {
          yArmpit = yy;
          break;
        }
      }
      break;
    }
  }
  if (yArmpit < 0) yArmpit = Math.round(y0 + bh * 0.3);

  // Bordes del cuerpo en la sisa (media de unas filas por debajo).
  const armRows: number[] = [];
  for (let k = 2; k <= 8; k++) armRows.push(yArmpit + k);
  const xLa = overlapY > 0 ? baseL : median(armRows.map((y) => runL[y]).filter(Number.isFinite));
  const xRa = overlapY > 0 ? baseR : median(armRows.map((y) => runR[y]).filter(Number.isFinite));
  const armL = cx - xLa;
  const armR = xRa - cx;
  const harm = (armL + armR) / 2;

  // Contorno superior por columna.
  const topY = new Float32Array(w).fill(NaN);
  const botY = new Float32Array(w).fill(NaN);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++)
      if (mask[y * w + x]) {
        topY[x] = y;
        break;
      }
    for (let y = y1; y >= y0; y--)
      if (mask[y * w + x]) {
        botY[x] = y + 1;
        break;
      }
  }
  const columnStat = (from: number, to: number, arr: Float32Array, fn: (v: number[]) => number) => {
    const v: number[] = [];
    for (let x = Math.round(from); x <= Math.round(to); x++) if (Number.isFinite(arr[x])) v.push(arr[x]);
    return v.length ? fn(v) : NaN;
  };

  // Sin nada fuera de la sisa a la altura de los hombros: tampoco hay mangas
  // (tirantes con volantes, sisas poco marcadas que no se detectaron arriba).
  if (!sleeveless && overlapY < 0) {
    let outside = 0;
    for (let y = y0; y <= yArmpit + bh * 0.1 && y < h; y++)
      for (const [a, b] of runs[y]) {
        if (a < xLa - 2) outside += Math.min(b, xLa - 2) - a + 1;
        if (b > xRa + 2) outside += b - Math.max(a, xRa + 2) + 1;
      }
    if (outside < bw * bh * 0.006) sleeveless = true;
  }

  const yNeckRaw = columnStat(cx - harm * 0.3, cx + harm * 0.3, topY, (v) => Math.min(...v));
  let yShoulder: number;
  let strap = 0;
  if (sleeveless) {
    yShoulder = columnStat(cx - harm * 0.9, cx - harm * 0.3, topY, (v) => Math.min(...v));
    const yR = columnStat(cx + harm * 0.3, cx + harm * 0.9, topY, (v) => Math.min(...v));
    yShoulder = (yShoulder + yR) / 2;
    // Ancho del tirante: tramo a poca distancia por debajo de su parte alta.
    const ys = Math.round(yShoulder + harm * 0.06);
    const r = runs[ys]?.filter((t) => t[1] < cx);
    if (r && r.length) strap = r[r.length - 1][1] - r[r.length - 1][0];
  } else {
    const yL = columnStat(xLa - 2, xLa + 3, topY, (v) => median(v));
    const yR = columnStat(xRa - 3, xRa + 2, topY, (v) => median(v));
    yShoulder = (yL + yR) / 2;
  }
  if (!Number.isFinite(yShoulder)) yShoulder = y0 + bh * 0.08;
  const yNeck = Math.min(Number.isFinite(yNeckRaw) ? yNeckRaw : y0, yShoulder - harm * 0.08);
  yArmpit = overlapY > 0 ? Math.round(yShoulder + harm * 0.7) : Math.max(yArmpit, Math.round(yShoulder + harm * 0.25));
  const clampUntil = overlapY > 0 ? overlapY : yArmpit;

  const yHem = columnStat(cx - harm * 0.25, cx + harm * 0.25, botY, median);
  const ySideHem = median([
    columnStat(xLa + harm * 0.08, xLa + harm * 0.2, botY, median),
    columnStat(xRa - harm * 0.2, xRa - harm * 0.08, botY, median),
  ].filter(Number.isFinite));

  // Bordes del cuerpo por fila: tramo central bajo las axilas; por encima, la
  // sisa se toma vertical (lo que queda fuera es manga).
  const edgeL = new Float32Array(h).fill(NaN);
  const edgeR = new Float32Array(h).fill(NaN);
  for (let y = Math.max(0, Math.floor(yNeck)); y < h; y++) {
    if (!Number.isFinite(runL[y])) continue;
    if (y <= clampUntil) {
      edgeL[y] = Math.max(runL[y], xLa);
      edgeR[y] = Math.min(runR[y], xRa);
    } else {
      edgeL[y] = runL[y];
      edgeR[y] = runR[y];
    }
  }
  // Por debajo de las axilas, una manga larga pegada al cuerpo podría unirse al
  // tramo: el borde no puede saltar hacia fuera de golpe.
  for (let y = clampUntil + 1; y < h; y++) {
    if (Number.isFinite(edgeL[y - 1]) && Number.isFinite(edgeL[y])) {
      edgeL[y] = Math.max(edgeL[y], edgeL[y - 1] - harm * 0.04);
      edgeR[y] = Math.min(edgeR[y], edgeR[y - 1] + harm * 0.04);
    }
  }
  smoothEdges(edgeL, cx - harm);
  smoothEdges(edgeR, cx + harm);

  // Mangas: lo que hay fuera del cuerpo a cada lado.
  const sleeveFor = (sign: -1 | 1): SleeveLayout | null => {
    if (sleeveless) return null;
    // Píxeles fuera del cuerpo en este lado…
    const outside = new Uint8Array(w * h);
    for (let y = y0; y <= y1; y++) {
      const eL = Number.isFinite(edgeL[y]) ? edgeL[y] : y < yArmpit ? xLa : cx;
      const eR = Number.isFinite(edgeR[y]) ? edgeR[y] : y < yArmpit ? xRa : cx;
      for (const [a, b] of runs[y])
        for (let x = a; x <= b; x++)
          if (sign < 0 ? x < eL - 1 && x < cx : x > eR + 1 && x > cx) outside[y * w + x] = 1;
    }
    // …pero solo los conectados con la sisa (descarta lazos, cinturones, etiquetas).
    const xs: number[] = [];
    const ys: number[] = [];
    const queue: number[] = [];
    for (let y = y0; y <= Math.min(y1, yArmpit); y++)
      for (let x = x0; x <= x1; x++) {
        const p = y * w + x;
        if (outside[p]) {
          outside[p] = 2;
          queue.push(p);
        }
      }
    for (let head = 0; head < queue.length; head++) {
      const p = queue[head];
      const x = p % w;
      const y = (p - x) / w;
      xs.push(x);
      ys.push(y);
      for (const q of [p - 1, p + 1, p - w, p + w]) {
        if (q < 0 || q >= w * h || outside[q] !== 1) continue;
        if ((q === p - 1 && x === 0) || (q === p + 1 && x === w - 1)) continue;
        outside[q] = 2;
        queue.push(q);
      }
    }
    if (xs.length < bw * bh * 0.008) return null;
    const rootX = sign < 0 ? xLa : xRa;
    const yTopAtRoot = columnStat(rootX - 2, rootX + 2, topY, median);
    const root: [number, number] = [rootX, ((Number.isFinite(yTopAtRoot) ? yTopAtRoot : yShoulder) + yArmpit) / 2];
    let mx = 0;
    let my = 0;
    for (let i = 0; i < xs.length; i++) {
      mx += xs[i];
      my += ys[i];
    }
    mx /= xs.length;
    my /= xs.length;
    let ax = mx - root[0];
    let ay = my - root[1];
    const al = Math.hypot(ax, ay) || 1;
    ax /= al;
    ay /= al;
    // Perpendicular hacia fuera del cuerpo.
    let ox = -ay;
    let oy = ax;
    if (Math.sign(ox) !== sign && Math.abs(ox) > 1e-3) {
      ox = -ox;
      oy = -oy;
    } else if (Math.abs(ox) <= 1e-3 && oy > 0) {
      ox = -ox;
      oy = -oy;
    }
    const along: number[] = [];
    for (let i = 0; i < xs.length; i++) along.push((xs[i] - root[0]) * ax + (ys[i] - root[1]) * ay);
    const sorted = [...along].sort((a, b) => a - b);
    const length = Math.max(8, sorted[Math.floor(sorted.length * 0.985)]);
    const wOut = new Float32Array(SLEEVE_BINS);
    const wIn = new Float32Array(SLEEVE_BINS);
    for (let i = 0; i < xs.length; i++) {
      const a = along[i];
      if (a < 0 || a > length) continue;
      const k = Math.min(SLEEVE_BINS - 1, Math.floor((a / length) * SLEEVE_BINS));
      const p = (xs[i] - root[0]) * ox + (ys[i] - root[1]) * oy;
      if (p > 0) wOut[k] = Math.max(wOut[k], p);
      else wIn[k] = Math.max(wIn[k], -p);
    }
    fillBins(wOut);
    fillBins(wIn);
    return { root, axis: [ax, ay], out: [ox, oy], length, wOut, wIn, pixels: xs.length };
  };

  return {
    width: w,
    height: h,
    bbox: { x0, y0, x1, y1 },
    cx,
    yNeck,
    yShoulder,
    yArmpit,
    yHem: Number.isFinite(yHem) ? yHem : y1,
    ySideHem: Number.isFinite(ySideHem) ? ySideHem : y1,
    edgeL,
    edgeR,
    armL,
    armR,
    sleeveless,
    sleeveImgL: sleeveFor(-1),
    sleeveImgR: sleeveFor(1),
    strap,
  };
}

function median(values: number[]): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Mediana móvil + relleno de huecos (por interpolación) de un borde. */
function smoothEdges(edge: Float32Array, fallback: number): void {
  const n = edge.length;
  const src = Float32Array.from(edge);
  for (let i = 0; i < n; i++) {
    const v: number[] = [];
    for (let k = -3; k <= 3; k++) if (i + k >= 0 && i + k < n && Number.isFinite(src[i + k])) v.push(src[i + k]);
    edge[i] = Number.isFinite(src[i]) && v.length ? median(v) : NaN;
  }
  let first = -1;
  let last = -1;
  for (let i = 0; i < n; i++) if (Number.isFinite(edge[i])) (first < 0 ? (first = i) : 0), (last = i);
  if (first < 0) {
    edge.fill(fallback);
    return;
  }
  for (let i = 0; i < first; i++) edge[i] = edge[first];
  for (let i = last + 1; i < n; i++) edge[i] = edge[last];
  let prev = first;
  for (let i = first + 1; i <= last; i++) {
    if (!Number.isFinite(edge[i])) continue;
    for (let j = prev + 1; j < i; j++) edge[j] = edge[prev] + ((edge[i] - edge[prev]) * (j - prev)) / (i - prev);
    prev = i;
  }
}

function fillBins(arr: Float32Array): void {
  // Tramos vacíos: copia del vecino; luego suavizado ligero.
  let last = 0;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] > 0) last = arr[i];
    else arr[i] = last;
  }
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i] === 0 && i + 1 < arr.length) arr[i] = arr[i + 1];
  const src = Float32Array.from(arr);
  for (let i = 0; i < arr.length; i++) {
    const a = src[Math.max(0, i - 1)];
    const b = src[Math.min(arr.length - 1, i + 1)];
    arr[i] = (a + 2 * src[i] + b) / 4;
  }
}
