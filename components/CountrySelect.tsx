/**
 * Accessible grouped country selector showing live-coverage countries first
 * followed by all ISO 3166-1 alpha-2 countries alphabetically, with an optional
 * quick filter input so browsing ~250 countries stays effortless.
 */

'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe2, Search, X } from 'lucide-react';
import type { CountrySummary } from '@/lib/schemas';

interface CountrySelectProps {
  id: string;
  label?: string;
  hideLabel?: boolean;
  value: string;
  onChange: (code: string) => void;
  countries: CountrySummary[];
  className?: string;
}

export function CountrySelect({
  id,
  label = 'Country',
  hideLabel = false,
  value,
  onChange,
  countries,
  className = '',
}: CountrySelectProps) {
  const [open, setOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const { liveCountries, otherCountries } = useMemo(() => {
    const live: CountrySummary[] = [];
    const rest: CountrySummary[] = [];
    for (const c of countries) {
      if (c.articleCount > 0 || c.sourceCount > 0) {
        live.push(c);
      } else {
        rest.push(c);
      }
    }
    rest.sort((a, b) => a.name.localeCompare(b.name));
    return { liveCountries: live, otherCountries: rest };
  }, [countries]);

  const query = filterText.trim().toLowerCase();

  const filteredLive = useMemo(() => {
    if (!query) return liveCountries;
    return liveCountries.filter(
      (c) =>
        c.name.toLowerCase().includes(query) ||
        c.code.toLowerCase().includes(query) ||
        c.region.toLowerCase().includes(query)
    );
  }, [liveCountries, query]);

  const filteredOther = useMemo(() => {
    if (!query) return otherCountries;
    return otherCountries.filter(
      (c) =>
        c.name.toLowerCase().includes(query) ||
        c.code.toLowerCase().includes(query) ||
        c.region.toLowerCase().includes(query)
    );
  }, [otherCountries, query]);

  const flatOptions = useMemo(() => {
    const items: Array<{ code: string; label: string; group: 'all' | 'live' | 'other' }> = [];
    if (!query) {
      items.push({ code: '', label: `All countries (${countries.length})`, group: 'all' });
    }
    for (const c of filteredLive) {
      items.push({ code: c.code, label: c.name, group: 'live' });
    }
    for (const c of filteredOther) {
      items.push({ code: c.code, label: c.name, group: 'other' });
    }
    return items;
  }, [countries.length, filteredLive, filteredOther, query]);

  const selectedCountry = useMemo(
    () => countries.find((c) => c.code === value),
    [countries, value]
  );

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setFilterText('');
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        setFilterText('');
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const selectOption = (code: string) => {
    onChange(code);
    setOpen(false);
    setFilterText('');
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex((prev) => Math.min(flatOptions.length - 1, prev + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex((prev) => Math.max(0, prev - 1));
    } else if (event.key === 'Enter' && flatOptions[highlightedIndex]) {
      event.preventDefault();
      selectOption(flatOptions[highlightedIndex].code);
    }
  };

  return (
    <div ref={containerRef} className={`relative text-xs text-[#57534e] ${className}`}>
      <label
        htmlFor={id}
        className={
          hideLabel
            ? 'sr-only'
            : 'mb-1 flex items-center justify-between font-medium text-[#1c1917]'
        }
      >
        <span>{label}</span>
        <span className="font-mono text-[11px] font-normal tabular-nums text-[#78716c]">
          {countries.length} total
        </span>
      </label>

      <div className="flex items-center">
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={listId}
          onClick={() => {
            setOpen((prev) => {
              const next = !prev;
              if (next) setHighlightedIndex(0);
              else setFilterText('');
              return next;
            });
          }}
          className="flex w-full items-center justify-between gap-2 border border-[#d6cebe] bg-white px-3 py-2 text-left text-xs text-[#1c1917] transition-colors hover:border-[#1c1917] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e3a8a]"
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Globe2 className="h-3.5 w-3.5 shrink-0 text-[#1e3a8a]" aria-hidden="true" />
            {selectedCountry ? (
              <span className="truncate">
                <span className="font-medium text-[#1c1917]">{selectedCountry.name}</span>
                <span className="ml-1 font-mono text-[11px] uppercase text-[#78716c]">
                  ({selectedCountry.code})
                </span>
                {selectedCountry.articleCount > 0 && (
                  <span className="ml-1 font-mono text-[11px] tabular-nums text-[#57534e]">
                    · {selectedCountry.articleCount}
                  </span>
                )}
              </span>
            ) : (
              <span className="truncate text-[#1c1917]">
                All countries ({countries.length})
              </span>
            )}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-[#78716c] transition-transform ${
              open ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1 border border-[#1c1917]/25 bg-[#fbf9f5] shadow-lg sm:min-w-[260px]">
          <div className="flex items-center gap-2 border-b border-[#e4dfd6] bg-white px-2.5 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-[#78716c]" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              value={filterText}
              onChange={(e) => {
                setFilterText(e.target.value);
                setHighlightedIndex(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Search country, code, or region..."
              aria-label="Search countries"
              className="w-full bg-transparent text-xs text-[#1c1917] placeholder:text-[#a8a29e] focus:outline-none"
            />
            {filterText && (
              <button
                type="button"
                onClick={() => {
                  setFilterText('');
                  setHighlightedIndex(0);
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear country search"
                className="text-[#78716c] hover:text-[#1c1917]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <ul
            id={listId}
            role="listbox"
            aria-label="Countries"
            className="max-h-72 overflow-y-auto py-1 text-xs"
          >
            {!query && (
              <li>
                <button
                  type="button"
                  role="option"
                  aria-selected={value === ''}
                  onClick={() => selectOption('')}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-left transition-colors ${
                    value === ''
                      ? 'bg-[#1c1917] font-medium text-[#fbf9f5]'
                      : highlightedIndex === 0
                        ? 'bg-[#efeae0] text-[#1c1917]'
                        : 'text-[#1c1917] hover:bg-[#efeae0]'
                  }`}
                >
                  <span>All countries ({countries.length})</span>
                  {value === '' && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                </button>
              </li>
            )}

            {filteredLive.length > 0 && (
              <>
                <li
                  role="presentation"
                  className="mt-1 border-t border-[#e4dfd6] px-3 pb-1 pt-2 font-mono text-[10px] font-semibold uppercase tracking-wide text-[#1e3a8a]"
                >
                  Live coverage ({filteredLive.length})
                </li>
                {filteredLive.map((c, idx) => {
                  const optIdx = (query ? 0 : 1) + idx;
                  const isSelected = value === c.code;
                  return (
                    <li key={c.code}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => selectOption(c.code)}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors ${
                          isSelected
                            ? 'bg-[#1e3a8a] font-medium text-[#fbf9f5]'
                            : highlightedIndex === optIdx
                              ? 'bg-[#efeae0] text-[#1c1917]'
                              : 'text-[#1c1917] hover:bg-[#efeae0]'
                        }`}
                      >
                        <span className="truncate">
                          {c.name}{' '}
                          <span
                            className={`font-mono text-[10px] uppercase ${
                              isSelected ? 'text-[#fbf9f5]/80' : 'text-[#78716c]'
                            }`}
                          >
                            ({c.code})
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1.5">
                          <span
                            className={`font-mono text-[10px] tabular-nums ${
                              isSelected ? 'text-[#fbf9f5]/90' : 'text-[#57534e]'
                            }`}
                          >
                            {c.articleCount}
                          </span>
                          {isSelected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </>
            )}

            {filteredOther.length > 0 && (
              <>
                <li
                  role="presentation"
                  className="mt-1 border-t border-[#e4dfd6] px-3 pb-1 pt-2 font-mono text-[10px] font-semibold uppercase tracking-wide text-[#78716c]"
                >
                  All countries ({filteredOther.length})
                </li>
                {filteredOther.map((c, idx) => {
                  const optIdx = (query ? 0 : 1) + filteredLive.length + idx;
                  const isSelected = value === c.code;
                  return (
                    <li key={c.code}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => selectOption(c.code)}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors ${
                          isSelected
                            ? 'bg-[#1e3a8a] font-medium text-[#fbf9f5]'
                            : highlightedIndex === optIdx
                              ? 'bg-[#efeae0] text-[#1c1917]'
                              : 'text-[#44403c] hover:bg-[#efeae0]'
                        }`}
                      >
                        <span className="truncate">
                          {c.name}{' '}
                          <span
                            className={`font-mono text-[10px] uppercase ${
                              isSelected ? 'text-[#fbf9f5]/80' : 'text-[#78716c]'
                            }`}
                          >
                            ({c.code})
                          </span>
                        </span>
                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      </button>
                    </li>
                  );
                })}
              </>
            )}

            {filteredLive.length === 0 && filteredOther.length === 0 && (
              <li className="px-3 py-4 text-center text-xs text-[#78716c]">
                No countries match &ldquo;{filterText.trim()}&rdquo;
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
