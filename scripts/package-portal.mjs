import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const VALID_TARGETS = new Set(['poki', 'crazygames', 'itch']);
const EXPECTED_SDK_SRC = {
  poki: 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js',
  crazygames: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
};

const MAX_FILES = 1500;
const MAX_MOBILE_BYTES = 20 * 1024 * 1024;

function walkFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  let count = 0;
  let totalBytes = 0;
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = walkFiles(fullPath);
      count += sub.count;
      totalBytes += sub.totalBytes;
    } else if (entry.isFile()) {
      count += 1;
      totalBytes += fs.statSync(fullPath).size;
    }
  }
  return { count, totalBytes };
}

function inlineSingleFilePortalBuild(outDir) {
  const indexPath = path.join(outDir, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');

  const cssMatches = [...html.matchAll(/<link\b[^>]*href=["']\.\/(assets\/[^"']+\.css)["'][^>]*>\s*/gi)];
  for (const [fullTag, relPath] of cssMatches) {
    const cssPath = path.join(outDir, relPath);
    if (!fs.existsSync(cssPath)) {
      throw new Error(`Missing stylesheet asset to inline: ${cssPath}`);
    }
    const css = fs.readFileSync(cssPath, 'utf8');
    if (/<\/style/i.test(css)) {
      throw new Error(`Stylesheet ${relPath} contains closing </style tag; refusing unsafe inline`);
    }
    html = html.replace(fullTag, () => `<style>\n${css}\n</style>\n`);
  }

  const inlineAssets = {};
  const victoryPngPath = path.join(outDir, 'assets', 'pixel_fx', 'victory.png');
  if (fs.existsSync(victoryPngPath)) {
    inlineAssets['/assets/pixel_fx/victory.png'] =
      `data:image/png;base64,${fs.readFileSync(victoryPngPath).toString('base64')}`;
  }
  const inlineAssetsScript = `    <script>\n      window.__RELIC_RIFT_INLINE_ASSETS__ = ${JSON.stringify(inlineAssets)};\n    </script>\n`;
  if (!html.includes('</head>')) {
    throw new Error(`Cannot inject inline asset map into ${indexPath}: missing </head>`);
  }
  html = html.replace('</head>', () => `${inlineAssetsScript}  </head>`);

  const scriptMatches = [
    ...html.matchAll(/<script\b[^>]*src=["']\.\/(assets\/[^"']+\.js)["'][^>]*>\s*<\/script>\s*/gi),
  ];
  if (scriptMatches.length === 0) {
    throw new Error(`Expected at least one module script in ${indexPath} to inline`);
  }

  const inlineScripts = [];
  for (const [fullTag, relPath] of scriptMatches) {
    const jsPath = path.join(outDir, relPath);
    if (!fs.existsSync(jsPath)) {
      throw new Error(`Missing script asset to inline: ${jsPath}`);
    }
    const rawJs = fs.readFileSync(jsPath, 'utf8');
    if (/<!--/.test(rawJs)) {
      throw new Error(`Script ${relPath} contains HTML comment opener <!--; refusing unsafe inline`);
    }
    const safeJs = rawJs.replace(/(^|[^\\])<\/script/gi, (_, prefix) => `${prefix}<\\/script`);
    html = html.replace(fullTag, () => '');
    inlineScripts.push(`<script type="module">\n${safeJs}\n</script>`);
  }

  if (!html.includes('</body>')) {
    throw new Error(`Cannot inject inline module script into ${indexPath}: missing </body>`);
  }
  html = html.replace('</body>', () => `    ${inlineScripts.join('\n    ')}\n  </body>`);

  if (/(?:src|href)=["']\.?\/?assets\//.test(html)) {
    throw new Error(`Single-file build ${indexPath} still references external assets/ path`);
  }

  fs.writeFileSync(indexPath, html, 'utf8');
  fs.rmSync(path.join(outDir, 'assets'), { recursive: true, force: true });
}

function packageTarget(rootDir, target) {
  if (!VALID_TARGETS.has(target)) {
    throw new Error(`Invalid portal target "${target}". Expected one of: poki, crazygames, itch`);
  }

  const outDir = path.resolve(rootDir, 'dist-portals', target);
  const zipPath = path.resolve(rootDir, 'dist-portals', `relic-rift-${target}.zip`);

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.rmSync(zipPath, { force: true });

  const viteBin = path.resolve(rootDir, 'node_modules', '.bin', 'vite');
  execFileSync(viteBin, ['build'], {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_PORTAL: target,
    },
  });

  const indexPath = path.join(outDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error(`Missing index.html in ${outDir}`);
  }

  if (target === 'crazygames') {
    inlineSingleFilePortalBuild(outDir);
  }

  const html = fs.readFileSync(indexPath, 'utf8');
  if (/(?:src|href)=["']\/assets\//.test(html)) {
    throw new Error(`Portal ${target} index.html contains root-relative /assets/ path`);
  }
  if (/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(html)) {
    throw new Error(`Portal ${target} index.html still references external Google Fonts`);
  }
  const expectedSdk = EXPECTED_SDK_SRC[target];
  if (expectedSdk && !html.includes(expectedSdk)) {
    throw new Error(`Portal ${target} index.html missing expected SDK script: ${expectedSdk}`);
  }

  const stats = walkFiles(outDir);
  if (stats.count > MAX_FILES) {
    throw new Error(`Portal ${target} file count (${stats.count}) exceeds ${MAX_FILES}`);
  }
  if (stats.totalBytes > MAX_MOBILE_BYTES) {
    throw new Error(
      `Portal ${target} total size (${stats.totalBytes} bytes) exceeds 20 MB mobile limit`
    );
  }

  execFileSync('zip', ['-r', '-q', zipPath, '.'], {
    cwd: outDir,
    stdio: 'inherit',
  });

  const zipSizeKb = (fs.statSync(zipPath).size / 1024).toFixed(1);
  const rawSizeMb = (stats.totalBytes / (1024 * 1024)).toFixed(2);
  console.log(
    `[portal:${target}] packaged ${zipPath} (${zipSizeKb} KB zip, ${rawSizeMb} MB raw, ${stats.count} files)`
  );
}

const requested = process.argv.slice(2);
const targets = requested.length > 0 ? requested : ['poki', 'crazygames', 'itch'];
const rootDir = path.resolve(import.meta.dirname, '..');

for (const target of targets) {
  packageTarget(rootDir, target.trim().toLowerCase());
}
