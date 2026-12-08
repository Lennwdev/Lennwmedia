import * as THREE from 'three';
import { buildBodyFrame, LANDMARK_COUNT, LM, type BodyFrame } from '../body';
import { GarmentRig } from '../garment/garmentRig';
import type { GarmentSpec } from '../garment/spec';
import { setupLighting } from './lighting';

/**
 * Maniquí invisible ("ghost mannequin", como en la fotografía de e-commerce):
 * una pose canónica con la que el mismo motor genera las fotos de producto.
 * Así la ficha y el probador muestran exactamente la misma prenda 3D.
 */
function mannequinBody(): BodyFrame {
  const p = new Float32Array(LANDMARK_COUNT * 3);
  const set = (i: number, x: number, y: number, z: number) => p.set([x, y, z], i * 3);
  set(LM.NOSE, 0, 235, 70);
  set(LM.L_EAR, 72, 245, -5);
  set(LM.R_EAR, -72, 245, -5);
  set(LM.L_SHOULDER, 170, 0, 0);
  set(LM.R_SHOULDER, -170, 0, 0);
  set(LM.L_ELBOW, 235, -285, -15);
  set(LM.R_ELBOW, -235, -285, -15);
  set(LM.L_WRIST, 262, -540, 25);
  set(LM.R_WRIST, -262, -540, 25);
  set(LM.L_INDEX, 270, -610, 35);
  set(LM.R_INDEX, -270, -610, 35);
  set(LM.L_PINKY, 285, -595, 20);
  set(LM.R_PINKY, -285, -595, 20);
  set(LM.L_HIP, 105, -500, 0);
  set(LM.R_HIP, -105, -500, 0);
  return buildBodyFrame(p);
}

const BODY = mannequinBody();
const CENTER_Y = 230;

function buildScene(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const lights = setupLighting(renderer, scene, 1000);
  lights.key.intensity = 2.0;
  const camera = new THREE.PerspectiveCamera(26, 4 / 5, 10, 10000);
  camera.position.set(0, 60, 2250);
  camera.lookAt(0, 10, 0);
  const pivot = new THREE.Group();
  scene.add(pivot);
  return { scene, camera, pivot };
}

function configureRenderer(r: THREE.WebGLRenderer) {
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.NeutralToneMapping;
}

function makeRig(spec: GarmentSpec): GarmentRig {
  const rig = new GarmentRig(spec);
  rig.update(BODY, false);
  rig.group.position.y = CENTER_Y;
  return rig;
}

// --- Miniaturas: un único contexto WebGL fuera de pantalla para todo el catálogo.
let thumbCtx: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; pivot: THREE.Group } | null = null;
const thumbCache = new Map<string, string>();
let queue = Promise.resolve();

export function renderThumbnail(spec: GarmentSpec, width = 480, height = 600, angle = -0.35): Promise<string> {
  const key = `${JSON.stringify(spec)}|${width}|${height}|${angle}`;
  const hit = thumbCache.get(key);
  if (hit) return Promise.resolve(hit);
  const job = queue.then(
    () =>
      new Promise<string>((resolve) => {
        // Cedemos el hilo entre miniaturas para no bloquear la interfaz.
        setTimeout(() => {
          if (!thumbCtx) {
            const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
            configureRenderer(renderer);
            thumbCtx = { renderer, ...buildScene(renderer) };
          }
          const { renderer, scene, camera, pivot } = thumbCtx;
          renderer.setSize(width, height, false);
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
          const rig = makeRig(spec);
          pivot.rotation.y = angle;
          pivot.add(rig.group);
          renderer.render(scene, camera);
          const url = renderer.domElement.toDataURL('image/png');
          pivot.remove(rig.group);
          rig.dispose();
          thumbCache.set(key, url);
          resolve(url);
        }, 0);
      }),
  );
  queue = job.then(() => undefined);
  return job;
}

/** Visor 3D giratorio de la ficha de producto (arrastrar para rotar). */
export class ProductViewer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pivot: THREE.Group;
  private rig: GarmentRig | null = null;
  private angle = -0.4;
  private velocity = 0.004;
  private dragging = false;
  private lastX = 0;
  private raf = 0;
  private resize: ResizeObserver;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    configureRenderer(this.renderer);
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    ({ scene: this.scene, camera: this.camera, pivot: this.pivot } = buildScene(this.renderer));
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(canvas);
    canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    this.loop();
  }

  private fit() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private onDown = (e: PointerEvent) => {
    this.dragging = true;
    this.lastX = e.clientX;
  };
  private onMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    this.lastX = e.clientX;
    this.angle += dx * 0.01;
    this.velocity = dx * 0.002;
  };
  private onUp = () => {
    this.dragging = false;
  };

  setGarment(spec: GarmentSpec) {
    if (this.rig) {
      this.pivot.remove(this.rig.group);
      this.rig.dispose();
    }
    this.rig = makeRig(spec);
    this.pivot.add(this.rig.group);
  }

  private loop = () => {
    if (!this.dragging) {
      this.angle += this.velocity;
      // Vuelve suavemente a un giro lento automático.
      this.velocity += (0.004 - this.velocity) * 0.02;
    }
    this.pivot.rotation.y = this.angle;
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.loop);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resize.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.rig?.dispose();
    this.renderer.dispose();
  }
}
