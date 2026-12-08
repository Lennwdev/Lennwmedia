import { FilesetResolver, PoseLandmarker, type PoseLandmarkerResult } from '@mediapipe/tasks-vision';

export type ModelVariant = 'lite' | 'full';
export type FrameSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;

export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface PoseMask {
  data: Float32Array;
  width: number;
  height: number;
}

/** Resultado crudo de un fotograma: 33 puntos en imagen (0..1) y en metros. */
export interface PoseFrame {
  image: Landmark[];
  world: Landmark[];
  mask: PoseMask | null;
}

const MEDIAPIPE_VERSION = '1.3.0';
const REMOTE_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const REMOTE_MODEL = (v: ModelVariant) =>
  `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${v}/float16/latest/pose_landmarker_${v}.task`;

/**
 * Busca el modelo servido junto a la app: primero el `.task` original y, si el
 * hosting no admite ese formato, una copia en base64 (`.task.b64.txt`, la genera
 * `npm run build:portable`). Devuelve null si no hay ninguno.
 */
async function loadLocalModel(stem: string): Promise<{ modelAssetPath?: string; modelAssetBuffer?: Uint8Array } | null> {
  try {
    const res = await fetch(`${stem}.task`, { method: 'HEAD' });
    const type = res.headers.get('content-type') ?? '';
    if (res.ok && !type.includes('text/html')) return { modelAssetPath: `${stem}.task` };
  } catch {
    /* sigue con la copia base64 */
  }
  try {
    const res = await fetch(`${stem}.task.b64.txt`);
    if (!res.ok) return null;
    const bin = atob((await res.text()).trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { modelAssetBuffer: bytes };
  } catch {
    return null;
  }
}

const copyLandmarks = (src: { x: number; y: number; z: number; visibility?: number }[]): Landmark[] =>
  src.map((l) => ({ x: l.x, y: l.y, z: l.z, visibility: l.visibility ?? 1 }));

/**
 * Envuelve MediaPipe Pose Landmarker. Todo se ejecuta en el dispositivo:
 * los fotogramas de la cámara nunca salen del navegador.
 */
export class PoseTracker {
  private landmarker: PoseLandmarker | null = null;
  private lastTimestamp = 0;
  private emptyMasks = 0;
  delegate: 'GPU' | 'CPU' = 'GPU';
  /**
   * Algunas GPU no permiten leer la máscara (texturas float). Si tras varios
   * fotogramas con persona la máscara llega vacía, se desactiva y el motor sigue
   * con el perfil corporal estimado.
   */
  maskSupported = true;

  private checkMask(data: Float32Array): void {
    let any = false;
    for (let i = 0; i < data.length; i += 97) {
      if (data[i] > 0.5) {
        any = true;
        break;
      }
    }
    this.emptyMasks = any ? 0 : this.emptyMasks + 1;
    if (this.emptyMasks > 15) this.maskSupported = false;
  }

  async init(variant: ModelVariant, forceCPU = false): Promise<void> {
    const base = import.meta.env.BASE_URL;
    const localWasm = `${base}mediapipe/wasm`;
    const localModel = await loadLocalModel(`${base}models/pose_landmarker_${variant}`);
    type Attempt = { wasm: string; model: { modelAssetPath?: string; modelAssetBuffer?: Uint8Array }; delegate: 'GPU' | 'CPU' };
    let attempts: Attempt[] = [];
    for (const delegate of ['GPU', 'CPU'] as const) {
      if (localModel) attempts.push({ wasm: localWasm, model: localModel, delegate });
    }
    for (const delegate of ['GPU', 'CPU'] as const) {
      attempts.push({ wasm: REMOTE_WASM, model: { modelAssetPath: REMOTE_MODEL(variant) }, delegate });
    }
    if (forceCPU) attempts = attempts.filter((a) => a.delegate === 'CPU');
    let lastError: unknown;
    for (const attempt of attempts) {
      try {
        const fileset = await FilesetResolver.forVisionTasks(attempt.wasm);
        this.landmarker = await PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { ...attempt.model, delegate: attempt.delegate },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
          outputSegmentationMasks: true,
        });
        this.delegate = attempt.delegate;
        return;
      } catch (err) {
        lastError = err;
        console.warn('[PoseTracker] intento fallido', attempt.wasm, attempt.delegate, err);
      }
    }
    throw lastError instanceof Error ? lastError : new Error('No se pudo cargar el modelo de pose');
  }

  /** Detecta la pose. `wantMask` copia la máscara de silueta (lectura de GPU, costosa). */
  detect(source: FrameSource, timestampMs: number, wantMask: boolean): PoseFrame | null {
    if (!this.landmarker) return null;
    const ts = Math.max(timestampMs, this.lastTimestamp + 1);
    this.lastTimestamp = ts;
    let frame: PoseFrame | null = null;
    this.landmarker.detectForVideo(source, ts, (result: PoseLandmarkerResult) => {
      if (!result.landmarks.length) return;
      let mask: PoseMask | null = null;
      const m = result.segmentationMasks?.[0];
      if (wantMask && m && this.maskSupported) {
        try {
          const data = m.getAsFloat32Array().slice();
          mask = { data, width: m.width, height: m.height };
          this.checkMask(data);
        } catch {
          this.maskSupported = false;
        }
      }
      frame = {
        image: copyLandmarks(result.landmarks[0]),
        world: copyLandmarks(result.worldLandmarks[0]),
        mask,
      };
    });
    return frame;
  }

  close(): void {
    this.landmarker?.close();
    this.landmarker = null;
  }
}
