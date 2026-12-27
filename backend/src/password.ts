import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 ** 2 },
      (err, key) => err ? reject(err) : resolve(key));
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return 'scrypt-v1:' + salt + ':' + (await derive(password, salt)).toString('hex');
}

export async function matches(password: string, hash?: string | null) {
  const parts = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(hash ?? '');
  // Do the same expensive work for absent and unprovisioned users.
  const key = await derive(password, parts?.[1] ?? randomBytes(16).toString('hex'));
  return !!parts && timingSafeEqual(key, Buffer.from(parts[2], 'hex'));
}
