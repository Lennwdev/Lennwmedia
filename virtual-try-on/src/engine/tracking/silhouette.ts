import * as THREE from 'three';
import { SILHOUETTE_LEVELS, type BodyFrame } from '../body';
import type { PoseMask } from './poseTracker';

/**
 * Mide el contorno real del torso sobre la máscara de segmentación: a varias
 * alturas entre hombros y caderas recorre hacia ambos lados hasta salir del
 * cuerpo. Así la prenda sigue la cintura, el pecho o el abdomen de cada persona
 * (el "relieve" que el modelo de pose por sí solo no da).
 *
 * Devuelve semi-anchos en unidades de render, o NaN si el dato no es fiable.
 */
export function sampleSilhouette(
  mask: PoseMask,
  body: BodyFrame,
  viewW: number,
  viewH: number,
  out = new Float32Array(SILHOUETTE_LEVELS),
): Float32Array {
  const { data, width: mw, height: mh } = mask;
  const step = Math.max(1, viewW / mw);
  const maxDist = body.shoulderWidth * 1.4;
  const center = new THREE.Vector3();
  const side = new THREE.Vector3();

  const inside = (x: number, y: number) => {
    const mx = Math.round((x / viewW + 0.5) * mw);
    const my = Math.round((0.5 - y / viewH) * mh);
    if (mx < 0 || my < 0 || mx >= mw || my >= mh) return null; // fuera de cuadro
    return data[my * mw + mx] > 0.5;
  };

  const march = (cx: number, cy: number, dx: number, dy: number) => {
    for (let d = 0; d <= maxDist; d += step) {
      const r = inside(cx + dx * d, cy + dy * d);
      if (r === null) return NaN;
      if (!r) return d;
    }
    return NaN;
  };

  for (let i = 0; i < SILHOUETTE_LEVELS; i++) {
    const t = i / (SILHOUETTE_LEVELS - 1);
    center.lerpVectors(body.shoulderMid, body.hipMid, t);
    side.lerpVectors(body.sideTop, body.sideBottom, t);
    const planar = Math.hypot(side.x, side.y);
    // Solo es fiable si la persona está casi de frente a la cámara.
    if (planar < 0.85 || t < 0.18) {
      out[i] = NaN;
      continue;
    }
    const dx = side.x / planar;
    const dy = side.y / planar;
    if (inside(center.x, center.y) !== true) {
      out[i] = NaN;
      continue;
    }
    const a = march(center.x, center.y, dx, dy);
    const b = march(center.x, center.y, -dx, -dy);
    out[i] = Number.isFinite(a) && Number.isFinite(b) ? ((a + b) / 2) / planar : NaN;
  }
  return out;
}
