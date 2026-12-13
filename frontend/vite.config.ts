import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        /** Keeps the wallet library in its own cacheable production chunk. */
        manualChunks(id) {
          if (id.includes('/node_modules/ethers/')) return 'ethers';
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}', 'sepolia/*.test.{ts,tsx}'],
    coverage: {
      include: ['src/**/*.{ts,tsx}', 'sepolia/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.*',
        'src/main.tsx',
        'sepolia/*.test.*',
        'sepolia/main.tsx',
      ],
      thresholds: { lines: 90 },
    },
  },
});
