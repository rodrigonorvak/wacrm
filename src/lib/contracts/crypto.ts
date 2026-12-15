import crypto from 'node:crypto';

const IV_LENGTH = 12;

function key(): Buffer {
  const keyHex = process.env.ENCRYPTION_KEY;
  if (!keyHex || !/^[0-9a-f]{64}$/i.test(keyHex)) {
    throw new Error('ENCRYPTION_KEY must be a 64-character hexadecimal key');
  }
  return crypto
    .createHmac('sha256', Buffer.from(keyHex, 'hex'))
    .update('wacrm/contracts/v1')
    .digest();
}

/** AES-256-GCM, `c1:iv:tag:ciphertext` (hex). */
export function encryptText(plain: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['c1', iv.toString('hex'), cipher.getAuthTag().toString('hex'), data.toString('hex')].join(':');
}

export function decryptText(payload: string): string {
  const [version, ivHex, tagHex, dataHex, ...extra] = payload.split(':');
  if (version !== 'c1' || extra.length || !ivHex || !tagHex || !dataHex) {
    throw new Error('Unrecognized encrypted payload');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}

export function encryptJson(value: unknown): string {
  return encryptText(JSON.stringify(value));
}

export function decryptJson<T>(payload: string): T {
  return JSON.parse(decryptText(payload)) as T;
}

/** URL-safe random token for the client form link. */
export function newFormToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function randomPassword(): string {
  return crypto.randomBytes(18).toString('base64url');
}

/** Constant-time HMAC-SHA256 (hex) check used by the Autentique webhook. */
export function verifyHmacHex(secret: string, rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
