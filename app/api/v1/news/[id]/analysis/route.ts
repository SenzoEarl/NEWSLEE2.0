/**
 * GET /api/v1/news/:id/analysis — Dynamic full-article extraction (SafeFetcher)
 * plus grounded sentiment analysis and affected-groups briefing.
 * Security: rate-limited per caller, validates 64-hex article ID, sanitizes HTML,
 * and caches strictly inside the ephemeral 60-minute TTL window.
 */

import { analyzeArticle } from '@/lib/analysis';
import { enrichArticleFromPublisher } from '@/lib/article-enricher';
import { authorizePublicRequest } from '@/lib/auth';
import { NotFoundError, okResponse, toApiResponse } from '@/lib/errors';
import { resolveArticleWithSync } from '@/lib/ingestion';
import { getCorrelationId } from '@/lib/logger';
import { ArticleEnrichmentPayloadSchema } from '@/lib/schemas';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const rateHeaders = authorizePublicRequest(request, 'news:read');
    const { id } = await context.params;
    const article = await resolveArticleWithSync(id, correlationId);
    if (!article) {
      throw new NotFoundError('Article has expired from the 60-minute cache window or was not found.');
    }

    const { enrichment, cached: enrichCached } = await enrichArticleFromPublisher(
      article,
      correlationId
    );
    const { analysis, cached: analysisCached } = await analyzeArticle(
      article,
      enrichment.plainText,
      correlationId
    );

    const payload = ArticleEnrichmentPayloadSchema.parse({
      articleId: article.id,
      contentHtml: enrichment.contentHtml,
      contentSource: enrichment.contentSource,
      fullTextAvailable: enrichment.fullTextAvailable,
      readingTimeMinutes: enrichment.readingTimeMinutes,
      wordCount: enrichment.wordCount,
      excerptReason: enrichment.excerptReason,
      analysis,
      cached: enrichCached && analysisCached,
    });

    return okResponse(payload, correlationId, {
      headers: {
        ...rateHeaders,
        'Cache-Control': 'private, max-age=180, stale-while-revalidate=600',
      },
    });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}
