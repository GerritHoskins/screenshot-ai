import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const { version: appVersion } = JSON.parse(
  readFileSync(resolve(__dirname, 'package.json'), 'utf8'),
) as { version: string };

const rootSrc = resolve(__dirname, 'src');
const outDir = resolve(__dirname, 'dist');

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@gerrithoskins/screenshot-ai-core'] })],
    build: {
      outDir: resolve(outDir, 'main'),
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'apps/desktop/src/main/index.ts'),
        },
        external: ['keytar'], // Externalize keytar - native module must not be bundled
      },
    },
    resolve: {
      alias: {
        '@': rootSrc,
        '@shared-types': resolve(rootSrc, 'types'),
        '@providers': resolve(rootSrc, 'providers'),
        '@security': resolve(rootSrc, 'security'),
        '@logging': resolve(rootSrc, 'logging'),
        '@errors': resolve(rootSrc, 'errors'),
        '@prompts': resolve(rootSrc, 'prompts'),
        '@utils': resolve(rootSrc, 'utils'),
        '@context': resolve(rootSrc, 'context'),
        '@settings': resolve(rootSrc, 'settings'),
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@gerrithoskins/screenshot-ai-core'] })],
    build: {
      outDir: resolve(outDir, 'preload'),
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'apps/desktop/src/preload/index.ts'),
          overlay: resolve(__dirname, 'apps/desktop/src/preload/overlay.ts'),
          chooser: resolve(__dirname, 'apps/desktop/src/preload/chooser.ts'),
          shield: resolve(__dirname, 'apps/desktop/src/preload/shield.ts'),
        },
      },
    },
    resolve: {
      alias: {
        '@': rootSrc,
        '@shared-types': resolve(rootSrc, 'types'),
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'apps/desktop/src/renderer'),
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    build: {
      outDir: resolve(outDir, 'renderer'),
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'apps/desktop/src/renderer/index.html'),
          overlay: resolve(__dirname, 'apps/desktop/src/renderer/overlay.html'),
          settings: resolve(__dirname, 'apps/desktop/src/renderer/settings.html'),
          chooser: resolve(__dirname, 'apps/desktop/src/renderer/chooser.html'),
          shield: resolve(__dirname, 'apps/desktop/src/renderer/shield.html'),
        },
      },
    },
    resolve: {
      alias: {
        '@': rootSrc,
        '@shared-types': resolve(rootSrc, 'types'),
        '@utils': resolve(rootSrc, 'utils'),
      },
    },
  },
});
