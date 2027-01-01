/**
 * Resilient article image frame with clean typographic fallback on missing or failed images.
 */

'use client';

import { useState } from 'react';

interface ArticleImageProps {
  src: string | null;
  alt: string;
  aspectClass?: string;
  category?: string;
  className?: string;
  priority?: boolean;
}

export function ArticleImage({
  src,
  alt,
  aspectClass = 'aspect-[4/3]',
  category = 'Dispatch',
  className = '',
  priority = false,
}: ArticleImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`relative flex w-full items-center justify-center overflow-hidden border border-[#e4dfd6] bg-[#ede8de] ${aspectClass} ${className}`}
        role="img"
        aria-label={alt}
      >
        <div className="w-full min-w-0 px-3 text-center">
          <p className="truncate font-mono text-[10px] uppercase tracking-wider text-[#78716c]">
            {category}
          </p>
          <p className="mt-1 font-serif text-xs leading-snug text-[#44403c] line-clamp-2">
            {alt}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative w-full overflow-hidden bg-[#ede8de] ${aspectClass} ${className}`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : 'lazy'}
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.02]"
      />
    </div>
  );
}
