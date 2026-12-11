import { execFileSync, spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, '../..');
const API_DIR = path.resolve(WEB_DIR, '../api');

const API_PORT = '3100';
const WEB_PORT = '5174';
const TEST_DB_NAME = 'ztransit_phase3m_e2e';
const TEST_DB_URL =
  process.env.E2E_DATABASE_URL ||
  `postgresql://ztransit:ztransit_dev_password@127.0.0.1:5432/${TEST_DB_NAME}`;
const HARD_CEILING_MS = 6 * 60_000;

// Safety: refuse to run against anything but the disposable E2E database.
if (!TEST_DB_URL.endsWith(`/${TEST_DB_NAME}`)) {
  console.error(`Refusing to start: DATABASE_URL must target ${TEST_DB_NAME}.`);
  process.exit(2);
}

const children = [];

function killTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // already exited
  }
}

function cleanupAndExit(code) {
  for (const c of children) killTree(c);
  process.exit(code);
}

function probe(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(Boolean(res.statusCode && res.statusCode < 500));
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForUrl(url, label, timeoutMs = 45_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await probe(url)) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${label} at ${url}`);
}

const ceiling = setTimeout(() => {
  console.error(`E2E runner hard ceiling (${HARD_CEILING_MS / 1000}s) reached; terminating.`);
  cleanupAndExit(3);
}, HARD_CEILING_MS);

async function main() {
  const t0 = Date.now();
  const apiProc = spawn(process.execPath, [path.join(API_DIR, 'dist/server.js')], {
    cwd: API_DIR,
    stdio: 'ignore',
    env: { ...process.env, NODE_ENV: 'test', PORT: API_PORT, DATABASE_URL: TEST_DB_URL },
  });
  children.push(apiProc);

  const viteBin = path.resolve(WEB_DIR, '../../node_modules/vite/bin/vite.js');
  const webProc = spawn(
    process.execPath,
    [viteBin, '--port', WEB_PORT, '--host', '127.0.0.1', '--strictPort'],
    {
      cwd: WEB_DIR,
      stdio: 'ignore',
      env: { ...process.env, VITE_API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
    },
  );
  children.push(webProc);

  await waitForUrl(`http://127.0.0.1:${API_PORT}/api/health`, 'API backend');
  await waitForUrl(`http://127.0.0.1:${WEB_PORT}/`, 'Vite frontend');
  console.log(`[runner] servers ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  const playwrightCli = path.resolve(WEB_DIR, '../../node_modules/@playwright/test/cli.js');
  const pw = spawn(process.execPath, [playwrightCli, 'test', ...process.argv.slice(2)], {
    cwd: WEB_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      E2E_MANAGED_SERVERS: '1',
      E2E_BASE_URL: `http://127.0.0.1:${WEB_PORT}`,
      E2E_API_BASE: `http://127.0.0.1:${API_PORT}`,
      E2E_DATABASE_URL: TEST_DB_URL,
    },
  });
  children.push(pw);

  pw.on('close', (code) => {
    console.log(`[runner] playwright finished (exit ${code}) after ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    clearTimeout(ceiling);
    cleanupAndExit(code ?? 1);
  });
}

main().catch((err) => {
  console.error(err);
  cleanupAndExit(1);
});
