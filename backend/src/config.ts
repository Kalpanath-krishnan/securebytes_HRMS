import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { isUUID } from 'class-validator';

export function settings() {
  const path = resolve(__dirname, '../../.env');
  if (process.env.HRMS_SKIP_ENV_FILE !== '1' && existsSync(path)) process.loadEnvFile(path);
  const { AUTH_COMPANY_ID: companyId, JWT_SECRET: secret, POSTGRES_DB: database,
    POSTGRES_USER: user, POSTGRES_PASSWORD: password } = process.env;
  const port = Number(process.env.POSTGRES_PORT || 5432);
  if (!companyId || !isUUID(companyId) || !secret || secret.trim().length < 32)
    throw new Error('Set AUTH_COMPANY_ID (UUID) and JWT_SECRET (32+ random characters)');
  if (!database || !user || !password || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Check POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD and POSTGRES_PORT');
  return { companyId: companyId.toLowerCase(), secret,
    db: { host: '127.0.0.1', port, database, user, password, connectionTimeoutMillis: 3000 } };
}
