import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const workspace = dirname(dirname(fileURLToPath(import.meta.url)));
const host = '127.0.0.1';

async function main() {
  const port = Number(process.env.BANKLAB_PORT ?? 4173);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('BANKLAB_PORT phải là cổng từ 1024 đến 65535.');
  }
  const key = process.env.BANKLAB_HTTPS_KEY;
  const cert = process.env.BANKLAB_HTTPS_CERT;
  if (Boolean(key) !== Boolean(cert)) throw new Error('HTTPS yêu cầu cả BANKLAB_HTTPS_KEY và BANKLAB_HTTPS_CERT.');
  const tls = key && cert ? { key: readFileSync(key), cert: readFileSync(cert) } : undefined;
  const stopFile = process.env.BANKLAB_STOP_FILE;
  const runId = process.env.BANKLAB_RUN_ID;
  if (Boolean(stopFile) !== Boolean(runId)) throw new Error('Cấu hình dừng cần cả BANKLAB_STOP_FILE và BANKLAB_RUN_ID.');
  const protocol = tls ? 'https' : 'http';
  const origin = `${protocol}://${host}:${port}`;
  const staticDir = join(workspace, 'dist');
  if (!existsSync(join(staticDir, 'index.html'))) throw new Error('Thiếu bản build giao diện. Hãy chạy npm run build.');
  const { app, close } = createApp({
    databasePath: process.env.BANKLAB_DB_PATH ?? join(workspace, 'data', 'banking.sqlite'),
    sessionSecret: process.env.BANKLAB_SESSION_SECRET || undefined,
    origin,
    staticDir,
    enforceHost: true,
  });
  const server = tls ? createHttpsServer(tls, app) : createServer(app);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        resolve();
      });
    });
  } catch (error) {
    close();
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'EADDRINUSE') {
      throw new Error(`Cổng ${port} đang được sử dụng.`, { cause: error });
    }
    throw error;
  }

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(watcher);
    server.close(() => close());
    server.closeIdleConnections();
  };
  const watcher = stopFile && runId ? setInterval(() => {
    try {
      if (readFileSync(stopFile, 'utf8').trim() === runId) stop();
    } catch {
      // File tín hiệu chỉ xuất hiện trong lúc lệnh dừng đang chạy.
    }
  }, 250) : undefined;
  watcher?.unref();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  console.log(`CSRF Banking Lab đang chạy tại ${origin}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Không thể khởi động CSRF Banking Lab.');
  process.exitCode = 1;
});
