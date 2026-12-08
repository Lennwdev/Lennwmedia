import type { GarmentLayout } from './analyze';
import type { Cutout } from './segment';

/**
 * Textura de la prenda escaneada, en dos mitades del mismo tamaño:
 *
 * ┌──────────────┬──────────────┐
 * │  delantero   │   trasero    │
 * │ (la foto,    │ (tela lisa   │
 * │  recortada)  │  continuada) │
 * └──────────────┴──────────────┘
 *
 * La mitad delantera es la foto recortada a la caja de la prenda; fuera de la
 * silueta se "sangra" el color del borde hacia fuera para que, si la malla 3D
 * se sale un poco del contorno de la foto, no aparezca el fondo. La trasera,
 * que la foto no enseña, se rellena repitiendo en espejo un parche de tela
 * sin estampado tomado del propio cuerpo.
 */
export interface Atlas {
  canvas: HTMLCanvasElement;
  /** Origen de la mitad delantera en coordenadas de la imagen de trabajo. */
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  /** Parche usado para la espalda (coordenadas de la imagen). */
  patch: { x: number; y: number; size: number };
}

export function buildAtlas(cut: Cutout, layout: GarmentLayout): Atlas {
  const { width: w, rgba } = cut;
  const { bbox } = layout;
  const margin = Math.round(Math.max(bbox.x1 - bbox.x0, bbox.y1 - bbox.y0) * 0.04);
  const cropX = Math.max(0, bbox.x0 - margin);
  const cropY = Math.max(0, bbox.y0 - margin);
  const cropW = Math.min(cut.width, bbox.x1 + margin + 1) - cropX;
  const cropH = Math.min(cut.height, bbox.y1 + margin + 1) - cropY;

  // Interior firme: la máscara erosionada 3 px (el borde trae halo de fondo).
  const inner = erode(cut.mask, w, cut.height, 3);

  // Delantero con sangrado (push-pull).
  const n = cropW * cropH;
  const col = new Float32Array(n * 3);
  const wgt = new Float32Array(n);
  for (let y = 0; y < cropH; y++)
    for (let x = 0; x < cropW; x++) {
      const si = (y + cropY) * w + (x + cropX);
      const di = y * cropW + x;
      // Solo el interior firme de la silueta: el borde suele traer halo de fondo.
      const a = inner[si];
      wgt[di] = a;
      col[di * 3] = rgba[si * 4] * a;
      col[di * 3 + 1] = rgba[si * 4 + 1] * a;
      col[di * 3 + 2] = rgba[si * 4 + 2] * a;
    }
  pushPull(col, wgt, cropW, cropH);

  const canvas = document.createElement('canvas');
  canvas.width = cropW * 2;
  canvas.height = cropH;
  const ctx = canvas.getContext('2d')!;
  const front = ctx.createImageData(cropW, cropH);
  for (let i = 0; i < n; i++) {
    front.data[i * 4] = col[i * 3];
    front.data[i * 4 + 1] = col[i * 3 + 1];
    front.data[i * 4 + 2] = col[i * 3 + 2];
    front.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(front, 0, 0);

  // Trasero: parche de tela con poco detalle, repetido en espejo.
  const patch = pickPatch(cut, layout);
  const tile = document.createElement('canvas');
  tile.width = tile.height = patch.size * 2;
  const tctx = tile.getContext('2d')!;
  const src = document.createElement('canvas');
  src.width = src.height = patch.size;
  const sctx = src.getContext('2d')!;
  const img = sctx.createImageData(patch.size, patch.size);
  // Se quita el degradado de luz del parche (plano ajustado por mínimos
  // cuadrados): si no, al repetirlo en espejo aparecen rombos.
  const S = patch.size;
  const half = (S - 1) / 2;
  const sxx = (S * S * (S * S - 1)) / 12;
  for (let c = 0; c < 3; c++) {
    let gx = 0;
    let gy = 0;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const v = rgba[((patch.y + y) * w + (patch.x + x)) * 4 + c];
        gx += v * (x - half);
        gy += v * (y - half);
      }
    gx /= sxx;
    gy /= sxx;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const v = rgba[((patch.y + y) * w + (patch.x + x)) * 4 + c];
        img.data[(y * S + x) * 4 + c] = v - gx * (x - half) - gy * (y - half);
        img.data[(y * S + x) * 4 + 3] = 255;
      }
  }
  sctx.putImageData(img, 0, 0);
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 2; i++) {
      tctx.save();
      tctx.translate(i ? patch.size * 2 : 0, j ? patch.size * 2 : 0);
      tctx.scale(i ? -1 : 1, j ? -1 : 1);
      tctx.drawImage(src, 0, 0);
      tctx.restore();
    }
  ctx.save();
  ctx.beginPath();
  ctx.rect(cropW, 0, cropW, cropH);
  ctx.clip();
  // Alineado con el centro del cuerpo para que la repetición quede simétrica.
  ctx.fillStyle = ctx.createPattern(tile, 'repeat')!;
  ctx.translate(cropW + (layout.cx - cropX) - patch.size, 0);
  ctx.fillRect(-cropW * 2, 0, cropW * 4, cropH);
  ctx.restore();

  return { canvas, cropX, cropY, cropW, cropH, patch };
}

/**
 * Busca, en la mitad baja del cuerpo, el cuadrado con menos detalle (sin
 * logotipos ni estampados) para usarlo como tela de la espalda.
 */
function pickPatch(cut: Cutout, L: GarmentLayout): { x: number; y: number; size: number } {
  const { width: w, rgba, mask } = cut;
  const harm = (L.armL + L.armR) / 2;
  const span = Math.max(8, L.yHem - L.yArmpit);
  const size = Math.max(8, Math.round(Math.min(harm * 0.45, span * 0.3)));
  const luma = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  };
  let best = { x: Math.round(L.cx - size / 2), y: Math.round(L.yArmpit + span * 0.5), size };
  let bestScore = Infinity;
  for (let gy = 0; gy < 4; gy++)
    for (let gx = 0; gx < 5; gx++) {
      if (gx === 2) continue; // el centro suele tener tapeta, cremallera o estampado
      const cxp = L.cx + (gx / 4 - 0.5) * harm * 1.1;
      const cyp = L.yArmpit + span * (0.3 + gy * 0.16);
      const x = Math.round(cxp - size / 2);
      const y = Math.round(cyp - size / 2);
      if (x < 0 || y < 0 || x + size >= w || y + size >= cut.height) continue;
      let inside = true;
      let grad = 0;
      let sum = 0;
      for (let yy = y; yy < y + size && inside; yy += 2)
        for (let xx = x; xx < x + size; xx += 2) {
          if (!mask[yy * w + xx]) {
            inside = false;
            break;
          }
          const l = luma(xx, yy);
          sum += l;
          grad += Math.abs(l - luma(Math.min(w - 1, xx + 2), yy)) + Math.abs(l - luma(xx, Math.min(cut.height - 1, yy + 2)));
        }
      if (!inside) continue;
      // Se prefieren zonas sin detalle y no demasiado oscuras (sombras).
      const mean = sum / ((size / 2) * (size / 2));
      const score = grad / ((size / 2) * (size / 2)) + Math.max(0, 60 - mean) * 0.2;
      if (score < bestScore) {
        bestScore = score;
        best = { x, y, size };
      }
    }
  best.x = Math.max(0, Math.min(w - size - 1, best.x));
  best.y = Math.max(0, Math.min(cut.height - size - 1, best.y));
  return best;
}

/**
 * Rellena los píxeles sin peso con el color de los vecinos más cercanos
 * mediante una pirámide (push-pull). Entrada: color premultiplicado por peso.
 * Salida: color final en todos los píxeles.
 */
function pushPull(col: Float32Array, wgt: Float32Array, w: number, h: number): void {
  if (w <= 2 && h <= 2) {
    let r = 0;
    let g = 0;
    let b = 0;
    let s = 0;
    for (let i = 0; i < w * h; i++) {
      r += col[i * 3];
      g += col[i * 3 + 1];
      b += col[i * 3 + 2];
      s += wgt[i];
    }
    const k = s > 0 ? 1 / s : 0;
    for (let i = 0; i < w * h; i++) {
      col[i * 3] = s > 0 ? r * k : 128;
      col[i * 3 + 1] = s > 0 ? g * k : 128;
      col[i * 3 + 2] = s > 0 ? b * k : 128;
      wgt[i] = 1;
    }
    return;
  }
  const w2 = Math.ceil(w / 2);
  const h2 = Math.ceil(h / 2);
  const c2 = new Float32Array(w2 * h2 * 3);
  const g2 = new Float32Array(w2 * h2);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const j = (y >> 1) * w2 + (x >> 1);
      c2[j * 3] += col[i * 3];
      c2[j * 3 + 1] += col[i * 3 + 1];
      c2[j * 3 + 2] += col[i * 3 + 2];
      g2[j] += wgt[i];
    }
  // Normaliza el peso del nivel grueso a 0..1 conservando el color premultiplicado.
  for (let j = 0; j < w2 * h2; j++) {
    if (g2[j] > 1) {
      const k = 1 / g2[j];
      c2[j * 3] *= k;
      c2[j * 3 + 1] *= k;
      c2[j * 3 + 2] *= k;
      g2[j] = 1;
    }
  }
  pushPull(c2, g2, w2, h2);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const a = wgt[i];
      if (a >= 1) {
        continue;
      }
      // Muestreo bilineal del nivel grueso.
      const fx = Math.min(w2 - 1, Math.max(0, (x + 0.5) / 2 - 0.5));
      const fy = Math.min(h2 - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;
      const ix1 = Math.min(w2 - 1, ix + 1);
      const iy1 = Math.min(h2 - 1, iy + 1);
      for (let c = 0; c < 3; c++) {
        const v =
          (c2[(iy * w2 + ix) * 3 + c] * (1 - tx) + c2[(iy * w2 + ix1) * 3 + c] * tx) * (1 - ty) +
          (c2[(iy1 * w2 + ix) * 3 + c] * (1 - tx) + c2[(iy1 * w2 + ix1) * 3 + c] * tx) * ty;
        col[i * 3 + c] = col[i * 3 + c] + (1 - a) * v;
      }
      wgt[i] = 1;
    }
  // En el nivel más fino el color queda ya normalizado (peso 1 en todas partes).
}

/** Erosión con ventana cuadrada de radio r (separable: filas y columnas). */
function erode(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const left = new Int32Array(Math.max(w, h));
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let run = 0;
    for (let x = 0; x < w; x++) left[x] = run = mask[row + x] ? run + 1 : 0;
    run = 0;
    for (let x = w - 1; x >= 0; x--) {
      run = mask[row + x] ? run + 1 : 0;
      tmp[row + x] = Math.min(left[x], run) > r ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let run = 0;
    for (let y = 0; y < h; y++) left[y] = run = tmp[y * w + x] ? run + 1 : 0;
    run = 0;
    for (let y = h - 1; y >= 0; y--) {
      run = tmp[y * w + x] ? run + 1 : 0;
      out[y * w + x] = Math.min(left[y], run) > r ? 1 : 0;
    }
  }
  return out;
}
