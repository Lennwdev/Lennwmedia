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
    let attempts: Array<{ wasm: string; model: string; delegate: 'GPU' | 'CPU' }> = [
      { wasm: `${base}mediapipe/wasm`, model: `${base}models/pose_landmarker_${variant}.task`, delegate: 'GPU' },
      { wasm: `${base}mediapipe/wasm`, model: `${base}models/pose_landmarker_${variant}.task`, delegate: 'CPU' },
      { wasm: REMOTE_WASM, model: REMOTE_MODEL(variant), delegate: 'GPU' },
      { wasm: REMOTE_WASM, model: REMOTE_MODEL(variant), delegate: 'CPU' },
    ];
    if (forceCPU) attempts = attempts.filter((a) => a.delegate === 'CPU');
    let lastError: unknown;
    for (const attempt of attempts) {
      try {
        const fileset = await FilesetResolver.forVisionTasks(attempt.wasm);
        this.landmarker = await PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: attempt.model, delegate: attempt.delegate },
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
        console.warn('[PoseTracker] intento fallido', attempt, err);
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
