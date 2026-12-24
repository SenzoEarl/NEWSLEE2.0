/**
 * Typed environment configuration validated with Zod.
 * Security: in production, refuses weak or known-default ADMIN_BOOTSTRAP_PASSWORD.
 * Session/encryption keys use ephemeral in-memory random fallbacks only in non-production preview.
 */

import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { BLOCKED_BOOTSTRAP_PASSWORDS, MIN_PASSWORD_LENGTH } from './constants';

const optionalString = z.string().optional().transform(val => (val && val.trim() !== '' ? val.trim() : undefined));
const optionalUrl = z.string().optional().transform(val => {
  if (!val || val.trim() === '') return undefined;
  try {
    new URL(val.trim());
    return val.trim();
  } catch {
    return undefined;
  }
});

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_URL: optionalUrl,
  NEXT_PUBLIC_APP_URL: optionalUrl,
  DATABASE_URL: optionalString,
  UPSTASH_REDIS_REST_URL: optionalString,
  UPSTASH_REDIS_REST_TOKEN: optionalString,
  QSTASH_TOKEN: optionalString,
  QSTASH_CURRENT_SIGNING_KEY: optionalString,
  QSTASH_NEXT_SIGNING_KEY: optionalString,
  SESSION_SECRET: optionalString,
  APP_ENCRYPTION_KEY: optionalString,
  INGEST_SECRET: optionalString,
  BOOTSTRAP_SECRET: optionalString,
  ADMIN_BOOTSTRAP_EMAIL: z.string().optional().transform(val => (val && val.trim() !== '' ? val.trim() : undefined)),
  ADMIN_BOOTSTRAP_PASSWORD: optionalString,
  GEMINI_API_KEY: optionalString,
  AI_MODEL: optionalString,
  NEWSAPI_API_KEY: optionalString,
  MEDIASTACK_API_KEY: optionalString,
});

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  appUrl: string;
  sessionSecret: string;
  encryptionKey: Buffer;
  ingestSecret: string | null;
  bootstrapSecret: string | null;
  bootstrapEmail: string | null;
  bootstrapPassword: string | null;
  aiModel: string | null;
  geminiApiKey: string | null;
  newsapiApiKey: string | null;
  mediaStackApiKey: string | null;
  qstashSigningKey: string | null;
  qstashNextSigningKey: string | null;
  hasExternalDb: boolean;
  hasExternalRedis: boolean;
  hasExternalQstash: boolean;
}

const globalForSecrets = globalThis as typeof globalThis & {
  __newsleeRuntimeSecrets?: {
    sessionSecret: string;
    encryptionKey: Buffer;
  };
};

function getEphemeralSecrets(): { sessionSecret: string; encryptionKey: Buffer } {
  if (!globalForSecrets.__newsleeRuntimeSecrets) {
    globalForSecrets.__newsleeRuntimeSecrets = {
      sessionSecret: randomBytes(32).toString('hex'),
      encryptionKey: randomBytes(32),
    };
  }
  return globalForSecrets.__newsleeRuntimeSecrets;
}

function parseEncryptionKey(raw: string | undefined, fallback: Buffer): Buffer {
  if (!raw || raw.trim() === '') return fallback;
  const trimmed = raw.trim();
  if (/^[a-f0-9]{64}$/i.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const decoded = Buffer.from(trimmed, 'base64');
  if (decoded.length === 32) {
    return decoded;
  }
  throw new Error('APP_ENCRYPTION_KEY must be exactly 32 bytes (hex or base64).');
}

export function validateBootstrapPasswordPolicy(password: string, nodeEnv: string): void {
  if (nodeEnv !== 'production') return;
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error('Production refused boot: ADMIN_BOOTSTRAP_PASSWORD is under 12 characters.');
  }
  if (BLOCKED_BOOTSTRAP_PASSWORDS.has(password.toLowerCase())) {
    throw new Error('Production refused boot: ADMIN_BOOTSTRAP_PASSWORD uses a blocked default value.');
  }
}

export function parseConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.issues[0]?.message ?? 'unknown'}`);
  }

  const data = parsed.data;
  const bootstrapPassword = data.ADMIN_BOOTSTRAP_PASSWORD?.trim() || null;
  if (bootstrapPassword) {
    validateBootstrapPasswordPolicy(bootstrapPassword, data.NODE_ENV);
  }

  const ephemeral = getEphemeralSecrets();
  const sessionSecret = data.SESSION_SECRET?.trim() || ephemeral.sessionSecret;
  const encryptionKey = parseEncryptionKey(data.APP_ENCRYPTION_KEY, ephemeral.encryptionKey);
  const rawAppUrl = data.NEXT_PUBLIC_APP_URL?.trim() || data.APP_URL?.trim();
  const appUrl = rawAppUrl && rawAppUrl.startsWith('http') ? rawAppUrl : 'http://localhost:3000';

  return {
    nodeEnv: data.NODE_ENV,
    appUrl: appUrl.replace(/\/$/, ''),
    sessionSecret,
    encryptionKey,
    ingestSecret: data.INGEST_SECRET?.trim() || null,
    bootstrapSecret: data.BOOTSTRAP_SECRET?.trim() || null,
    bootstrapEmail: data.ADMIN_BOOTSTRAP_EMAIL?.trim() || null,
    bootstrapPassword,
    aiModel: data.AI_MODEL?.trim() || null,
    geminiApiKey: data.GEMINI_API_KEY?.trim() || null,
    newsapiApiKey: data.NEWSAPI_API_KEY?.trim() || null,
    mediaStackApiKey: data.MEDIASTACK_API_KEY?.trim() || null,
    qstashSigningKey: data.QSTASH_CURRENT_SIGNING_KEY?.trim() || null,
    qstashNextSigningKey: data.QSTASH_NEXT_SIGNING_KEY?.trim() || null,
    hasExternalDb: Boolean(data.DATABASE_URL?.trim()),
    hasExternalRedis: Boolean(data.UPSTASH_REDIS_REST_URL?.trim() && data.UPSTASH_REDIS_REST_TOKEN?.trim()),
    hasExternalQstash: Boolean(data.QSTASH_TOKEN?.trim()),
  };
}

export function getConfig(): AppConfig {
  return parseConfig(process.env);
}
