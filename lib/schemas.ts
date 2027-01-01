/**
 * Shared Zod 4 validation schemas and TypeScript boundary types.
 * Single source of truth for request parsing, response envelopes, and OpenAPI generation.
 * Security: strict objects reject unknown keys and enforce string length caps.
 */

import { z } from 'zod';
import {
  API_SCOPES,
  MAX_NEWS_LIMIT,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  SOURCE_TIERS,
  SOURCE_TYPES,
  WEBHOOK_EVENTS,
  AI_MAX_INPUT_ARTICLES,
} from './constants';

export const ApiErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'UPSTREAM_ERROR',
  'SERVICE_DEGRADED',
  'INTERNAL_ERROR',
]);

export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string(),
    correlationId: z.string().uuid(),
  }),
});

export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;

export const SourceTypeSchema = z.enum(SOURCE_TYPES);
export const SourceTierSchema = z.enum(SOURCE_TIERS);
export const ApiScopeSchema = z.enum(API_SCOPES);
export const WebhookEventSchema = z.enum(WEBHOOK_EVENTS);

export const ArticleSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  sourceId: z.string().min(1).max(64),
  sourceName: z.string().min(1).max(120),
  sourceTier: SourceTierSchema,
  title: z.string().min(1).max(300),
  summary: z.string().max(1000),
  contentHtml: z.string().max(50_000),
  canonicalUrl: z.string().url().max(2048),
  imageUrl: z.string().max(2048).nullable(),
  imageAlt: z.string().max(300).nullable(),
  author: z.string().max(160).nullable(),
  category: z.string().min(1).max(64),
  tags: z.array(z.string().max(48)).max(12),
  language: z.string().min(2).max(12),
  country: z.string().trim().min(2).max(12).default('global'),
  publishedAt: z.string().datetime(),
  fetchedAt: z.string().datetime(),
  readingTimeMinutes: z.number().int().min(1).max(60),
  isStale: z.boolean(),
});

export type Article = z.infer<typeof ArticleSchema>;

export const NewsQuerySchema = z
  .object({
    q: z.string().trim().max(160).optional(),
    source: z.string().trim().max(64).optional(),
    category: z.string().trim().max(64).optional(),
    tier: SourceTierSchema.optional(),
    language: z.string().trim().max(12).optional(),
    country: z.string().trim().max(12).optional(),
    breaking: z.enum(['true', 'false', '1', '0']).optional(),
    sort: z.enum(['latest', 'breaking']).optional(),
    since: z.string().datetime().optional(),
    cursor: z.string().trim().max(256).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_NEWS_LIMIT).default(20),
  })
  .strict();

export type NewsQuery = z.infer<typeof NewsQuerySchema>;

export const NewsPageSchema = z.object({
  items: z.array(ArticleSchema),
  nextCursor: z.string().nullable(),
  totalCached: z.number().int().nonnegative(),
  totalMatched: z.number().int().nonnegative(),
  isStale: z.boolean(),
  cacheFreshSeconds: z.number().int().positive(),
  cacheTtlSeconds: z.number().int().positive(),
  feedSeq: z.number().int().nonnegative(),
});

export type NewsPage = z.infer<typeof NewsPageSchema>;

export const SourceCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    url: z.string().trim().url().max(2048),
    type: SourceTypeSchema,
    tier: SourceTierSchema.default('tier1'),
    category: z.string().trim().min(2).max(64),
    language: z.string().trim().min(2).max(12).default('en'),
    country: z.string().trim().min(2).max(12).default('global'),
    scheduleMinutes: z.number().int().min(5).max(1440).default(15),
    enabled: z.boolean().default(true),
    headers: z.record(z.string().max(64), z.string().max(256)).default({}),
  })
  .strict();

export type SourceCreateInput = z.infer<typeof SourceCreateSchema>;

export const SourceUpdateSchema = SourceCreateSchema.partial().strict();
export type SourceUpdateInput = z.infer<typeof SourceUpdateSchema>;

export const SourceRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string().url(),
  type: SourceTypeSchema,
  tier: SourceTierSchema,
  category: z.string(),
  language: z.string(),
  country: z.string().default('global'),
  scheduleMinutes: z.number().int(),
  enabled: z.boolean(),
  headers: z.record(z.string(), z.string()),
  lastFetchAt: z.string().datetime().nullable(),
  lastStatus: z.enum(['ok', 'error', 'pending', 'degraded']),
  lastError: z.string().nullable(),
  etag: z.string().nullable(),
  lastModified: z.string().nullable(),
  articleCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type SourceRecord = z.infer<typeof SourceRecordSchema>;

export const PublicSourceSchema = SourceRecordSchema.pick({
  id: true,
  name: true,
  type: true,
  tier: true,
  category: true,
  language: true,
  country: true,
  enabled: true,
  lastFetchAt: true,
  lastStatus: true,
  articleCount: true,
});

export type PublicSource = z.infer<typeof PublicSourceSchema>;

export const CountrySummarySchema = z.object({
  code: z.string().min(2).max(12),
  name: z.string().min(1).max(120),
  region: z.string().min(1).max(64),
  articleCount: z.number().int().nonnegative(),
  sourceCount: z.number().int().nonnegative(),
});

export type CountrySummary = z.infer<typeof CountrySummarySchema>;

export const LoginSchema = z
  .object({
    email: z.string().trim().email().max(160),
    password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  })
  .strict();

export const BootstrapSchema = z
  .object({
    email: z.string().trim().email().max(160),
    password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
    secret: z.string().max(256).optional(),
  })
  .strict();

export const MfaVerifySchema = z
  .object({
    challengeId: z.string().uuid(),
    code: z.string().trim().regex(/^\d{6}$/),
  })
  .strict();

export const MfaActionSchema = z
  .object({
    action: z.enum(['setup', 'enable', 'disable']),
    code: z.string().trim().regex(/^\d{6}$/).optional(),
    auditNote: z.string().trim().max(240).optional(),
  })
  .strict();

export const ChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  })
  .strict();

export const ProviderKeyCreateSchema = z
  .object({
    provider: z.string().trim().min(2).max(64),
    label: z.string().trim().min(2).max(120),
    apiKey: z.string().trim().min(8).max(512),
  })
  .strict();

export const ClientKeyCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    scopes: z.array(ApiScopeSchema).min(1).max(3),
    expiresInDays: z.number().int().min(1).max(365).nullable().default(90),
  })
  .strict();

export const ClientKeyPatchSchema = z
  .object({
    action: z.enum(['revoke']),
    auditNote: z.string().trim().min(3).max(240),
  })
  .strict();

export const WebhookCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    url: z.string().trim().url().max(2048),
    events: z.array(WebhookEventSchema).min(1).max(3),
    enabled: z.boolean().default(true),
  })
  .strict();

export const WebhookPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    rotateSecret: z.boolean().optional(),
    sendTest: z.boolean().optional(),
    events: z.array(WebhookEventSchema).min(1).max(3).optional(),
    auditNote: z.string().trim().max(240).optional(),
  })
  .strict();

export const SettingsPatchSchema = z
  .object({
    siteTitle: z.string().trim().min(2).max(80).optional(),
    cacheFreshMinutes: z.number().int().min(5).max(60).optional(),
    cacheStaleMinutes: z.number().int().min(5).max(60).optional(),
    defaultLanguage: z.string().trim().min(2).max(12).optional(),
    publicFeedEnabled: z.boolean().optional(),
    aiRecommendationsEnabled: z.boolean().optional(),
    auditNote: z.string().trim().max(240).optional(),
  })
  .strict();

export const DestructiveConfirmSchema = z
  .object({
    confirmation: z.string().trim().min(1).max(120),
    auditNote: z.string().trim().min(3).max(240),
  })
  .strict();

export const RecommendationRequestSchema = z
  .object({
    articleIds: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(AI_MAX_INPUT_ARTICLES).optional(),
    focusTopics: z.array(z.string().trim().max(48)).max(6).default([]),
    limit: z.number().int().min(1).max(10).default(4),
  })
  .strict();

export const RecommendationItemSchema = z.object({
  articleId: z.string().regex(/^[a-f0-9]{64}$/),
  score: z.number().min(0).max(100),
  reason: z.string().min(1).max(240),
});

export const RecommendationResponseSchema = z.object({
  mode: z.enum(['ai', 'deterministic']),
  items: z.array(RecommendationItemSchema),
  cached: z.boolean(),
});

export type RecommendationResponse = z.infer<typeof RecommendationResponseSchema>;

export const AdminSettingsSchema = z.object({
  siteTitle: z.string(),
  cacheFreshMinutes: z.number().int(),
  cacheStaleMinutes: z.number().int(),
  defaultLanguage: z.string(),
  publicFeedEnabled: z.boolean(),
  aiRecommendationsEnabled: z.boolean(),
  updatedAt: z.string().datetime(),
});

export type AdminSettings = z.infer<typeof AdminSettingsSchema>;

export const SentimentLabelSchema = z.enum(['positive', 'negative', 'neutral', 'mixed']);
export type SentimentLabel = z.infer<typeof SentimentLabelSchema>;

export const ImpactTypeSchema = z.enum(['positive', 'negative', 'mixed', 'uncertain']);
export type ImpactType = z.infer<typeof ImpactTypeSchema>;

export const ImpactSeveritySchema = z.enum(['high', 'medium', 'low']);
export type ImpactSeverity = z.infer<typeof ImpactSeveritySchema>;

export const AffectedGroupSchema = z.object({
  group: z.string().min(1).max(100),
  impactType: ImpactTypeSchema,
  severity: ImpactSeveritySchema,
  howAffected: z.string().min(1).max(360),
});

export type AffectedGroup = z.infer<typeof AffectedGroupSchema>;

export const ArticleSentimentSchema = z.object({
  label: SentimentLabelSchema,
  score: z.number().int().min(-100).max(100),
  confidence: z.number().int().min(0).max(100),
  tone: z.string().min(1).max(80),
  rationale: z.string().min(1).max(360),
});

export type ArticleSentiment = z.infer<typeof ArticleSentimentSchema>;

export const EconomicOutlookSchema = z.enum(['positive', 'negative', 'neutral', 'mixed', 'minimal']);
export type EconomicOutlook = z.infer<typeof EconomicOutlookSchema>;

export const EconomicSeveritySchema = z.enum(['high', 'medium', 'low', 'negligible']);
export type EconomicSeverity = z.infer<typeof EconomicSeveritySchema>;

export const EconomicAnalysisSchema = z.object({
  outlook: EconomicOutlookSchema,
  severity: EconomicSeveritySchema,
  summary: z.string().min(1).max(520),
  affectedSectors: z.array(z.string().min(1).max(80)).max(6),
  costAndPricePressure: z.string().min(1).max(300),
  marketSignal: z.string().min(1).max(300),
  drivers: z.array(z.string().min(1).max(160)).max(4),
});

export type EconomicAnalysis = z.infer<typeof EconomicAnalysisSchema>;

export const ArticleAnalysisSchema = z.object({
  sentiment: ArticleSentimentSchema,
  summaryAnalysis: z.string().min(1).max(800),
  keyTakeaways: z.array(z.string().min(1).max(280)).min(1).max(5),
  affectedGroups: z.array(AffectedGroupSchema).min(1).max(6),
  economicAnalysis: EconomicAnalysisSchema,
  outlook: z.string().min(1).max(360),
  mode: z.enum(['ai', 'deterministic']),
  model: z.string().max(80).nullable(),
  analyzedAt: z.string().datetime(),
  notice: z.string().max(240).nullable(),
});

export type ArticleAnalysis = z.infer<typeof ArticleAnalysisSchema>;

export const ArticleEnrichmentPayloadSchema = z.object({
  articleId: z.string().regex(/^[a-f0-9]{64}$/),
  contentHtml: z.string().max(50_000),
  contentSource: z.enum(['publisher', 'feed_excerpt']),
  fullTextAvailable: z.boolean(),
  readingTimeMinutes: z.number().int().min(1).max(60),
  wordCount: z.number().int().nonnegative(),
  excerptReason: z.string().max(200).nullable(),
  analysis: ArticleAnalysisSchema,
  cached: z.boolean(),
});

export type ArticleEnrichmentPayload = z.infer<typeof ArticleEnrichmentPayloadSchema>;

