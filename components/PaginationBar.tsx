/**
 * Accessible editorial pagination bar backed by cursor-based API pages.
 * Renders matching stone/ink controls without hiding page range or total count.
 */

'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationBarProps {
  pageNumber: number;
  pageSize: number;
  itemCount: number;
  totalItems: number;
  hasPrevious: boolean;
  hasNext: boolean;
  loading?: boolean;
  itemLabel?: string;
  onPrevious: () => void;
  onNext: () => void;
}

export function PaginationBar({
  pageNumber,
  pageSize,
  itemCount,
  totalItems,
  hasPrevious,
  hasNext,
  loading = false,
  itemLabel = 'bulletins',
  onPrevious,
  onNext,
}: PaginationBarProps) {
  if (totalItems === 0 && itemCount === 0) {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  const start = itemCount === 0 ? 0 : (pageNumber - 1) * pageSize + 1;
  const end = itemCount === 0 ? 0 : start + itemCount - 1;

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-col gap-3 border-t border-[#e4dfd6] pt-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="font-mono text-xs tabular-nums text-[#57534e]">
        Showing {start}–{end} of {totalItems} {itemLabel}
      </p>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onPrevious}
          disabled={!hasPrevious || loading}
          aria-label="Previous page"
          className="inline-flex items-center gap-1 border border-[#d6cebe] bg-white px-3.5 py-2 text-xs font-medium text-[#1c1917] transition-colors hover:border-[#1c1917] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Previous
        </button>

        <span className="px-2.5 font-mono text-xs tabular-nums text-[#1c1917] whitespace-nowrap">
          Page {pageNumber} of {totalPages}
        </span>

        <button
          type="button"
          onClick={onNext}
          disabled={!hasNext || loading}
          aria-label="Next page"
          className="inline-flex items-center gap-1 border border-[#d6cebe] bg-white px-3.5 py-2 text-xs font-medium text-[#1c1917] transition-colors hover:border-[#1c1917] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </nav>
  );
}
