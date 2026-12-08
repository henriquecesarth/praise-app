import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      'virtual:pwa-register': path.resolve(__dirname, 'src/test/pwa-register-stub.ts'),
    },
  },
  define: {
    // Vite resolves direct VITE_* reads statically; vi.stubEnv does not reach src/api.ts.
    'import.meta.env.VITE_MINISTRY_AUDIO_R2_ORIGIN': JSON.stringify(`https://${'a'.repeat(32)}.r2.cloudflarestorage.com`),
  },
  test: {
    environment: 'jsdom',
    // The local rehearsal packages are off in the product; their tests keep running with them on.
    env: { VITE_LOCAL_REHEARSAL_PACKAGES: '1' },
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
    clearMocks: true,
  },
});
