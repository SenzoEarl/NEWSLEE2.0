/**
 * Provider API adapter delegating through SafeFetcher and JSON hardening.
 * Uses composition over inheritance so each adapter exposes an immutable narrow literal type.
 */

import { JsonSourceAdapter } from './json';
import { RssSourceAdapter } from './rss';
import type { Article, SourceRecord } from '../schemas';
import type { FetchAdapterResult, RawFeedItem, SourceAdapter } from './types';

export class ProviderSourceAdapter implements SourceAdapter {
  public readonly type = 'provider' as const;
  private readonly delegate = new JsonSourceAdapter();

  public validate(source: Pick<SourceRecord, 'url' | 'type'>): Promise<void> {
    return this.delegate.validate(source);
  }

  public fetch(source: SourceRecord, headers?: Record<string, string>): Promise<FetchAdapterResult> {
    return this.delegate.fetch(source, headers);
  }

  public parse(rawItems: RawFeedItem[], source: SourceRecord): Article[] {
    return this.delegate.parse(rawItems, source);
  }
}

const ADAPTER_REGISTRY: Record<SourceRecord['type'], SourceAdapter> = {
  rss: new RssSourceAdapter(),
  json: new JsonSourceAdapter(),
  provider: new ProviderSourceAdapter(),
};

export function getSourceAdapter(type: SourceRecord['type']): SourceAdapter {
  return ADAPTER_REGISTRY[type];
}
