import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@myfirebase': path.resolve(__dirname, 'src/firebaseauth/myfirebase.ts'),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
