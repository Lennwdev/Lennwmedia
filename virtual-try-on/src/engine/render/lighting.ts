import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface StudioLights {
  hemi: THREE.HemisphereLight;
  key: THREE.DirectionalLight;
  fill: THREE.DirectionalLight;
}

/** Iluminación de estudio + mapa de entorno para el brillo de los tejidos. */
export function setupLighting(renderer: THREE.WebGLRenderer, scene: THREE.Scene, scale: number): StudioLights {
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight('#ffffff', '#6b6158', 1.1);
  const key = new THREE.DirectionalLight('#ffffff', 1.6);
  key.position.set(-0.4 * scale, 0.9 * scale, 1.0 * scale);
  const fill = new THREE.DirectionalLight('#dfe8ff', 0.5);
  fill.position.set(0.8 * scale, 0.1 * scale, 0.6 * scale);
  scene.add(hemi, key, fill);
  return { hemi, key, fill };
}

/**
 * Estimación de luz ambiente: promedia el color y brillo del vídeo para que la
 * prenda no parezca "pegada" en una habitación oscura o con luz cálida.
 */
export class LightEstimator {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private lastRun = 0;

  constructor(private lights: StudioLights) {
    this.canvas.width = 16;
    this.canvas.height = 16;
  }

  update(source: CanvasImageSource, nowMs: number): void {
    if (nowMs - this.lastRun < 400) return;
    this.lastRun = nowMs;
    try {
      this.ctx.drawImage(source, 0, 0, 16, 16);
    } catch {
      return;
    }
    const d = this.ctx.getImageData(0, 0, 16, 16).data;
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = 0; i < d.length; i += 4) {
      r += d[i];
      g += d[i + 1];
      b += d[i + 2];
    }
    const n = d.length / 4;
    r /= n * 255;
    g /= n * 255;
    b /= n * 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const k = THREE.MathUtils.clamp(0.45 + lum * 1.1, 0.5, 1.35);
    const tint = new THREE.Color(r, g, b).lerp(new THREE.Color('#ffffff'), 0.7);
    this.lights.hemi.intensity = 1.1 * k;
    this.lights.hemi.color.copy(tint);
    this.lights.key.intensity = 1.6 * k;
    this.lights.key.color.copy(tint);
  }
}
