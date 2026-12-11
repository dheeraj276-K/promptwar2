import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { chromium, type Browser } from 'playwright';
import { createApiApp } from '../server/app.js';

export function resolveChromiumExecutablePath(): string | undefined {
  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  try {
    const defaultExec = chromium.executablePath();
    if (defaultExec && fs.existsSync(defaultExec)) {
      return undefined;
    }
  } catch {
    // Fall back to container/system Chromium paths when Playwright default is absent
  }

  const candidates = [
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ];

  return candidates.find((candidate) => fs.existsSync(candidate));
}

export async function launchHeadlessBrowser(): Promise<Browser> {
  const executablePath = resolveChromiumExecutablePath();
  return chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
}

export async function startTestAppServer(): Promise<{ server: http.Server; baseUrl: string }> {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('Production client build not found in dist/. Run npm run build first.');
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use('/api', createApiApp());
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 3000;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}
