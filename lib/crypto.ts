/**
 * Cryptographic primitives for passwords, sessions, API keys, provider secrets,
 * webhooks, and TOTP MFA (otplib v13).
 * Security: uses Node 22 built-in CSPRNG, AES-256-GCM, scrypt, SHA-256, HMAC-SHA256,
 * and constant-time comparisons. Zero hardcoded secrets.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { generateSecret, generateURI, verifySync } from 'otplib';
import { WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS } from './constants';

const SCRYPT_KEYLEN = 64;
const SCRYPT_COST = 16384;
const GCM_IV_LENGTH = 12;

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  if (!/^[a-f0-9]+$/i.test(a) || !/^[a-f0-9]+$/i.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_COST }).toString('hex');
  return `scrypt:${SCRYPT_COST}:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 4 || parts[0] !== 'scrypt') return false;
  const cost = Number(parts[1]);
  const salt = parts[2];
  const expectedHex = parts[3];
  if (!Number.isInteger(cost) || cost <= 0 || !salt || !expectedHex) return false;
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN, { N: cost }).toString('hex');
  return safeEqualHex(derived, expectedHex);
}

export function encryptSecret(plaintext: string, key: Buffer): string {
  const iv = randomBytes(GCM_IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${ciphertext.toString('base64')}`;
}

export function decryptSecret(envelope: string, key: Buffer): string {
  const parts = envelope.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted secret envelope.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function maskSecretHint(plaintext: string): string {
  if (plaintext.length <= 8) return '****';
  return `${plaintext.slice(0, 4)}...${plaintext.slice(-4)}`;
}

export function generateApiKey(): { rawKey: string; prefix: string; salt: string; hash: string } {
  const rawBytes = randomBytes(32).toString('base64url');
  const rawKey = `nwl_${rawBytes}`;
  const prefix = rawKey.slice(0, 8);
  const salt = randomBytes(16).toString('hex');
  const hash = hashWithSalt(rawKey, salt);
  return { rawKey, prefix, salt, hash };
}

export function hashWithSalt(value: string, salt: string): string {
  return sha256Hex(`${salt}:${value}`);
}

export function signSessionToken(payload: string, secret: string): string {
  const sig = createHmac('sha256', secret).update(payload, 'utf8').digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(signedToken: string, secret: string): string | null {
  const idx = signedToken.lastIndexOf('.');
  if (idx <= 0) return null;
  const payload = signedToken.slice(0, idx);
  const sig = signedToken.slice(idx + 1);
  const expected = createHmac('sha256', secret).update(payload, 'utf8').digest('base64url');
  return safeEqualString(sig, expected) ? payload : null;
}

export function signWebhookPayload(rawBody: string, secret: string, timestampSeconds: number): string {
  const digest = createHmac('sha256', secret)
    .update(`${timestampSeconds}.${rawBody}`, 'utf8')
    .digest('hex');
  return `v1=${digest}`;
}

export function verifyWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | null;
  timestampHeader: string | null;
  secret: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): boolean {
  const {
    rawBody,
    signatureHeader,
    timestampHeader,
    secret,
    nowSeconds = Math.floor(Date.now() / 1000),
    toleranceSeconds = WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS,
  } = params;

  if (!signatureHeader || !timestampHeader || !secret) return false;
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > toleranceSeconds) {
    return false;
  }
  const provided = signatureHeader.startsWith('v1=') ? signatureHeader.slice(3) : '';
  const expected = createHmac('sha256', secret)
    .update(`${timestampHeader}.${rawBody}`, 'utf8')
    .digest('hex');
  return safeEqualHex(provided, expected);
}

export function createTotpSecret(email: string): { secret: string; uri: string } {
  const secret = generateSecret();
  const uri = generateURI({
    issuer: 'NEWSLEE',
    label: email,
    secret,
  });
  return { secret, uri };
}

export function verifyTotpCode(code: string, secret: string): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const result = verifySync({ token: code, secret });
  return result.valid;
}
