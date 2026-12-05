import fs from 'node:fs';
import path from 'node:path';

async function main() {
  const distServer = path.resolve(process.cwd(), 'dist', 'server.mjs');
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd && fs.existsSync(distServer)) {
    const mod = await import('./dist/server.mjs');
    await mod.startServer();
    return;
  }

  try {
    const mod = await import('./src/server/bootstrap.ts');
    await mod.startServer();
  } catch (err) {
    if (fs.existsSync(distServer)) {
      const mod = await import('./dist/server.mjs');
      await mod.startServer();
      return;
    }
    throw err;
  }
}

main().catch((err) => {
  console.error('Failed to start AURA server:', err);
  process.exit(1);
});
