import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import publicApiRouter from './src/routes/publicApi.ts';
import adminApiRouter from './src/routes/adminApi.ts';
import type { ApiClientRequest } from './src/middleware/apiSecurity.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env['PORT'] || 3000);

// Trust reverse proxy for accurate client IP & rate limiting
app.set('trust proxy', 1);

// Baseline security headers (avoid X-Frame-Options so AI Studio iframe preview works)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-XSS-Protection', '0');
  next();
});

// Capture raw request body for exact HMAC-SHA256 verification
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as ApiClientRequest).rawBody = buf.toString('utf8');
    },
  })
);

// Public versioned REST API (/api/v1/*)
app.use('/api/v1', publicApiRouter);

// Authenticated Administration REST API (/api/admin/*)
app.use('/api/admin', adminApiRouter);

// Unknown API route handler
app.use('/api', (_req, res) => {
  res.status(404).json({
    success: false,
    status: 'not_found',
    message: 'API endpoint not found.',
    data: null,
  });
});

// Centralized API error handler (never leaks stack traces or DB internals)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json({
      success: false,
      status: 'invalid_json',
      message: 'Malformed JSON request body.',
      data: null,
    });
    return;
  }
  console.error('Unhandled server error:', err);
  res.status(500).json({
    success: false,
    status: 'server_error',
    message: 'An unexpected server error occurred.',
    data: null,
  });
});

async function startServer() {
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Keyledger Licensing Platform listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
