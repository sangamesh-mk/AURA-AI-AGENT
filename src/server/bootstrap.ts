import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { AgentOrchestrator } from './agent/orchestrator';
import { createDefaultToolRegistry } from './agent/toolRegistry';
import { createApiRouter } from './api/routes';
import { SqliteAuraRepository } from './db/database';
import { createDefaultAIProvider } from './integrations/aiProvider';
import { LiveCrustdataClient } from './integrations/crustdata';
import { LiveGmailClient } from './integrations/gmail';
import { LiveN8nClient } from './integrations/n8n';
import { LiveOlostepClient } from './integrations/olostep';

export async function startServer(): Promise<void> {
  const app = express();
  const rawPort = process.env.PORT;
  const nginxPort = process.env.NGINX_PORT;
  const PORT = Number(
    rawPort && rawPort !== nginxPort ? rawPort : process.env.DEFAULT_APP_PORT || 3000,
  );

  const distDir = path.resolve(process.cwd(), 'dist');
  const runningBundledServer = import.meta.url.endsWith('server.mjs');
  const isProd = (process.env.NODE_ENV === 'production' || runningBundledServer) && fs.existsSync(distDir);

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (isProd || req.secure || req.header('x-forwarded-proto') === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
  app.use(express.json({ limit: '15mb' }));

  const repo = new SqliteAuraRepository();
  const aiProvider = createDefaultAIProvider();
  const registry = createDefaultToolRegistry();
  const crustdata = new LiveCrustdataClient();
  const olostep = new LiveOlostepClient();
  const n8n = new LiveN8nClient();
  const gmail = new LiveGmailClient();

  const orchestrator = new AgentOrchestrator({
    repo,
    aiProvider,
    registry,
    crustdata,
    olostep,
    n8n,
    gmail,
  });

  app.use(
    '/api',
    createApiRouter({
      repo,
      aiProvider,
      orchestrator,
      crustdata,
      olostep,
      n8n,
      gmail,
    }),
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.originalUrl.startsWith('/api') || req.path.startsWith('/api')) {
      const msg = err instanceof Error ? err.message : 'Internal API error.';
      if (/malformed|corrupt|not a database|disk image/i.test(msg)) {
        try {
          const recovered = repo.recoverFromCorruption?.();
          if (recovered) {
            res.status(503).json({
              error: 'Workspace cache database recovered from disk corruption. Retrying...',
              recovered: true,
            });
            return;
          }
        } catch (recErr) {
          console.error('SQLite recovery failed:', recErr);
        }
      }
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      if (status >= 500) {
        console.error('API server error:', err);
      }
      const safeMessage =
        isProd && status >= 500 ? 'Internal server error. Please retry.' : msg;
      res.status(status).json({ error: safeMessage });
      return;
    }
    next(err);
  });

  if (isProd) {
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      }),
    );
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1h',
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  await new Promise<void>((resolve) => {
    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`AURA server listening on http://localhost:${PORT}`);
      resolve();
    });
    server.keepAliveTimeout = 65_000;
    server.headersTimeout = 66_000;

    const shutdown = () => {
      try {
        repo.close?.();
      } catch {
        // Ignore close error
      }
      server.close(() => process.exit(0));
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  });
}
