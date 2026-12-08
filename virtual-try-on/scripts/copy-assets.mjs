// Copia el runtime WASM de MediaPipe y descarga los modelos de pose a /public,
// para que la app no dependa de CDNs de terceros en tiempo de ejecución.
// Si la descarga falla, la app usa la URL pública de Google como respaldo.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmDst = join(root, 'public/mediapipe/wasm');
const modelsDst = join(root, 'public/models');

const MODELS = {
  'pose_landmarker_lite.task':
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task',
  'pose_landmarker_full.task':
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task',
  // Segmentador de objetos (escáner de prendas: prendas claras sobre fondo claro).
  'magic_touch.tflite':
    'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/latest/magic_touch.tflite',
};

if (existsSync(wasmSrc)) {
  mkdirSync(wasmDst, { recursive: true });
  cpSync(wasmSrc, wasmDst, { recursive: true });
  console.log('[assets] WASM de MediaPipe copiado a public/mediapipe/wasm');
}

mkdirSync(modelsDst, { recursive: true });
for (const [name, url] of Object.entries(MODELS)) {
  const out = join(modelsDst, name);
  if (existsSync(out)) continue;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    console.log(`[assets] Modelo descargado: ${name}`);
  } catch (err) {
    console.warn(`[assets] No se pudo descargar ${name} (${err.message}). Se usará la URL remota.`);
  }
}
