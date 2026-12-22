/**
 * SSRF validation guard for URLs and resolved IP addresses.
 * Security: blocks private, loopback, link-local, metadata, multicast, and reserved ranges.
 * Supports both IPv4 and IPv6 including IPv4-mapped IPv6 addresses.
 */

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { ValidationError } from './errors';

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

function inCidrV4(ipInt: number, base: string, prefix: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

const BLOCKED_V4_CIDRS: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

export function isBlockedIpAddress(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  const family = isIP(normalized);
  if (family === 0) return true;

  if (family === 4) {
    const num = ipv4ToInt(normalized);
    if (num === null) return true;
    return BLOCKED_V4_CIDRS.some(([base, prefix]) => inCidrV4(num, base, prefix));
  }

  // Handle IPv4-mapped IPv6 addresses such as ::ffff:169.254.169.254
  const mappedPrefix = '::ffff:';
  if (normalized.startsWith(mappedPrefix)) {
    const tail = normalized.slice(mappedPrefix.length);
    if (isIP(tail) === 4) {
      return isBlockedIpAddress(tail);
    }
  }

  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb')
  ) {
    return true;
  }
  if (normalized.startsWith('ff')) return true;
  return false;
}

export function validateUrlSchemeAndHost(rawUrl: string, allowDevLocalhost = false): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ValidationError('URL is malformed.');
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  const isHttps = parsed.protocol === 'https:';
  const isAllowedDevHttp = allowDevLocalhost && parsed.protocol === 'http:' && isLocalHost;

  if (!isHttps && !isAllowedDevHttp) {
    throw new ValidationError('Only HTTPS URLs are permitted.');
  }

  if (parsed.username || parsed.password) {
    throw new ValidationError('URLs with embedded credentials are rejected.');
  }

  const bareHost = host.replace(/^\[|\]$/g, '');
  if (!isAllowedDevHttp) {
    if (bareHost === 'localhost' || bareHost.endsWith('.local') || bareHost.endsWith('.internal')) {
      throw new ValidationError('Target host is restricted.');
    }
    if (isIP(bareHost) !== 0 && isBlockedIpAddress(bareHost)) {
      throw new ValidationError('Target IP range is restricted.');
    }
  }

  return parsed;
}

export type DnsResolver = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

const defaultDnsResolver: DnsResolver = async (hostname: string) => {
  const results = await lookup(hostname, { all: true, verbatim: true });
  return results;
};

export async function assertSafeUrl(
  rawUrl: string,
  options?: { allowDevLocalhost?: boolean; resolver?: DnsResolver }
): Promise<URL> {
  const allowDevLocalhost = options?.allowDevLocalhost ?? false;
  const parsed = validateUrlSchemeAndHost(rawUrl, allowDevLocalhost);
  const bareHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (allowDevLocalhost && (bareHost === 'localhost' || bareHost === '127.0.0.1' || bareHost === '::1')) {
    return parsed;
  }

  if (isIP(bareHost) !== 0) {
    if (isBlockedIpAddress(bareHost)) {
      throw new ValidationError('Target IP range is restricted.');
    }
    return parsed;
  }

  const resolver = options?.resolver ?? defaultDnsResolver;
  let records: Array<{ address: string; family: number }>;
  try {
    records = await resolver(bareHost);
  } catch {
    throw new ValidationError('Unable to resolve target hostname.');
  }

  if (records.length === 0) {
    throw new ValidationError('Target hostname resolved to no addresses.');
  }

  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      throw new ValidationError('Target host resolved to a restricted network address.');
    }
  }

  return parsed;
}
