import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const host = '127.0.0.1';
const port = 4174;
const workspace = fileURLToPath(new URL('../', import.meta.url));
export const browserOrigin = `http://${host}:${port}`;

async function assertPortFree() {
  const probe = createServer();
  const listening = once(probe, 'listening');
  probe.listen(port, host);
  try {
    await listening;
  } catch (cause) {
    throw new Error(`Cannot reserve ${browserOrigin} for browser tests.`, { cause });
  }
  const closed = once(probe, 'close');
  probe.close();
  await closed;
}

export default async function startBrowserServer() {
  await assertPortFree();
  const dataDir = join(workspace, 'data');
  await mkdir(dataDir, { recursive: true });
  const directory = await mkdtemp(join(dataDir, 'browser-test-'));
  const stopFile = join(directory, 'stop');
  const runId = randomUUID();
  let output = '';
  let startupError: Error | undefined;

  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: workspace,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      BANKLAB_PORT: String(port),
      BANKLAB_DB_PATH: ':memory:',
      BANKLAB_HTTPS_KEY: '',
      BANKLAB_HTTPS_CERT: '',
      BANKLAB_SESSION_SECRET: '',
      BANKLAB_STOP_FILE: stopFile,
      BANKLAB_RUN_ID: runId,
    },
  });
  const capture = (chunk: Buffer) => { output = (output + chunk.toString('utf8')).slice(-4000); };
  server.stdout.on('data', capture);
  server.stderr.on('data', capture);
  server.on('error', (error) => { startupError = error; });
  const closed = new Promise<void>((resolve) => { server.once('close', () => resolve()); });

  async function stop() {
    try {
      if (server.pid && server.exitCode === null && server.signalCode === null) {
        await writeFile(stopFile, runId, 'utf8');
        const graceful = await Promise.race([closed.then(() => true), setTimeout(4000, false, { ref: false })]);
        if (!graceful) server.kill();
      }
      await closed;
    } finally {
      await unlink(stopFile).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      await rmdir(directory);
    }
  }

  try {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      if (startupError) throw startupError;
      if (server.exitCode !== null || server.signalCode !== null) break;
      if (output.includes(browserOrigin)) {
        const health = await fetch(`${browserOrigin}/api/health`, { signal: AbortSignal.timeout(2000) });
        if (health.ok) return stop;
      }
      await setTimeout(100);
    }
    throw new Error(`Browser test server failed to start at ${browserOrigin}.\n${output.trim()}`);
  } catch (error) {
    await stop();
    throw error;
  }
}
