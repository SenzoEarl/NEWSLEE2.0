/**
 * SourceAdapter interface implemented by every ingestion source type.
 */

import type { Article, SourceRecord } from '../schemas';

export interface RawFeedItem {
  title: string;
  url: string;
  summary?: string | null;
  contentHtml?: string | null;
  imageUrl?: string | null;
  imageAlt?: string | null;
  author?: string | null;
  category?: string | null;
  country?: string | null;
  tags?: string[];
  publishedAt?: string | null;
}

export interface FetchAdapterResult {
  items: RawFeedItem[];
  notModified: boolean;
  etag: string | null;
  lastModified: string | null;
}

export interface SourceAdapter {
  readonly type: SourceRecord['type'];
  validate(source: Pick<SourceRecord, 'url' | 'type'>): Promise<void>;
  fetch(source: SourceRecord, headers?: Record<string, string>): Promise<FetchAdapterResult>;
  parse(rawItems: RawFeedItem[], source: SourceRecord): Article[];
}
