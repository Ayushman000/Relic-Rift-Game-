import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const PORTAL_SDK_SCRIPTS: Record<string, string> = {
  poki: '<script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>',
  crazygames: '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>',
};

function createPortalHtmlPlugin(portalTarget: string): Plugin {
  return {
    name: 'portal-html-transform',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        // Remove external font stylesheet/preconnect tags so strict portal CSPs (e.g. Poki) do not block requests
        let updated = html.replace(
          /\s*<link[^>]+https:\/\/fonts\.(?:googleapis|gstatic)\.com[^>]*>\s*/gi,
          '\n'
        );
        const sdkScript = PORTAL_SDK_SCRIPTS[portalTarget];
        if (sdkScript) {
          updated = updated.replace('</head>', `    ${sdkScript}\n  </head>`);
        }
        return updated;
      },
    },
  };
}

export default defineConfig(() => {
  const portalTarget = (process.env.VITE_PORTAL ?? '').trim().toLowerCase();
  if (portalTarget && !['poki', 'crazygames', 'itch'].includes(portalTarget)) {
    throw new Error(`Unsupported VITE_PORTAL target: ${portalTarget}`);
  }

  const rootDir = import.meta.dirname;
  const outDirRel = portalTarget ? `dist-portals/${portalTarget}` : 'dist';
  let resolvedOutDir = path.resolve(rootDir, outDirRel);

  return {
    base: portalTarget ? './' : '/',
    build: {
      outDir: outDirRel,
      emptyOutDir: true,
    },
    plugins: [
      react(),
      tailwindcss(),
      ...(portalTarget ? [createPortalHtmlPlugin(portalTarget)] : []),
      // Copies src/assets into outDir so asset URLs still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        configResolved(config) {
          resolvedOutDir = path.resolve(config.root, config.build.outDir);
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(resolvedOutDir, 'src/assets');
          if (fs.existsSync(resolvedOutDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
