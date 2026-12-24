/**
 * Countries directory and live feed coverage aggregation service.
 * Fetches international ISO 3166-1 alpha-2 country metadata through SafeFetcher
 * (RestCountries v3.1) with deterministic local fallback and zero persistent storage.
 */

import {
  COUNTRIES,
  COUNTRY_CACHE_TTL_MS,
  type CountryMeta,
} from './constants';
import { safeFetcher } from './safe-fetch';
import type { CountrySummary } from './schemas';
import { getStore, readCachedArticles } from './store';
import { parseSafeJson } from './xml';

const REST_COUNTRIES_URL = 'https://restcountries.com/v3.1/all?fields=cca2,name,region';

export function normalizeCountryQuery(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return undefined;
  return trimmed === 'uk' ? 'gb' : trimmed;
}

export function normalizeCountryCode(raw?: string | null): string {
  const normalized = normalizeCountryQuery(raw);
  if (!normalized) return 'global';
  const catalog = getStore().countriesDirectoryCache?.entries ?? COUNTRIES;
  const byCode = catalog.find((c) => c.code === normalized);
  if (byCode) return byCode.code;
  const byName = catalog.find((c) => c.name.toLowerCase() === normalized);
  if (byName) return byName.code;
  if (/^[a-z]{2}$/.test(normalized)) return normalized;
  return 'global';
}

export function getCountryName(code: string): string {
  const norm = normalizeCountryQuery(code) ?? 'global';
  const catalog = getStore().countriesDirectoryCache?.entries ?? COUNTRIES;
  return catalog.find((c) => c.code === norm)?.name ?? norm.toUpperCase();
}

export async function refreshCountriesFromApi(force = false): Promise<readonly CountryMeta[]> {
  const store = getStore();
  const nowMs = Date.now();
  if (!force && store.countriesDirectoryCache && store.countriesDirectoryCache.expiresAtMs > nowMs) {
    return store.countriesDirectoryCache.entries;
  }

  try {
    const res = await safeFetcher.fetchText({
      url: REST_COUNTRIES_URL,
      timeoutMs: 6_000,
    });
    const parsed = parseSafeJson(res.body);
    if (!Array.isArray(parsed)) {
      return store.countriesDirectoryCache?.entries ?? COUNTRIES;
    }

    const entries: CountryMeta[] = [{ code: 'global', name: 'Global / International', region: 'Global' }];
    const seen = new Set<string>(['global']);

    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const cca2 = typeof rec.cca2 === 'string' ? rec.cca2.trim().toLowerCase() : '';
      const nameObj = rec.name && typeof rec.name === 'object' ? (rec.name as Record<string, unknown>) : null;
      const commonName = nameObj && typeof nameObj.common === 'string' ? nameObj.common.trim() : '';
      const region = typeof rec.region === 'string' && rec.region.trim() ? rec.region.trim() : 'World';
      if (!cca2 || cca2.length !== 2 || !commonName || seen.has(cca2)) continue;
      seen.add(cca2);
      entries.push({ code: cca2, name: commonName, region });
    }

    if (entries.length > 10) {
      store.countriesDirectoryCache = {
        entries,
        expiresAtMs: nowMs + COUNTRY_CACHE_TTL_MS,
      };
      return entries;
    }
  } catch {
    // Preserve availability via deterministic COUNTRIES catalog when upstream directory is unreachable.
  }

  return store.countriesDirectoryCache?.entries ?? COUNTRIES;
}

export function listCountries(options?: { q?: string; activeOnly?: boolean }): CountrySummary[] {
  const store = getStore();
  const baseCatalog = store.countriesDirectoryCache?.entries ?? COUNTRIES;
  const cachedArticles = readCachedArticles();

  const articleCounts = new Map<string, number>();
  for (const article of cachedArticles) {
    const code = normalizeCountryQuery(article.country) ?? 'global';
    articleCounts.set(code, (articleCounts.get(code) ?? 0) + 1);
  }

  const sourceCounts = new Map<string, number>();
  for (const source of store.sources.values()) {
    if (!source.enabled) continue;
    const code = normalizeCountryQuery(source.country) ?? 'global';
    sourceCounts.set(code, (sourceCounts.get(code) ?? 0) + 1);
  }

  const byCode = new Map<string, CountrySummary>();
  for (const meta of baseCatalog) {
    byCode.set(meta.code, {
      code: meta.code,
      name: meta.name,
      region: meta.region,
      articleCount: articleCounts.get(meta.code) ?? 0,
      sourceCount: sourceCounts.get(meta.code) ?? 0,
    });
  }

  for (const [code, count] of articleCounts.entries()) {
    if (!byCode.has(code)) {
      byCode.set(code, {
        code,
        name: code.toUpperCase(),
        region: 'International',
        articleCount: count,
        sourceCount: sourceCounts.get(code) ?? 0,
      });
    }
  }

  for (const [code, sCount] of sourceCounts.entries()) {
    if (!byCode.has(code)) {
      byCode.set(code, {
        code,
        name: code.toUpperCase(),
        region: 'International',
        articleCount: articleCounts.get(code) ?? 0,
        sourceCount: sCount,
      });
    }
  }

  let rows = Array.from(byCode.values());
  if (options?.activeOnly) {
    rows = rows.filter((c) => c.articleCount > 0 || c.sourceCount > 0);
  }
  if (options?.q) {
    const term = options.q.trim().toLowerCase();
    rows = rows.filter(
      (c) =>
        c.code.toLowerCase().includes(term) ||
        c.name.toLowerCase().includes(term) ||
        c.region.toLowerCase().includes(term)
    );
  }

  rows.sort((a, b) => {
    const aActive = a.articleCount > 0 || a.sourceCount > 0;
    const bActive = b.articleCount > 0 || b.sourceCount > 0;
    if (aActive !== bActive) return aActive ? -1 : 1;
    if (aActive && bActive) {
      if (a.articleCount !== b.articleCount) return b.articleCount - a.articleCount;
      if (a.sourceCount !== b.sourceCount) return b.sourceCount - a.sourceCount;
    }
    return a.name.localeCompare(b.name);
  });

  return rows;
}
