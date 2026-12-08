import { createReadStream, existsSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

/**
 * Solo en desarrollo: sirve /_lab/* desde ./lab-photos (fotos de prueba del
 * escáner que no se versionan ni entran en el build).
 */
function labPhotos(): Plugin {
  const dir = join(process.cwd(), 'lab-photos');
  return {
    name: 'lab-photos',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/_lab', (req, res, next) => {
        const file = normalize(join(dir, decodeURIComponent((req.url ?? '').split('?')[0])));
        if (!file.startsWith(dir) || !existsSync(file)) return next();
        res.setHeader('Content-Type', file.endsWith('.png') ? 'image/png' : 'image/jpeg');
        createReadStream(file).pipe(res);
      });
    },
  };
}

// `npm run dev:https` sirve por HTTPS en la red local: los móviles solo
// permiten la cámara en contextos seguros (https o localhost).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), labPhotos(), ...(mode === 'https' ? [basicSsl()] : [])],
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
}));
