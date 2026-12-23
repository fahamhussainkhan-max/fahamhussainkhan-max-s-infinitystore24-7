import React from 'react';
import { Clock, AlertTriangle, PauseCircle } from 'lucide-react';

const TICKER_ITEMS = [
  'TEMPORARILY CLOSED',
  'InfinityStore is temporarily closed right now',
  'Orders are currently paused — we will be back soon',
  'Thank you for your patience & support',
];

/**
 * Sticky scrolling marquee banner designed to sit pinned in the top bar
 * so the "Temporarily Closed" notice stays visible as visitors scroll down.
 */
export const TemporaryCloseTicker: React.FC = () => {
  const track = [...TICKER_ITEMS, ...TICKER_ITEMS];

  return (
    <div
      id="store-closed-top-banner"
      role="status"
      aria-live="polite"
      className="marquee-wrapper w-full bg-gradient-to-r from-[#991B1B] via-[#B91C1C] to-[#991B1B] text-white h-9 sm:h-9.5 border-b border-red-950/60 overflow-hidden flex items-center relative select-none"
    >
      {/* Left pinned status label for instant readability */}
      <div className="shrink-0 z-10 h-full px-2.5 sm:px-3.5 bg-[#7F1D1D] border-r border-red-400/25 flex items-center gap-1.5 shadow-[6px_0_16px_rgba(0,0,0,0.28)]">
        <span className="w-2 h-2 rounded-full bg-[#FFD60A] animate-pulse shrink-0" />
        <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-[0.12em] text-[#FFD60A] whitespace-nowrap">
          Closed
        </span>
      </div>

      {/* Continuous horizontal scrolling announcement track */}
      <div className="flex-1 overflow-hidden relative h-full flex items-center">
        <div className="animate-marquee-scroll items-center">
          {track.map((text, idx) => (
            <div
              key={`${text}-${idx}`}
              className="flex items-center gap-3 sm:gap-4 pr-6 sm:pr-8 whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-[#FFD60A] shrink-0" />
              <span className="text-[11px] sm:text-xs font-extrabold tracking-wide text-white">
                {text}
              </span>
              <span className="w-1 h-1 rounded-full bg-white/50 shrink-0" aria-hidden="true" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/**
 * Editorial "Temporarily Closed" poster card that sits inside the page flow
 * and scrolls naturally with the website content.
 */
export const TemporaryClosePoster: React.FC = () => {
  return (
    <section
      id="temporary-close-poster"
      aria-label="Temporary Store Closure Notice"
      className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-3 sm:pt-4 pb-1 select-none"
    >
      <div className="relative overflow-hidden rounded-2xl sm:rounded-3xl bg-[#111111] border border-white/10 shadow-[0_14px_40px_-14px_rgba(17,17,17,0.45)]">
        {/* Crisp top hazard/notice accent bar */}
        <div
          className="h-1.5 w-full bg-[repeating-linear-gradient(135deg,#FFD60A_0px,#FFD60A_16px,#111111_16px,#111111_28px)]"
          aria-hidden="true"
        />

        {/* Subtle warm ambient glows */}
        <div
          className="pointer-events-none absolute -top-20 -right-20 w-56 h-56 rounded-full bg-[#FF3B30]/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-16 w-56 h-56 rounded-full bg-[#FFD60A]/15 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10 px-4 py-4 sm:px-7 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-[#FF3B30] to-[#B91C1C] border border-white/15 flex items-center justify-center shrink-0 shadow-lg shadow-red-900/40">
              <PauseCircle className="w-6 h-6 sm:w-7 sm:h-7 text-white stroke-[2.2]" />
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#FFD60A] text-[#111111] text-[10px] font-black uppercase tracking-[0.12em]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#B91C1C] animate-pulse" />
                  Store Notice
                </span>
                <span className="text-[11px] font-semibold text-neutral-400">
                  InfinityStore • Campus Dispatch
                </span>
              </div>

              <h2 className="font-display text-lg sm:text-2xl font-black text-white tracking-tight leading-tight">
                Website is Temporarily Closed
              </h2>

              <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed max-w-2xl">
                We are taking a short break right now and have temporarily paused operations. You
                are welcome to browse our catalog — we will reopen soon. Thank you for your
                patience!
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:flex-col sm:items-end shrink-0 border-t border-white/10 pt-3 sm:border-t-0 sm:pt-0">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/8 border border-white/12 text-white text-xs font-bold whitespace-nowrap">
              <Clock className="w-3.5 h-3.5 text-[#FFD60A]" />
              <span>Reopening Soon</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
