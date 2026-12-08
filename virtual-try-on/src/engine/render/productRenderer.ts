import * as THREE from 'three';
import { GarmentRig } from '../garment/garmentRig';
import type { Garment } from '../garment/garment';
import { MANNEQUIN } from '../garment/mannequin';
import type { BodyFrame } from '../body';
import { setupLighting } from './lighting';

const BODY = MANNEQUIN;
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

function makeRig(garment: Garment, body = BODY): GarmentRig {
  const rig = new GarmentRig(garment);
  rig.update(body, false);
  rig.group.position.y = CENTER_Y;
  return rig;
}

// --- Miniaturas: un único contexto WebGL fuera de pantalla para todo el catálogo.
let thumbCtx: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; pivot: THREE.Group } | null = null;
const thumbCache = new Map<string, string>();
let queue = Promise.resolve();

export function renderThumbnail(
  garment: Garment,
  width = 480,
  height = 600,
  angle = -0.35,
  background?: string,
  body?: BodyFrame,
): Promise<string> {
  const key = `${garment.id}|${JSON.stringify(garment.spec)}|${width}|${height}|${angle}|${background}|${body ? 'b' : ''}`;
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
          const rig = makeRig(garment, body);
          if (background) renderer.setClearColor(background, 1);
          pivot.rotation.y = angle;
          pivot.add(rig.group);
          renderer.render(scene, camera);
          const url = background ? renderer.domElement.toDataURL('image/jpeg', 0.92) : renderer.domElement.toDataURL('image/png');
          renderer.setClearColor(0x000000, 0);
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

  setGarment(garment: Garment) {
    if (this.rig) {
      this.pivot.remove(this.rig.group);
      this.rig.dispose();
    }
    this.rig = makeRig(garment);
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
