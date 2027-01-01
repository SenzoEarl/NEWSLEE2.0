'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  Landmark,
  Minus,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import type {
  AffectedGroup,
  ArticleAnalysis,
  ArticleEnrichmentPayload,
  EconomicAnalysis,
  EconomicOutlook,
  EconomicSeverity,
  ImpactSeverity,
  ImpactType,
  SentimentLabel,
} from '@/lib/schemas';

interface ArticleReaderSectionProps {
  articleId: string;
  initialContentHtml: string;
  initialReadingTimeMinutes: number;
  initialWordCount: number;
  canonicalUrl: string;
  sourceName: string;
  initialEnrichment: ArticleEnrichmentPayload | null;
}

function getSentimentStyle(label: SentimentLabel): {
  label: string;
  textClass: string;
  barClass: string;
  accentBorderClass: string;
} {
  switch (label) {
    case 'positive':
      return {
        label: 'Positive',
        textClass: 'text-[#14532d]',
        barClass: 'bg-[#166534]',
        accentBorderClass: 'border-[#166534]',
      };
    case 'negative':
      return {
        label: 'Negative',
        textClass: 'text-[#9a3412]',
        barClass: 'bg-[#9a3412]',
        accentBorderClass: 'border-[#9a3412]',
      };
    case 'mixed':
      return {
        label: 'Mixed',
        textClass: 'text-[#1e3a8a]',
        barClass: 'bg-[#1e3a8a]',
        accentBorderClass: 'border-[#1e3a8a]',
      };
    default:
      return {
        label: 'Neutral',
        textClass: 'text-[#44403c]',
        barClass: 'bg-[#57534e]',
        accentBorderClass: 'border-[#57534e]',
      };
  }
}

function getImpactMeta(type: ImpactType): {
  label: string;
  textClass: string;
  Icon: typeof TrendingDown;
} {
  switch (type) {
    case 'positive':
      return { label: 'Favourable', textClass: 'text-[#14532d]', Icon: TrendingUp };
    case 'negative':
      return { label: 'Adverse', textClass: 'text-[#9a3412]', Icon: TrendingDown };
    case 'mixed':
      return { label: 'Mixed', textClass: 'text-[#1e3a8a]', Icon: Minus };
    default:
      return { label: 'Uncertain', textClass: 'text-[#57534e]', Icon: AlertCircle };
  }
}

function formatSeverityLabel(severity: ImpactSeverity): string {
  switch (severity) {
    case 'high':
      return 'High impact';
    case 'medium':
      return 'Moderate';
    default:
      return 'Limited';
  }
}

function getEconomicOutlookMeta(outlook: EconomicOutlook): {
  label: string;
  textClass: string;
  Icon: typeof TrendingUp;
} {
  switch (outlook) {
    case 'positive':
      return { label: 'Expansionary / Positive', textClass: 'text-[#14532d]', Icon: TrendingUp };
    case 'negative':
      return { label: 'Pressure / Adverse', textClass: 'text-[#9a3412]', Icon: TrendingDown };
    case 'mixed':
      return { label: 'Mixed Signals', textClass: 'text-[#1e3a8a]', Icon: Minus };
    case 'minimal':
      return { label: 'Minimal Direct Impact', textClass: 'text-[#57534e]', Icon: Minus };
    default:
      return { label: 'Neutral / Indirect', textClass: 'text-[#44403c]', Icon: Minus };
  }
}

function formatEconomicSeverity(severity: EconomicSeverity): string {
  switch (severity) {
    case 'high':
      return 'High exposure';
    case 'medium':
      return 'Moderate exposure';
    case 'low':
      return 'Low exposure';
    default:
      return 'Negligible';
  }
}

function EconomicAnalysisBlock({ economic }: { economic: EconomicAnalysis }) {
  const { label, textClass, Icon } = getEconomicOutlookMeta(economic.outlook);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4dfd6] pb-2">
        <div className="flex items-center gap-2">
          <Landmark className="h-4 w-4 text-[#1e3a8a]" aria-hidden="true" />
          <h3 className="font-serif text-lg font-medium text-[#1c1917]">Economic Analysis</h3>
        </div>
        <span className={`inline-flex items-center gap-1 font-mono text-[11px] font-medium ${textClass}`}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {label}
          <span className="text-[#78716c]">· {formatEconomicSeverity(economic.severity)}</span>
        </span>
      </div>

      <div className="mt-4 space-y-4 border border-[#e4dfd6] bg-[#fdfbf8] p-4 sm:p-5">
        <p className="text-[15px] leading-relaxed text-[#292524]">{economic.summary}</p>

        <div className="grid grid-cols-1 gap-4 border-t border-[#efe9de] pt-4 sm:grid-cols-2">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#78716c]">
              Cost &amp; Price Pressure
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-[#44403c]">
              {economic.costAndPricePressure}
            </p>
          </div>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#78716c]">
              Business &amp; Market Signal
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-[#44403c]">
              {economic.marketSignal}
            </p>
          </div>
        </div>

        {(economic.affectedSectors.length > 0 || economic.drivers.length > 0) && (
          <div className="grid grid-cols-1 gap-3 border-t border-[#efe9de] pt-3.5 text-xs sm:grid-cols-2">
            {economic.affectedSectors.length > 0 && (
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#78716c]">
                  Affected Sectors
                </p>
                <p className="mt-1 font-medium text-[#1c1917]">
                  {economic.affectedSectors.map(formatLabelTitle).join(' · ')}
                </p>
              </div>
            )}
            {economic.drivers.length > 0 && (
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#78716c]">
                  Key Economic Drivers
                </p>
                <p className="mt-1 text-[#44403c]">
                  {economic.drivers.map(formatSentenceStart).join(' · ')}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function formatLabelTitle(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return trimmed;
  return trimmed.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function formatSentenceStart(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function formatUtcTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return iso;
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const min = String(d.getUTCMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
  } catch {
    return iso;
  }
}

function AnalysisSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading sentiment and impact analysis">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
        <div className="space-y-2 sm:col-span-5">
          <div className="h-3 w-24 bg-[#e4dfd6]" />
          <div className="h-7 w-40 bg-[#e4dfd6]" />
          <div className="h-2 w-full bg-[#e4dfd6]" />
        </div>
        <div className="space-y-2 sm:col-span-7">
          <div className="h-3 w-32 bg-[#e4dfd6]" />
          <div className="h-4 w-full bg-[#e4dfd6]" />
          <div className="h-4 w-5/6 bg-[#e4dfd6]" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="h-24 border border-[#e4dfd6] bg-[#f4efe6]/60" />
        <div className="h-24 border border-[#e4dfd6] bg-[#f4efe6]/60" />
      </div>
    </div>
  );
}

function AffectedGroupCard({
  item,
  fullWidth,
}: {
  item: AffectedGroup;
  fullWidth?: boolean;
}) {
  const { label, textClass, Icon } = getImpactMeta(item.impactType);
  return (
    <div
      className={`flex flex-col justify-between border border-[#e4dfd6] bg-[#fdfbf8] p-4 ${
        fullWidth ? 'sm:col-span-2' : ''
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <h4 className="font-serif text-[15px] font-medium leading-snug text-[#1c1917]">
            {formatLabelTitle(item.group)}
          </h4>
          <span
            className={`inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium ${textClass}`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#44403c]">{item.howAffected}</p>
      </div>
      <p className="mt-3 border-t border-[#efe9de] pt-2 font-mono text-[11px] uppercase tracking-wider text-[#78716c]">
        {formatSeverityLabel(item.severity)}
      </p>
    </div>
  );
}

function SentimentAndImpactPanel({
  analysis,
  contentSource,
  wordCount,
}: {
  analysis: ArticleAnalysis;
  contentSource: 'publisher' | 'feed_excerpt';
  wordCount: number;
}) {
  const style = getSentimentStyle(analysis.sentiment.label);
  const markerPercent = Math.max(2, Math.min(98, (analysis.sentiment.score + 100) / 2));
  const formattedScore =
    analysis.sentiment.score > 0
      ? `+${analysis.sentiment.score}`
      : String(analysis.sentiment.score);

  return (
    <div className="space-y-8">
      {/* Level 1: Essential — Sentiment Readout + Article Analysis */}
      <div className={`border-l-2 pl-4 sm:pl-5 ${style.accentBorderClass}`}>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
          <div className="md:col-span-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#78716c]">
              Sentiment Signal
            </p>
            <div className="mt-1.5 flex items-baseline gap-2.5">
              <span className={`font-serif text-2xl font-medium ${style.textClass}`}>
                {style.label}
              </span>
              <span className="font-mono text-sm tabular-nums text-[#1c1917]">
                {formattedScore} / 100
              </span>
            </div>
            <p className="mt-1 text-xs text-[#57534e]">
              {formatSentenceStart(analysis.sentiment.tone)} ·{' '}
              <span className="font-mono tabular-nums">{analysis.sentiment.confidence}%</span>{' '}
              confidence
            </p>

            {/* Bipolar sentiment meter */}
            <div className="mt-4" aria-label={`Sentiment score ${formattedScore} out of 100`}>
              <div className="relative h-2 w-full bg-[#e8e2d7]">
                <div
                  className="absolute inset-y-0 left-1/2 w-px bg-[#a8a29e]"
                  aria-hidden="true"
                />
                <div
                  className={`absolute top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 ${style.barClass}`}
                  style={{ left: `${markerPercent}%` }}
                  aria-hidden="true"
                />
              </div>
              <div className="mt-1.5 flex justify-between font-mono text-[10px] uppercase tracking-wider text-[#78716c]">
                <span>Negative</span>
                <span>Neutral</span>
                <span>Positive</span>
              </div>
            </div>
          </div>

          <div className="md:col-span-7">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#78716c]">
              Article Analysis
            </p>
            <p className="mt-1.5 text-[15px] leading-relaxed text-[#292524]">
              {analysis.summaryAnalysis}
            </p>
          </div>
        </div>
      </div>

      {/* Level 1: Economic Analysis */}
      <EconomicAnalysisBlock economic={analysis.economicAnalysis} />

      {/* Level 1: Biggest Affected Groups */}
      <div>
        <div className="flex items-center gap-2 border-b border-[#e4dfd6] pb-2">
          <Users className="h-4 w-4 text-[#1e3a8a]" aria-hidden="true" />
          <h3 className="font-serif text-lg font-medium text-[#1c1917]">
            Biggest Affected Groups
          </h3>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {analysis.affectedGroups.map((group, idx) => (
            <AffectedGroupCard
              key={group.group}
              item={group}
              fullWidth={
                analysis.affectedGroups.length >= 3 &&
                analysis.affectedGroups.length % 2 === 1 &&
                idx === analysis.affectedGroups.length - 1
              }
            />
          ))}
        </div>
      </div>

      {/* Level 2: Detail — Progressive disclosure for key takeaways & outlook */}
      <div className="divide-y divide-[#e4dfd6] border-t border-b border-[#e4dfd6]">
        <details className="group py-3.5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-[#1c1917] hover:text-[#1e3a8a]">
            <span>Key Takeaways, Sentiment Rationale &amp; Outlook</span>
            <ChevronDown
              className="h-4 w-4 shrink-0 text-[#78716c] transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="mt-4 space-y-4 pb-1 text-sm text-[#44403c]">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#78716c]">
                Key Takeaways
              </p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 leading-relaxed">
                {analysis.keyTakeaways.map((point, index) => (
                  <li key={`${index}-${point.slice(0, 16)}`}>{point}</li>
                ))}
              </ol>
            </div>
            <div className="grid grid-cols-1 gap-4 border-t border-[#efe9de] pt-3 sm:grid-cols-2">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#78716c]">
                  Why This Sentiment
                </p>
                <p className="mt-1 leading-relaxed">{analysis.sentiment.rationale}</p>
              </div>
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#78716c]">
                  What To Watch Next
                </p>
                <p className="mt-1 leading-relaxed">{analysis.outlook}</p>
              </div>
            </div>
          </div>
        </details>

        {/* Level 3: Full — Methodology & Ephemeral Retention Note */}
        <details className="group py-3.5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-xs font-medium text-[#57534e] hover:text-[#1c1917]">
            <span>Methodology, Source Basis &amp; Cache Retention</span>
            <ChevronDown
              className="h-4 w-4 shrink-0 text-[#78716c] transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <dl className="mt-3 grid grid-cols-1 gap-3 text-xs text-[#57534e] sm:grid-cols-2">
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-wider text-[#78716c]">
                Analysis Engine
              </dt>
              <dd className="mt-0.5 text-[#1c1917]">
                {analysis.mode === 'ai'
                  ? `AI-assisted structured briefing (${analysis.model ?? 'configured model'})`
                  : 'Automated lexicon & stakeholder text analysis'}
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-wider text-[#78716c]">
                Text Basis
              </dt>
              <dd className="mt-0.5 text-[#1c1917]">
                {contentSource === 'publisher' ? 'Full publisher article' : 'Syndicated feed excerpt'}{' '}
                ({wordCount} words)
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-wider text-[#78716c]">
                Generated
              </dt>
              <dd className="mt-0.5 font-mono tabular-nums text-[#1c1917]">
                {formatUtcTimestamp(analysis.analyzedAt)}
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-wider text-[#78716c]">
                Retention
              </dt>
              <dd className="mt-0.5 text-[#1c1917]">
                Ephemeral memory cache only (60m max; never stored in a database)
              </dd>
            </div>
          </dl>
        </details>
      </div>

      {analysis.notice && (
        <p className="text-xs text-[#78716c]">{analysis.notice}</p>
      )}
    </div>
  );
}

export function ArticleReaderSection({
  articleId,
  initialContentHtml,
  initialReadingTimeMinutes,
  initialWordCount,
  canonicalUrl,
  sourceName,
  initialEnrichment,
}: ArticleReaderSectionProps) {
  const [payload, setPayload] = useState<ArticleEnrichmentPayload | null>(initialEnrichment);
  const [isLoading, setIsLoading] = useState<boolean>(initialEnrichment === null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchAnalysis = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(`/api/v1/news/${articleId}/analysis`, {
      method: 'GET',
      signal,
      headers: { Accept: 'application/json' },
    });
    const json = (await response.json()) as {
      data?: ArticleEnrichmentPayload;
      error?: { message?: string };
    };
    if (!response.ok || !json.data) {
      throw new Error(json.error?.message || 'Could not load article analysis right now.');
    }
    return json.data;
  }, [articleId]);

  const handleRetry = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await fetchAnalysis();
      setPayload(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not load article analysis right now.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [fetchAnalysis]);

  useEffect(() => {
    if (initialEnrichment !== null) return;
    const controller = new AbortController();
    fetchAnalysis(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setPayload(data);
          setErrorMessage(null);
          setIsLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Could not load article analysis right now.'
        );
        setIsLoading(false);
      });
    return () => controller.abort();
  }, [initialEnrichment, fetchAnalysis]);

  const contentHtml = payload?.contentHtml || initialContentHtml;
  const readingTimeMinutes = payload?.readingTimeMinutes ?? initialReadingTimeMinutes;
  const wordCount = payload?.wordCount ?? initialWordCount;
  const contentSource = payload?.contentSource ?? 'feed_excerpt';

  return (
    <div>
      {/* Quiet article completeness & reading-time bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2 text-xs text-[#57534e]">
        <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
          <BookOpen className="h-3.5 w-3.5 text-[#1e3a8a]" aria-hidden="true" />
          <span className="font-medium text-[#1c1917]">
            {isLoading && !payload
              ? 'Loading full article text…'
              : contentSource === 'publisher'
                ? 'Full publisher text'
                : 'Syndicated feed excerpt'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{wordCount} words</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{readingTimeMinutes} min read</span>
        </div>
        {isLoading && (
          <span className="font-mono text-[11px] uppercase tracking-wider text-[#78716c]">
            Fetching details…
          </span>
        )}
      </div>

      {/* Article Prose (server-sanitized HTML via DOMPurify) */}
      <div
        className="article-prose max-w-[68ch] text-[16px] text-[#292524]"
        dangerouslySetInnerHTML={{ __html: contentHtml }}
      />

      {payload?.excerptReason && (
        <p className="mt-6 border-l-2 border-[#d6cfc2] pl-3 text-xs leading-relaxed text-[#57534e]">
          {payload.excerptReason}{' '}
          <a
            href={canonicalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[#1e3a8a] underline underline-offset-2 hover:text-[#1c1917]"
          >
            Read full report at {sourceName}
          </a>
          .
        </p>
      )}

      {/* Sentiment & Impact Analysis Panel directly under the article */}
      <section
        aria-labelledby="analysis-heading"
        className="mt-12 scroll-mt-24 border-t-2 border-[#1c1917] pt-7"
      >
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#78716c]">
              Dispatch Analysis
            </p>
            <h2
              id="analysis-heading"
              className="mt-1 scroll-mt-28 font-serif text-2xl font-medium tracking-tight text-[#1c1917]"
            >
              Sentiment &amp; Impact Briefing
            </h2>
          </div>
          {payload?.analysis && (
            <span className="font-mono text-[11px] uppercase tracking-wider text-[#57534e]">
              {payload.analysis.mode === 'ai' ? 'Live AI analysis' : 'Automated text analysis'}
            </span>
          )}
        </div>

        {isLoading && !payload && <AnalysisSkeleton />}

        {!isLoading && errorMessage && !payload && (
          <div className="border border-[#e4dfd6] bg-[#f4efe6]/70 p-4 text-sm text-[#44403c]">
            <p>{errorMessage}</p>
            <button
              type="button"
              onClick={() => void handleRetry()}
              className="mt-3 inline-flex items-center gap-1.5 border border-[#1c1917] px-3 py-1.5 text-xs font-medium text-[#1c1917] hover:bg-[#1c1917] hover:text-[#fbf9f5]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry analysis
            </button>
          </div>
        )}

        {payload?.analysis && (
          <SentimentAndImpactPanel
            analysis={payload.analysis}
            contentSource={payload.contentSource}
            wordCount={payload.wordCount}
          />
        )}
      </section>
    </div>
  );
}
