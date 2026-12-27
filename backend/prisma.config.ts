import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'prisma/config';

const envFile = resolve(__dirname, '../.env');
if (process.env.HRMS_SKIP_ENV_FILE !== '1' && existsSync(envFile)) process.loadEnvFile(envFile);

const { POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_PORT } = process.env;
const encode = encodeURIComponent;
const url = POSTGRES_DB && POSTGRES_USER && POSTGRES_PASSWORD
  ? `postgresql://${encode(POSTGRES_USER)}:${encode(POSTGRES_PASSWORD)}@127.0.0.1:${POSTGRES_PORT || '5432'}/${encode(POSTGRES_DB)}`
  : undefined;

if (!url && process.argv.includes('migrate')) {
  throw new Error('Set POSTGRES_DB, POSTGRES_USER and POSTGRES_PASSWORD in the root .env before migrations.');
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  ...(url ? { datasource: { url } } : {}),
});
