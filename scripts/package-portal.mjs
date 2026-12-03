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
