import * as THREE from 'three';
import { buildBodyFrame, LANDMARK_COUNT, LM, SILHOUETTE_LEVELS, type BodyFrame } from './body';
import { BodyProxy } from './garment/bodyProxy';
import { GarmentRig } from './garment/garmentRig';
import type { GarmentSpec } from './garment/spec';
import { LightEstimator, setupLighting, type StudioLights } from './render/lighting';
import { PointFilterBank } from './tracking/oneEuro';
import { PoseTracker, type FrameSource, type ModelVariant, type PoseFrame, type PoseMask } from './tracking/poseTracker';
import { sampleSilhouette } from './tracking/silhouette';

export type TryOnSource =
  | { kind: 'camera'; facingMode: 'user' | 'environment' }
  | { kind: 'file'; file: File };

export type SessionPhase = 'idle' | 'loading-model' | 'starting-source' | 'running' | 'error';

export interface SessionStatus {
  phase: SessionPhase;
  message?: string;
}

export interface SessionMetrics {
  fps: number;
  inferenceMs: number;
  tracking: boolean;
  hint: string | null;
  delegate: 'GPU' | 'CPU';
  model: ModelVariant;
  resolution: string;
  silhouette: boolean;
}

export interface DebugFlags {
  skeleton: boolean;
  wireframe: boolean;
  bodyMesh: boolean;
  mask: boolean;
  relief: boolean;
}

export const NO_DEBUG: DebugFlags = { skeleton: false, wireframe: false, bodyMesh: false, mask: false, relief: false };

interface Callbacks {
  onStatus?: (s: SessionStatus) => void;
  onMetrics?: (m: SessionMetrics) => void;
}

// Un único modelo cargado para toda la app: reabrir el probador es instantáneo.
const trackers = new Map<ModelVariant, Promise<PoseTracker>>();
function getTracker(variant: ModelVariant): Promise<PoseTracker> {
  let p = trackers.get(variant);
  if (!p) {
    p = (async () => {
      const t = new PoseTracker();
      await t.init(variant, new URLSearchParams(location.search).get('delegate') === 'cpu');
      return t;
    })();
    p.catch(() => trackers.delete(variant));
    trackers.set(variant, p);
  }
  return p;
}

export function preferredModel(): ModelVariant {
  const forced = new URLSearchParams(location.search).get('model');
  if (forced === 'lite' || forced === 'full') return forced;
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || matchMedia('(pointer: coarse)').matches;
  return mobile ? 'lite' : 'full';
}

const SKELETON: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [24, 26], [25, 27], [26, 28], [0, 7], [0, 8], [15, 19], [16, 20],
];

/**
 * Normaliza una foto subida: máximo 1280 px y lados múltiplos de 4 (MediaPipe
 * en CPU falla con anchos no alineados, y las fotos de móvil de 12 MP no
 * aportan precisión, solo coste).
 */
async function loadPhoto(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(4, Math.round((bitmap.width * scale) / 4) * 4);
  canvas.height = Math.max(4, Math.round((bitmap.height * scale) / 4) * 4);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

function cameraErrorMessage(err: unknown): string {
  if (!window.isSecureContext) return 'La cámara solo funciona con HTTPS o en localhost.';
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError') return 'Permiso de cámara denegado. Actívalo en los ajustes del navegador o sube una foto.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No se encontró ninguna cámara. Puedes subir una foto o un vídeo.';
  if (name === 'NotReadableError') return 'La cámara está en uso por otra aplicación.';
  return err instanceof Error ? err.message : 'No se pudo iniciar la cámara.';
}

/**
 * Sesión de prueba virtual, independiente del framework de UI (sería el
 * núcleo del SDK embebible): fuente de vídeo → pose 3D → cuerpo → prenda → render.
 */
export class TryOnSession {
  private stage = document.createElement('div');
  private glCanvas = document.createElement('canvas');
  private overlay = document.createElement('canvas');
  private overlayCtx = this.overlay.getContext('2d')!;
  private sourceEl: FrameSource | null = null;
  private stream: MediaStream | null = null;
  private objectUrl: string | null = null;
  private mirror = false;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 20000);
  private lights: StudioLights;
  private lightEstimator: LightEstimator;
  private reliefMaterial = new THREE.MeshNormalMaterial();
  private proxy = new BodyProxy();
  private rig: GarmentRig | null = null;
  private garmentSpec: GarmentSpec | null = null;

  private tracker: PoseTracker | null = null;
  private model: ModelVariant = preferredModel();
  private filters = new PointFilterBank(LANDMARK_COUNT, 1.0, 0.015);
  private points = new Float32Array(LANDMARK_COUNT * 3);
  private silhouette = new Float32Array(SILHOUETTE_LEVELS).fill(NaN);
  private silhouetteRaw = new Float32Array(SILHOUETTE_LEVELS);
  private lastMask: PoseMask | null = null;
  private lastPose: PoseFrame | null = null;
  private lastBody: BodyFrame | null = null;
  private lastSeen = -1e9;
  private frameCount = 0;
  private detectErrors = 0;
  private debug: DebugFlags = { ...NO_DEBUG };

  private vw = 0;
  private vh = 0;
  private running = false;
  private destroyed = false;
  private rafId = 0;
  private fps = 0;
  private lastFrameTime = 0;
  private inferenceMs = 0;
  private lastMetricsEmit = 0;
  private hint: string | null = null;
  private resizeObserver: ResizeObserver;

  constructor(private container: HTMLElement, private callbacks: Callbacks = {}) {
    this.stage.className = 'tryon-stage';
    Object.assign(this.stage.style, { position: 'absolute', left: '50%', top: '50%', transformOrigin: 'center' });
    for (const c of [this.glCanvas, this.overlay]) {
      Object.assign(c.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
    }
    this.container.appendChild(this.stage);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.glCanvas, alpha: true, antialias: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.camera.position.set(0, 0, 10000);
    this.lights = setupLighting(this.renderer, this.scene, 1000);
    this.lightEstimator = new LightEstimator(this.lights);
    this.scene.add(this.proxy.group);

    this.resizeObserver = new ResizeObserver(() => this.layout());
    this.resizeObserver.observe(this.container);
  }

  private setStatus(s: SessionStatus) {
    if (!this.destroyed) this.callbacks.onStatus?.(s);
  }

  async start(source: TryOnSource): Promise<void> {
    this.stopSource();
    try {
      this.setStatus({ phase: 'loading-model' });
      this.tracker = await getTracker(this.model);
      if (this.destroyed) return;
      this.setStatus({ phase: 'starting-source' });
      await this.openSource(source);
      if (this.destroyed) {
        this.stopSource();
        return;
      }
      this.setStatus({ phase: 'running' });
      this.running = true;
      this.scheduleNext();
    } catch (err) {
      console.error(err);
      const message = source.kind === 'camera' ? cameraErrorMessage(err) : 'No se pudo abrir el archivo.';
      this.setStatus({ phase: 'error', message });
    }
  }

  private async openSource(source: TryOnSource): Promise<void> {
    let el: FrameSource;
    if (source.kind === 'camera') {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no permite usar la cámara.');
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: source.facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = this.stream;
      await video.play();
      el = video;
      this.mirror = source.facingMode === 'user';
    } else if (source.file.type.startsWith('video/')) {
      const video = document.createElement('video');
      this.objectUrl = URL.createObjectURL(source.file);
      video.src = this.objectUrl;
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      await video.play();
      el = video;
      this.mirror = false;
    } else {
      el = await loadPhoto(source.file);
      this.mirror = false;
    }
    Object.assign(el.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'fill' });
    this.stage.replaceChildren(el, this.glCanvas, this.overlay);
    this.sourceEl = el;
    this.filters.reset();
    this.silhouette.fill(NaN);
    this.rig?.resetDynamics();
    this.lastSeen = -1e9;
  }

  private sourceSize(): [number, number] {
    const el = this.sourceEl;
    if (el instanceof HTMLVideoElement) return [el.videoWidth, el.videoHeight];
    if (el instanceof HTMLImageElement) return [el.naturalWidth, el.naturalHeight];
    if (el instanceof HTMLCanvasElement) return [el.width, el.height];
    return [0, 0];
  }

  /** Encaja el escenario en el contenedor (modo "cover") y aplica el espejo. */
  private layout(): void {
    if (!this.vw || !this.vh) return;
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    const scale = Math.max(cw / this.vw, ch / this.vh);
    Object.assign(this.stage.style, {
      width: `${this.vw}px`,
      height: `${this.vh}px`,
      transform: `translate(-50%, -50%) scale(${this.mirror ? -scale : scale}, ${scale})`,
    });
  }

  private ensureSize(w: number, h: number): void {
    if (w === this.vw && h === this.vh) return;
    this.vw = w;
    this.vh = h;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.overlay.width = w;
    this.overlay.height = h;
    Object.assign(this.camera, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 });
    this.camera.updateProjectionMatrix();
    this.layout();
  }

  private scheduleNext(): void {
    if (!this.running) return;
    const el = this.sourceEl;
    if (el instanceof HTMLVideoElement && 'requestVideoFrameCallback' in el) {
      el.requestVideoFrameCallback(() => this.frame());
    } else {
      this.rafId = requestAnimationFrame(() => this.frame());
    }
  }

  setGarment(spec: GarmentSpec): void {
    if (this.garmentSpec === spec) return;
    this.garmentSpec = spec;
    if (this.rig) {
      this.scene.remove(this.rig.group);
      this.rig.dispose();
    }
    this.rig = new GarmentRig(spec);
    this.rig.setWireframe(this.debug.wireframe);
    this.rig.group.visible = false;
    this.scene.add(this.rig.group);
    if (this.lastBody) {
      this.rig.update(this.lastBody);
      this.rig.group.visible = performance.now() - this.lastSeen < 500;
    }
  }

  setDebug(flags: DebugFlags): void {
    this.debug = { ...flags };
    this.rig?.setWireframe(flags.wireframe);
    this.proxy.setDebugVisible(flags.bodyMesh);
    this.scene.overrideMaterial = flags.relief ? this.reliefMaterial : null;
  }

  /** Convierte los puntos de MediaPipe al espacio de render (1 unidad = 1 px). */
  private toRenderSpace(pose: PoseFrame): void {
    const { image: img, world } = pose;
    const vw = this.vw;
    const vh = this.vh;
    const px = (i: number) => [(img[i].x - 0.5) * vw, (0.5 - img[i].y) * vh] as const;
    const d2 = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const mid = (a: readonly number[], b: readonly number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    // Escala píxeles/metro comparando hombros y torso en imagen y en el mundo:
    // así la profundidad métrica del modelo se expresa en las mismas unidades.
    const ls = px(LM.L_SHOULDER), rs = px(LM.R_SHOULDER), lh = px(LM.L_HIP), rh = px(LM.R_HIP);
    const w = (i: number) => [world[i].x, -world[i].y] as const;
    const wls = w(LM.L_SHOULDER), wrs = w(LM.R_SHOULDER), wlh = w(LM.L_HIP), wrh = w(LM.R_HIP);
    const imgSpan = d2(ls, rs) + d2(mid(ls, rs), mid(lh, rh));
    const worldSpan = d2(wls, wrs) + d2(mid(wls, wrs), mid(wlh, wrh));
    const useWorld = worldSpan > 0.05;
    const ppm = useWorld ? imgSpan / worldSpan : 0;
    for (let i = 0; i < LANDMARK_COUNT; i++) {
      const [x, y] = px(i);
      this.points[i * 3] = x;
      this.points[i * 3 + 1] = y;
      this.points[i * 3 + 2] = useWorld ? -world[i].z * ppm : -img[i].z * vw;
    }
  }

  private computeHint(pose: PoseFrame): string | null {
    const img = pose.image;
    const ls = img[LM.L_SHOULDER], rs = img[LM.R_SHOULDER];
    if (Math.min(ls.visibility, rs.visibility) < 0.5) return 'Asegúrate de que se vean tus hombros';
    const span = Math.hypot((ls.x - rs.x) * this.vw, (ls.y - rs.y) * this.vh) / Math.min(this.vw, this.vh);
    if (span > 0.75) return 'Aléjate un poco de la cámara';
    if (span < 0.1) return 'Acércate un poco';
    if (Math.min(img[LM.L_HIP].visibility, img[LM.R_HIP].visibility) < 0.3) return 'Aléjate un poco para que se vea tu cintura';
    return null;
  }

  private frame(): void {
    if (!this.running || !this.sourceEl || !this.tracker) return;
    const now = performance.now();
    const [w, h] = this.sourceSize();
    if (!w || !h) {
      this.scheduleNext();
      return;
    }
    this.ensureSize(w, h);
    this.frameCount++;

    const wantMask = this.debug.mask || this.frameCount % 2 === 0;
    const t0 = performance.now();
    let pose: PoseFrame | null = null;
    try {
      pose = this.tracker.detect(this.sourceEl, now, wantMask);
      this.detectErrors = 0;
    } catch (err) {
      console.error('[TryOnSession] detección', err);
      if (++this.detectErrors > 3) {
        // El runtime WASM ha abortado: descartamos el modelo para que se recargue.
        trackers.delete(this.model);
        this.running = false;
        this.setStatus({ phase: 'error', message: 'El motor de detección se detuvo. Vuelve a intentarlo.' });
        return;
      }
    }
    const dt = performance.now() - t0;
    this.inferenceMs = this.inferenceMs ? this.inferenceMs * 0.9 + dt * 0.1 : dt;

    if (pose) {
      this.lastPose = pose;
      if (pose.mask) this.lastMask = pose.mask;
      this.toRenderSpace(pose);
      this.filters.apply(this.points, now / 1000);
      const body = buildBodyFrame(this.points);
      if (pose.mask) {
        sampleSilhouette(pose.mask, body, this.vw, this.vh, this.silhouetteRaw);
        for (let i = 0; i < SILHOUETTE_LEVELS; i++) {
          const m = this.silhouetteRaw[i];
          const prev = this.silhouette[i];
          if (!Number.isFinite(m)) this.silhouette[i] = Number.isFinite(prev) ? prev : NaN;
          else this.silhouette[i] = Number.isFinite(prev) ? prev * 0.75 + m * 0.25 : m;
        }
      }
      body.silhouette = this.silhouette;
      this.lastBody = body;
      this.proxy.update(body);
      if (this.rig) {
        this.rig.update(body);
        this.rig.group.visible = true;
      }
      this.proxy.group.visible = true;
      this.lastSeen = now;
      this.hint = this.computeHint(pose);
    } else if (now - this.lastSeen > 400) {
      if (this.rig) {
        this.rig.group.visible = false;
        this.rig.resetDynamics();
      }
      this.proxy.group.visible = false;
      this.filters.reset();
      this.silhouette.fill(NaN);
      this.lastPose = null;
      this.lastBody = null;
      this.hint = 'Colócate frente a la cámara, con el torso a la vista';
    }

    this.lightEstimator.update(this.sourceEl, now);
    this.renderer.render(this.scene, this.camera);
    this.drawOverlay();

    if (this.lastFrameTime) {
      const inst = 1000 / Math.max(1, now - this.lastFrameTime);
      this.fps = this.fps ? this.fps * 0.9 + inst * 0.1 : inst;
    }
    this.lastFrameTime = now;
    if (now - this.lastMetricsEmit > 250) {
      this.lastMetricsEmit = now;
      this.callbacks.onMetrics?.({
        fps: this.fps,
        inferenceMs: this.inferenceMs,
        tracking: !!this.lastPose,
        hint: this.hint,
        delegate: this.tracker.delegate,
        model: this.model,
        resolution: `${this.vw}×${this.vh}`,
        silhouette: this.tracker.maskSupported,
      });
    }
    this.scheduleNext();
  }

  private drawOverlay(): void {
    const ctx = this.overlayCtx;
    ctx.clearRect(0, 0, this.vw, this.vh);
    if (this.debug.mask && this.lastMask && this.lastPose) this.drawMask(this.lastMask);
    if (this.debug.skeleton && this.lastPose) this.drawSkeleton(this.lastPose);
  }

  private maskCanvas = document.createElement('canvas');
  private drawMask(mask: PoseMask): void {
    const c = this.maskCanvas;
    if (c.width !== mask.width || c.height !== mask.height) {
      c.width = mask.width;
      c.height = mask.height;
    }
    const mctx = c.getContext('2d')!;
    const imgData = mctx.createImageData(mask.width, mask.height);
    for (let i = 0; i < mask.data.length; i++) {
      const a = mask.data[i];
      imgData.data[i * 4] = 40;
      imgData.data[i * 4 + 1] = 200;
      imgData.data[i * 4 + 2] = 255;
      imgData.data[i * 4 + 3] = a * 110;
    }
    mctx.putImageData(imgData, 0, 0);
    this.overlayCtx.drawImage(c, 0, 0, this.vw, this.vh);
  }

  private drawSkeleton(pose: PoseFrame): void {
    const ctx = this.overlayCtx;
    const lw = Math.max(2, this.vw / 300);
    // Puntos ya filtrados (los que mueven la prenda), no los crudos.
    const P = (i: number) => [this.points[i * 3] + this.vw / 2, this.vh / 2 - this.points[i * 3 + 1]];
    ctx.lineWidth = lw;
    ctx.strokeStyle = 'rgba(0, 255, 170, 0.9)';
    for (const [a, b] of SKELETON) {
      if (pose.image[a].visibility < 0.3 || pose.image[b].visibility < 0.3) continue;
      const [x1, y1] = P(a);
      const [x2, y2] = P(b);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    for (let i = 0; i < 25; i++) {
      if (pose.image[i].visibility < 0.3) continue;
      const [x, y] = P(i);
      // Color por profundidad: rojo = más cerca de la cámara, azul = más lejos.
      const z = this.points[i * 3 + 2] / Math.max(1, this.lastBody?.shoulderWidth ?? 1);
      const k = THREE.MathUtils.clamp(0.5 + z, 0, 1);
      ctx.fillStyle = `rgb(${Math.round(255 * k)}, 80, ${Math.round(255 * (1 - k))})`;
      ctx.beginPath();
      ctx.arc(x, y, lw * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Contorno medido en la máscara (el "relieve" real del torso).
    const body = this.lastBody;
    if (!body) return;
    ctx.strokeStyle = 'rgba(255, 220, 0, 0.95)';
    const c = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (let i = 0; i < SILHOUETTE_LEVELS; i++) {
      const half = this.silhouette[i];
      if (!Number.isFinite(half)) continue;
      const t = i / (SILHOUETTE_LEVELS - 1);
      c.lerpVectors(body.shoulderMid, body.hipMid, t);
      s.lerpVectors(body.sideTop, body.sideBottom, t);
      const sx = s.x * half;
      const sy = s.y * half;
      ctx.beginPath();
      ctx.moveTo(c.x - sx + this.vw / 2, this.vh / 2 - (c.y - sy));
      ctx.lineTo(c.x + sx + this.vw / 2, this.vh / 2 - (c.y + sy));
      ctx.stroke();
    }
  }

  /** Foto del resultado (vídeo + prenda), tal y como se ve en pantalla. */
  async capture(): Promise<Blob> {
    if (!this.sourceEl || !this.vw) throw new Error('No hay imagen que capturar');
    const out = document.createElement('canvas');
    out.width = this.vw;
    out.height = this.vh;
    const ctx = out.getContext('2d')!;
    if (this.mirror) {
      ctx.translate(this.vw, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(this.sourceEl, 0, 0, this.vw, this.vh);
    // Renderizamos y copiamos en el mismo tick: el búfer WebGL sigue siendo válido.
    this.renderer.render(this.scene, this.camera);
    ctx.drawImage(this.glCanvas, 0, 0);
    return new Promise((resolve, reject) =>
      out.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo generar la imagen'))), 'image/jpeg', 0.92),
    );
  }

  private stopSource(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.sourceEl instanceof HTMLVideoElement) this.sourceEl.pause();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
  }

  destroy(): void {
    this.destroyed = true;
    this.stopSource();
    this.resizeObserver.disconnect();
    this.rig?.dispose();
    this.proxy.dispose();
    this.reliefMaterial.dispose();
    this.renderer.dispose();
    this.stage.remove();
  }
}
