import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run dev:https` sirve por HTTPS en la red local: los móviles solo
// permiten la cámara en contextos seguros (https o localhost).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), ...(mode === 'https' ? [basicSsl()] : [])],
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
}));
