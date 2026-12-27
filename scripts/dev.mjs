import { spawn } from 'node:child_process';

// Separate POSIX process groups let us stop npm and its watch processes together.
const servers = ['dev:frontend', 'dev:backend'].map(script =>
  spawn(process.execPath, [process.env.npm_execpath, 'run', script], {
    detached: true,
    stdio: 'inherit',
  })
);

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const server of servers) {
    if (!server.pid) continue;
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
}

for (const server of servers) {
  server.once('exit', code => stop(code ?? 1));
  server.once('error', error => {
    console.error(error.message);
    stop(1);
  });
}
process.once('SIGINT', () => stop(130));
process.once('SIGTERM', () => stop(143));
