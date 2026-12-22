/**
 * Hardened XML and JSON parsers for untrusted upstream feeds.
 * Security: disables entity processing/DTDs to prevent XXE and billion-laughs attacks.
 * JSON parser rejects prototype-pollution keys and enforces max nesting depth.
 */

import { XMLParser } from 'fast-xml-parser';
import { JSON_MAX_DEPTH, SAFE_FETCH_MAX_BYTES } from './constants';
import { PayloadTooLargeError, ValidationError } from './errors';

const FORBIDDEN_XML_PATTERNS = [
  /<!DOCTYPE\b/i,
  /<!ENTITY\b/i,
  /SYSTEM\s+["']/i,
];

const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function parseSafeXml(xml: string): Record<string, unknown> {
  if (Buffer.byteLength(xml, 'utf8') > SAFE_FETCH_MAX_BYTES) {
    throw new PayloadTooLargeError('XML payload exceeds size cap.');
  }

  for (const pattern of FORBIDDEN_XML_PATTERNS) {
    if (pattern.test(xml)) {
      throw new ValidationError('XML payload rejected: DTD and entity declarations are prohibited.');
    }
  }

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    processEntities: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    trimValues: true,
    parseTagValue: false,
  });

  const parsed: unknown = parser.parse(xml);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ValidationError('XML feed did not parse into an object structure.');
  }
  return parsed as Record<string, unknown>;
}

function inspectJsonSafety(value: unknown, depth: number): void {
  if (depth > JSON_MAX_DEPTH) {
    throw new ValidationError('JSON feed exceeds maximum nesting depth.');
  }
  if (value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) {
      inspectJsonSafety(item, depth + 1);
    }
    return;
  }
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_JSON_KEYS.has(key)) {
      throw new ValidationError('JSON feed contains prohibited prototype-pollution key.');
    }
    inspectJsonSafety(val, depth + 1);
  }
}

export function parseSafeJson(raw: string): unknown {
  if (Buffer.byteLength(raw, 'utf8') > SAFE_FETCH_MAX_BYTES) {
    throw new PayloadTooLargeError('JSON payload exceeds size cap.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ValidationError('Feed payload is not valid JSON.');
  }
  inspectJsonSafety(parsed, 0);
  return parsed;
}
