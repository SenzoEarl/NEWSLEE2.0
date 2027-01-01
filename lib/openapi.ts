/**
 * OpenAPI 3.1 specification builder aligned with lib/schemas.ts contracts.
 */

import { TOPIC_SLUGS } from './constants';

export function buildOpenApiSpec(baseUrl: string): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: 'NEWSLEE 2.0 Public API',
      version: '2.0.0',
      description:
        'Real-time news aggregation facade with ephemeral 30-minute fresh / 30-minute stale-while-revalidate caching. Zero persistent news storage.',
    },
    servers: [{ url: baseUrl }],
    components: {
      securitySchemes: {
        bearerKey: {
          type: 'http',
          scheme: 'bearer',
          description: 'Scoped inter-app API key (nwl_...) with news:read, sources:read, or ai:recommend scope.',
        },
      },
      schemas: {
        Article: {
          type: 'object',
          required: ['id', 'sourceId', 'sourceName', 'title', 'canonicalUrl', 'publishedAt', 'isStale'],
          properties: {
            id: { type: 'string', description: 'Deterministic SHA-256 of canonicalUrl + "|" + sourceId' },
            sourceId: { type: 'string' },
            sourceName: { type: 'string' },
            sourceTier: { type: 'string', enum: ['tier1', 'tier2', 'tier3'] },
            title: { type: 'string' },
            summary: { type: 'string' },
            contentHtml: { type: 'string' },
            canonicalUrl: { type: 'string', format: 'uri' },
            category: { type: 'string', enum: TOPIC_SLUGS },
            language: { type: 'string' },
            country: { type: 'string', description: 'ISO 3166-1 alpha-2 lowercase code or global' },
            publishedAt: { type: 'string', format: 'date-time' },
            fetchedAt: { type: 'string', format: 'date-time' },
            isStale: { type: 'boolean' },
          },
        },
        ErrorEnvelope: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message', 'correlationId'],
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                correlationId: { type: 'string', format: 'uuid' },
              },
            },
          },
        },
      },
    },
    paths: {
      '/api/v1/health': {
        get: { summary: 'Liveness and cache window status', responses: { '200': { description: 'Healthy' } } },
      },
      '/api/v1/news': {
        get: {
          summary: 'List breaking and cached articles with cursor pagination',
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'source', in: 'query', schema: { type: 'string' } },
            { name: 'category', in: 'query', schema: { type: 'string', enum: TOPIC_SLUGS } },
            { name: 'tier', in: 'query', schema: { type: 'string', enum: ['tier1', 'tier2', 'tier3'] } },
            { name: 'language', in: 'query', schema: { type: 'string' } },
            { name: 'country', in: 'query', schema: { type: 'string' } },
            { name: 'breaking', in: 'query', schema: { type: 'string', enum: ['1', '0', 'true', 'false'] } },
            { name: 'sort', in: 'query', schema: { type: 'string', enum: ['latest', 'breaking'] } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', maximum: 50, default: 20 } },
          ],
          responses: { '200': { description: 'Paginated breaking news page' }, '429': { description: 'Rate limited' } },
        },
      },
      '/api/v1/news/sync': {
        post: {
          summary: 'Trigger coalesced real-time feed sync across enabled sources (30s cooldown)',
          responses: { '200': { description: 'Sync summary' }, '429': { description: 'Rate limited' } },
        },
      },
      '/api/v1/news/{id}': {
        get: {
          summary: 'Get a single cached article by deterministic SHA-256 ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Article detail' }, '404': { description: 'Expired or not found' } },
        },
      },
      '/api/v1/news/stream': {
        get: {
          summary: 'Server-Sent Events stream emitting news.batch events with Last-Event-ID replay',
          responses: { '200': { description: 'text/event-stream' } },
        },
      },
      '/api/v1/countries': {
        get: {
          summary: 'List ISO countries enriched with live active source and cached article counts',
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'activeOnly', in: 'query', schema: { type: 'string', enum: ['0', '1', 'true', 'false'] } },
            { name: 'refresh', in: 'query', schema: { type: 'string', enum: ['0', '1', 'true', 'false'] } },
          ],
          responses: { '200': { description: 'Country directory and live counts' } },
        },
      },
      '/api/v1/sources': {
        get: { summary: 'Public source registry fields', responses: { '200': { description: 'Source list' } } },
      },
      '/api/v1/topics': {
        get: { summary: 'Canonical topic taxonomy', responses: { '200': { description: 'Topics' } } },
      },
      '/api/v1/recommendations': {
        post: {
          summary: 'Rank and explain supplied articleIds with deterministic fallback',
          responses: { '200': { description: 'Ranked recommendations' } },
        },
      },
    },
  };
}
