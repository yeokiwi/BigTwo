// Local development: run the API/socket server and the Vite dev server together.
// Vite proxies /socket.io through to the Node process (see client/vite.config.js).

import { spawn } from 'node:child_process';

const children = [];

function run(name, command, args, env = {}) {
  const child = spawn(command, args, {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, ...env },
    shell: false,
  });
  child.on('exit', (code) => {
    console.log(`[${name}] exited with code ${code}`);
    shutdown();
  });
  children.push(child);
  return child;
}

function shutdown() {
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

run('server', process.execPath, ['--watch', 'server/index.js'], { PORT: process.env.PORT || '3000' });
run('client', 'npm', ['--prefix', 'client', 'run', 'dev']);

console.log('\n  Big Two dev: open http://localhost:5173\n');
