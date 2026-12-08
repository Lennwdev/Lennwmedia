// Build para hostings que no sirven archivos .task (p. ej. páginas de claude.ai):
// añade a dist/ una copia base64 de cada modelo y elimina los binarios no servibles.
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(process.cwd(), 'dist/models');
for (const f of readdirSync(dir).filter((n) => n.endsWith('.task') || n.endsWith('.tflite'))) {
  writeFileSync(join(dir, `${f}.b64.txt`), readFileSync(join(dir, f)).toString('base64'));
  rmSync(join(dir, f));
  console.log(`[portable] ${f} → ${f}.b64.txt`);
}
// La variante "module" del WASM no se usa en navegador.
for (const f of readdirSync(join(process.cwd(), 'dist/mediapipe/wasm')).filter((n) => n.includes('_module_'))) {
  rmSync(join(process.cwd(), 'dist/mediapipe/wasm', f));
}
