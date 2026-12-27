import { createApp } from './app';
import { settings } from './config';

async function start() {
  settings();
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(3001, '127.0.0.1');
  console.log('HRMS API listening on http://127.0.0.1:3001/api/v1');
}
start().catch(() => {
  console.error('API startup failed. Check root environment settings and port 3001.');
  process.exitCode = 1;
});
