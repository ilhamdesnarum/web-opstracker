import React, { useState, useRef, useEffect } from 'react';
import ReactDOM from 'react-dom';

/**
 * Wrapper modal responsif:
 * - Mobile (< 640px): Bottom sheet dengan animasi slide-up saat buka, slide-down saat tutup
 *   (baik via tombol Tutup, tombol X, klik backdrop, maupun swipe ke bawah), serta drag naik-turun.
 * - Desktop (>= 640px): Modal centered standar.
 */
export default function MobileBottomSheet({
  isOpen,
  onClose,
  children,
  maxWidthClass = 'max-w-6xl xl:max-w-[85vw]',
  desktopMaxHeightClass = 'sm:max-h-[90vh]',
  borderClass = 'border-slate-100',
  zIndexClass = 'z-[9999]',
  mobileHeightClass = '',
}) {
  const [isMounted, setIsMounted] = useState(Boolean(isOpen));
  const [shouldAnimateEnter, setShouldAnimateEnter] = useState(Boolean(isOpen));
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const startYRef = useRef(0);
  const startTimeRef = useRef(0);
  const currentDragRef = useRef(0);
  const closeTimerRef = useRef(null);

  useEffect(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    if (isOpen) {
      setIsMounted(true);
      setShouldAnimateEnter(true);
      setDragY(0);
      setIsDragging(false);
      setIsExpanded(false);
      currentDragRef.current = 0;
    } else if (isMounted) {
      setShouldAnimateEnter(false);
      const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
      if (isMobile) {
        setIsDragging(false);
        setDragY(0);
        closeTimerRef.current = setTimeout(() => {
          setIsMounted(false);
        }, 420);
      } else {
        setIsMounted(false);
      }
    }

    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [isOpen]);

  if (!isMounted) return null;

  const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 640;
  const isClosing = !isOpen && isMounted && isMobileViewport;

  const handleDragStart = (clientY) => {
    if (!isMobileViewport || isClosing) return;
    setShouldAnimateEnter(false);
    startYRef.current = clientY;
    startTimeRef.current = Date.now();
    currentDragRef.current = 0;
    setIsDragging(true);
  };

  const handleDragMove = (clientY) => {
    if (!isDragging || !isMobileViewport) return;
    const delta = clientY - startYRef.current;
    const nextY = delta >= 0 ? delta : Math.max(-60, delta * 0.35);
    currentDragRef.current = nextY;
    setDragY(nextY);
  };

  const handleDragEnd = () => {
    if (!isDragging || !isMobileViewport) return;
    const delta = currentDragRef.current;
    const elapsed = Math.max(1, Date.now() - startTimeRef.current);
    const velocityDown = delta / elapsed;

    setIsDragging(false);

    if (delta > 110 || (delta > 40 && velocityDown > 0.45)) {
      onClose();
      return;
    }

    if (delta < -35) {
      setIsExpanded(true);
    } else if (delta > 35 && isExpanded) {
      setIsExpanded(false);
    }
    setDragY(0);
    currentDragRef.current = 0;
  };

  const backdropOpacity = isDragging
    ? Math.max(0.1, 1 - Math.max(0, dragY) / 420)
    : undefined;

  const hasExplicitDesktopHeight = /\bsm:h-/.test(desktopMaxHeightClass || '');

  return ReactDOM.createPortal(
    <div className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center p-0 sm:p-6 overflow-hidden`}>
      <div
        className={`absolute inset-0 bg-slate-950/70 ${isClosing ? 'animate-fade-out' : (!isDragging ? 'animate-fade' : '')}`}
        style={backdropOpacity !== undefined ? { opacity: backdropOpacity } : undefined}
        onClick={onClose}
      />

      <div
        className={`bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border ${borderClass} w-full ${maxWidthClass} relative z-10 flex flex-col ${mobileHeightClass || (isExpanded ? 'h-[94dvh]' : 'h-[82dvh]')} ${hasExplicitDesktopHeight ? '' : 'sm:h-auto'} ${desktopMaxHeightClass} overflow-hidden ${isClosing ? 'animate-sheet-down' : (shouldAnimateEnter ? 'animate-sheet-up' : '')}`}
        onAnimationEnd={(e) => {
          if (e.target !== e.currentTarget) return;
          if (shouldAnimateEnter) setShouldAnimateEnter(false);
          if (isClosing) {
            if (closeTimerRef.current) {
              clearTimeout(closeTimerRef.current);
              closeTimerRef.current = null;
            }
            setIsMounted(false);
          }
        }}
        style={{
          transform: !isClosing && dragY !== 0 ? `translateY(${dragY}px)` : undefined,
          transition: isDragging || isClosing
            ? 'none'
            : 'transform 0.25s cubic-bezier(0.32, 0.72, 0, 1), height 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Drag Handle Bar (tarik naik/turun atau tap untuk expand) */}
        <div
          className="sm:hidden w-full pt-2.5 pb-1.5 flex flex-col items-center justify-center bg-slate-50/80 cursor-grab active:cursor-grabbing touch-none select-none shrink-0"
          onTouchStart={(e) => handleDragStart(e.touches[0].clientY)}
          onTouchMove={(e) => handleDragMove(e.touches[0].clientY)}
          onTouchEnd={handleDragEnd}
          onMouseDown={(e) => {
            handleDragStart(e.clientY);
            const onMove = (ev) => handleDragMove(ev.clientY);
            const onUp = () => {
              handleDragEnd();
              window.removeEventListener('mousemove', onMove);
              window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
          }}
          onClick={() => {
            if (Math.abs(currentDragRef.current) < 5) {
              setIsExpanded(prev => !prev);
            }
          }}
          title="Tarik naik/turun atau ketuk untuk ubah ukuran"
        >
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        {children}
      </div>
    </div>,
    document.body
  );
}
