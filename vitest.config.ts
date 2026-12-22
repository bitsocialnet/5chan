import babel from '@rolldown/plugin-babel';
import { reactCompilerPreset } from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  // The app is built with the React Compiler, whose caching can hide a value read outside React's state. The code
  // that takes a payment is tested as it ships; the rest of the suite runs without the compiler, which is faster.
  plugins: [babel({ include: [/\/src\/hooks\/use-(?:pass-purchase|stored-pass)\.ts$/, /\/src\/views\/pass(?:-auth)?\/[^/]+\.tsx$/], presets: [reactCompilerPreset()] })],
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    // The scripts fixtures use node:test and run in the dedicated Jev helper workflow. Task worktrees
    // under .claude/worktrees are other checkouts of this repository, with their own tests.
    exclude: [...configDefaults.exclude, 'scripts/jev/tests/**', 'scripts/visual-qa/tests/**', '.claude/worktrees/**'],
    coverage: {
      include: ['src/**/*.{ts,tsx}', 'electron/**/*.{js,mjs}'],
      exclude: [
        '**/*.d.ts',
        '**/*.test.*',
        '**/__tests__/**',
        'src/**/index.ts',
        'src/**/index.tsx',
        'src/generated/**',
        'src/env.d.ts',
        'src/globals.d.ts',
        'src/modules.d.ts',
        'src/sw.ts',
        'src/lib/dev-tools.ts',
        'electron/**/*.test.js',
        'electron/vite-config.js',
        'electron/vite.preload.config.js',
      ],
    },
  },
});
