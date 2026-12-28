import React, { useState, useEffect, useRef, useMemo } from 'react';
import Icon from './Icon';

/**
 * Dropdown filter dengan fitur ketik untuk pencarian (combobox) langsung di dalam box.
 */
export default function SearchableFilterDropdown({
  value,
  options = [],
  allLabel = 'Semua',
  searchPlaceholder = 'Ketik untuk mencari...',
  emptyMessage = 'Tidak ada data',
  isOpen,
  onOpen,
  onClose,
  onSelect,
  multiSelect = false,
  multiLabel = 'Terpilih',
  menuMaxHeightClass = 'max-h-64 sm:max-h-56'
}) {
  const selectedValues = multiSelect ? (Array.isArray(value) ? value : []) : [];
  const displayLabel = multiSelect
    ? (selectedValues.length === 0
        ? allLabel
        : selectedValues.length === 1
          ? selectedValues[0]
          : `${selectedValues.length} ${multiLabel}`)
    : (value || allLabel);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setHighlightedIndex(-1);
      // Fokuskan input agar pengguna bisa langsung mengetik saat dropdown dibuka
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [isOpen]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => String(opt).toLowerCase().includes(q));
  }, [options, query]);

  const handleSelectOption = (val) => {
    if (multiSelect) {
      if (val === '') {
        onSelect([]);
        setQuery('');
        onClose();
      } else {
        const next = selectedValues.includes(val)
          ? selectedValues.filter((item) => item !== val)
          : [...selectedValues, val];
        onSelect(next);
        setQuery('');
        requestAnimationFrame(() => inputRef.current?.focus());
      }
      return;
    }
    onSelect(val);
    setQuery('');
    onClose();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0 ? -1 : (prev + 1) % filteredOptions.length
      );
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0
          ? -1
          : prev <= 0
            ? filteredOptions.length - 1
            : prev - 1
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
        handleSelectOption(filteredOptions[highlightedIndex]);
      } else if (query.trim() !== '' && filteredOptions.length === 1) {
        handleSelectOption(filteredOptions[0]);
      }
    }
  };

  return (
    <div className="relative">
      {isOpen ? (
        <div
          onClick={(e) => {
            e.stopPropagation();
            inputRef.current?.focus();
          }}
          className="w-full p-2 sm:p-2.5 bg-white border border-blue-500 ring-2 ring-blue-500/20 rounded-lg sm:rounded-xl text-xs sm:text-sm font-medium text-slate-700 flex items-center gap-1.5 transition-all relative z-[56]"
        >
          <Icon name="search" size={13} className="text-blue-500 shrink-0 sm:w-3.5 sm:h-3.5" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlightedIndex(-1);
            }}
            onKeyDown={handleKeyDown}
            placeholder={multiSelect ? (selectedValues.length === 0 ? searchPlaceholder : displayLabel) : (value || searchPlaceholder)}
            className="w-full bg-transparent outline-none text-xs sm:text-sm font-medium text-slate-700 placeholder:text-slate-400 min-w-0"
          />
          {query && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setQuery('');
                setHighlightedIndex(-1);
                inputRef.current?.focus();
              }}
              className="text-slate-400 hover:text-slate-600 p-0.5 rounded shrink-0 cursor-pointer"
              title="Hapus pencarian"
            >
              <Icon name="x" size={13} className="sm:w-3.5 sm:h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="text-slate-400 hover:text-slate-600 shrink-0 cursor-pointer"
            title="Tutup"
          >
            <Icon name="chevron-up" size={14} className="sm:w-4 sm:h-4" />
          </button>
        </div>
      ) : (
        <div
          onClick={onOpen}
          title={displayLabel}
          className="w-full p-2 sm:p-2.5 bg-slate-50 border border-slate-200 rounded-lg sm:rounded-xl text-xs sm:text-sm font-medium text-slate-700 flex justify-between items-center cursor-pointer transition-all hover:bg-slate-100 relative z-[56] select-none"
        >
          <span className="truncate">{displayLabel}</span>
          <Icon name="chevron-down" size={14} className="text-slate-400 shrink-0 sm:w-4 sm:h-4" />
        </div>
      )}

      {isOpen && (
        <div className={`absolute top-full left-0 right-0 mt-2 bg-white border border-slate-100 shadow-xl rounded-lg sm:rounded-xl py-1 sm:py-1.5 z-[60] animate-dropdown ${menuMaxHeightClass} overflow-y-auto`}>
          {!query.trim() && (() => {
            const isAllSelected = multiSelect ? selectedValues.length === 0 : value === '';
            return (
              <div
                onClick={() => handleSelectOption('')}
                className={`px-3 sm:px-3.5 py-2 text-[11px] sm:text-xs cursor-pointer transition-colors flex items-center ${
                  isAllSelected ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {allLabel}
                {isAllSelected && <Icon name="check" size={12} className="ml-auto sm:w-3.5 sm:h-3.5 shrink-0" />}
              </div>
            );
          })()}

          {options.length === 0 ? (
            <div className="px-3 sm:px-4 py-2 text-xs text-slate-400 italic">
              {emptyMessage}
            </div>
          ) : filteredOptions.length === 0 ? (
            <div className="px-3 sm:px-4 py-2 text-xs text-slate-400 italic">
              Tidak ada hasil untuk &ldquo;{query.trim()}&rdquo;
            </div>
          ) : (
            filteredOptions.map((opt, idx) => {
              const isSelected = multiSelect ? selectedValues.includes(opt) : value === opt;
              const isHighlighted = idx === highlightedIndex;
              return (
                <div
                  key={opt}
                  title={opt}
                  onClick={() => handleSelectOption(opt)}
                  className={`px-3 sm:px-3.5 py-2 text-[11px] sm:text-xs cursor-pointer transition-colors flex items-center gap-2 ${
                    isSelected
                      ? 'bg-blue-50 text-blue-600 font-bold'
                      : isHighlighted
                        ? 'bg-slate-100 text-slate-800'
                        : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="whitespace-normal break-words leading-snug">{opt}</span>
                  {isSelected && <Icon name="check" size={12} className="ml-auto sm:w-3.5 sm:h-3.5 shrink-0" />}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

