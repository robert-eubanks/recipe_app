import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = 'http://localhost:5001';

// The components are plain .js files that contain JSX, so tell esbuild to read
// every .js file under src as JSX.
export default defineConfig({
  plugins: [react({ include: /\.(js|jsx)$/ })],
  esbuild: { loader: 'jsx', include: /src\/.*\.jsx?$/, exclude: [] },
  optimizeDeps: { esbuildOptions: { loader: { '.js': 'jsx' } } },
  server: {
    port: 3000,
    // In development the API runs separately on 5001.
    proxy: { '/api': API, '/uploads': API },
  },
  // The backend serves this folder in production.
  build: { outDir: 'build', emptyOutDir: true, sourcemap: false },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/setupTests.js'],
    css: false,
    restoreMocks: false,
  },
});
