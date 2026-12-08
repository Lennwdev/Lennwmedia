/**
 * Laboratorio (solo desarrollo, no entra en el build):
 *   /lab.html?mode=scan&imgs=_lab/a.jpg,_lab/b.jpg  → escanea fotos y muestra cada paso
 *   /lab.html?mode=photos                           → genera las fotos de demo del catálogo
 */
import { renderThumbnail } from '../engine/render/productRenderer';
import { drawScanDebug, scanGarment } from '../engine/scan/scanGarment';
import { mannequinBody } from '../engine/garment/mannequin';
import { CATALOG, garmentSpec, scanHints } from '../store/catalog';

declare global {
  interface Window {
    __lab?: { done: boolean; results: unknown[]; error?: string };
  }
}

const params = new URLSearchParams(location.search);
const out = document.getElementById('out')!;
window.__lab = { done: false, results: [] };

async function scanMode() {
  const imgs = (params.get('imgs') ?? '').split(',').filter(Boolean);
  const hints = params.get('fit') ? { fit: params.get('fit')! } : {};
  for (const src of imgs) {
    const row = document.createElement('div');
    row.className = 'row';
    out.appendChild(row);
    try {
      const r = await scanGarment(src, src, hints, { ml: params.get('ml') !== '0' });
      const dbg = document.createElement('canvas');
      drawScanDebug(r, dbg);
      row.appendChild(dbg);
      const atlas = r.atlas.canvas;
      row.appendChild(atlas);
      const renders: string[] = [];
      for (const angle of [0, -0.6, Math.PI]) {
        const img = new Image();
        img.src = await renderThumbnail(r.garment, 480, 600, angle, '#2a2b30');
        renders.push(img.src);
        row.appendChild(img);
      }
      const pre = document.createElement('pre');
      const { fabric, ...shape } = r.garment.spec;
      const info = { src, method: r.cutout.method, ms: Math.round(r.ms), shape, color: fabric.color, sleeveless: r.layout.sleeveless };
      pre.textContent = JSON.stringify(info, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v), 1);
      row.appendChild(pre);
      window.__lab!.results.push(
        params.has('images') ? { ...info, debug: dbg.toDataURL('image/jpeg', 0.8), atlas: atlas.toDataURL('image/jpeg', 0.7), renders } : info,
      );
    } catch (err) {
      row.textContent = `${src}: ${err instanceof Error ? err.stack : err}`;
      window.__lab!.results.push({ src, error: String(err) });
    }
  }
}

async function photosMode() {
  // Pose de fotografía de producto: brazos algo separados del cuerpo.
  const photoBody = mannequinBody(70);
  for (const p of CATALOG) {
    for (let i = 0; i < p.colorways.length; i++) {
      const spec = garmentSpec(p, i);
      if (!spec) continue;
      const url = await renderThumbnail({ id: `${p.id}:${i}`, spec }, 800, 1000, 0, '#f1f0ec', photoBody);
      const img = new Image();
      img.src = url;
      img.style.height = '200px';
      out.appendChild(img);
      window.__lab!.results.push({ name: `${p.id}-${i}.jpg`, url, hints: scanHints(p) });
    }
  }
}

(params.get('mode') === 'photos' ? photosMode() : scanMode())
  .catch((e) => (window.__lab!.error = String(e)))
  .finally(() => (window.__lab!.done = true));
