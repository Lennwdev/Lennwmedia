import { FilesetResolver, InteractiveSegmenterLegacy as InteractiveSegmenter } from '@mediapipe/tasks-vision';
import { loadLocalModel, REMOTE_WASM } from '../tracking/poseTracker';

/**
 * Respaldo con IA para el recorte: el segmentador interactivo de MediaPipe
 * (MagicTouch) separa "el objeto que hay bajo estos puntos" aunque tenga el
 * mismo color que el fondo (camiseta blanca sobre blanco). Se carga solo
 * cuando el recorte por color no es fiable; todo sigue en el dispositivo.
 */
const REMOTE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/latest/magic_touch.tflite';

let pending: Promise<InteractiveSegmenter | null> | null = null;

function getSegmenter(): Promise<InteractiveSegmenter | null> {
  if (!pending) {
    pending = (async () => {
      const base = import.meta.env.BASE_URL;
      const local = await loadLocalModel(`${base}models/magic_touch.tflite`);
      const attempts = [
        ...(local ? [{ wasm: `${base}mediapipe/wasm`, model: local }] : []),
        { wasm: REMOTE_WASM, model: { modelAssetPath: REMOTE_MODEL } },
      ];
      for (const a of attempts) {
        try {
          const fileset = await FilesetResolver.forVisionTasks(a.wasm);
          // CPU: es una sola imagen y evita leer texturas de la GPU (falla en algunas).
          return await InteractiveSegmenter.createFromOptions(fileset, {
            baseOptions: { ...a.model, delegate: 'CPU' },
            outputCategoryMask: true,
            outputConfidenceMasks: false,
          });
        } catch (err) {
          console.warn('[ObjectSegmenter] intento fallido', a.wasm, err);
        }
      }
      return null;
    })();
  }
  return pending;
}

/**
 * Máscara (1 = objeto) del tamaño del lienzo, o null si el modelo no está
 * disponible. `points` en coordenadas normalizadas (0..1) sobre la prenda.
 */
export async function segmentObject(canvas: HTMLCanvasElement, points: { x: number; y: number }[]): Promise<Uint8Array | null> {
  const seg = await getSegmenter();
  if (!seg) return null;
  return new Promise((resolve) => {
    try {
      seg.segment(canvas, { scribble: points }, (result) => {
        const m = result.categoryMask;
        if (!m) return resolve(null);
        const src = m.getAsUint8Array();
        const out = new Uint8Array(canvas.width * canvas.height);
        // La máscara puede venir a otra resolución: muestreo al más cercano.
        for (let y = 0; y < canvas.height; y++) {
          const sy = Math.min(m.height - 1, Math.floor((y * m.height) / canvas.height));
          for (let x = 0; x < canvas.width; x++) {
            const sx = Math.min(m.width - 1, Math.floor((x * m.width) / canvas.width));
            // MagicTouch marca el objeto con 0 y el resto con 255.
            out[y * canvas.width + x] = src[sy * m.width + sx] === 0 ? 1 : 0;
          }
        }
        m.close();
        resolve(out);
      });
    } catch (err) {
      console.warn('[ObjectSegmenter]', err);
      resolve(null);
    }
  });
}
