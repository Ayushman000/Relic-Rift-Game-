import express from 'express';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiApp } from './serverApp.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

export async function createServer() {
  const app = createApiApp();
  const isProd = process.env.NODE_ENV === 'production';

  // Mount Vite middleware in development, static dist in production
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const staticLimiter = rateLimit({
      windowMs: 60_000,
      limit: 120,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many requests. Please try again later.' },
    });
    app.use(staticLimiter);
    app.use(express.static(distDir, { dotfiles: 'ignore' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Relic Rift server listening on http://0.0.0.0:${PORT}`);
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 5_000;
  return server;
}

const isDirectEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === __filename;
const isVercelRuntime = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
if (!isVercelRuntime && isDirectEntrypoint) {
  createServer().catch((err) => {
    console.error('Failed to start server:', err instanceof Error ? err.message : 'Startup failure');
    process.exit(1);
  });
}
