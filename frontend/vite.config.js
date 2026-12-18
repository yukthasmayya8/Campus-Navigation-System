import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, /api and /uploads are proxied to the backend (same-origin => cookies just work).
// Default to deployed backend for local UI testing; switch to localhost:4000 when running backend locally.
const devTarget = process.env.VITE_DEV_API_TARGET || 'https://campus-navigation-system-5bj3.onrender.com';
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': devTarget, '/uploads': devTarget } },
});
