import { RotateCcw } from 'lucide-react';
import { SYSTEM_LIST } from '../astronomy/systems';
import type { StarSystemId } from '../astronomy/types';

interface TopBarProps {
  systemId: StarSystemId;
  onSelectSystem: (id: StarSystemId) => void;
  onResetView: () => void;
}

export function TopBar({ systemId, onSelectSystem, onResetView }: TopBarProps) {
  return (
    <header className="fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-4 md:gap-8 px-4 md:px-6 h-13 bg-[#090d16]/95 border-b border-slate-800/80">
      {/* Zone 1: Single-element Brand Wordmark */}
      <span className="font-display text-sm sm:text-base md:text-lg font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
        Celestial Orrery
      </span>

      {/* Zone 2: Star System Navigation Tabs (compact on mobile, horizontal tabs on sm+) */}
      <div className="sm:hidden flex-1 min-w-0">
        <label htmlFor="mobile-system-select" className="sr-only">
          Select star system
        </label>
        <select
          id="mobile-system-select"
          value={systemId}
          onChange={(e) => onSelectSystem(e.target.value as StarSystemId)}
          className="w-full bg-slate-900 border border-slate-700 text-cyan-300 text-xs font-medium rounded-md px-2 py-1.5"
        >
          {SYSTEM_LIST.map((sys) => (
            <option key={sys.id} value={sys.id}>
              {sys.shortLabel}
            </option>
          ))}
        </select>
      </div>

      <nav
        aria-label="Star systems"
        className="hidden sm:flex items-center gap-1"
      >
        {SYSTEM_LIST.map((sys) => {
          const active = sys.id === systemId;
          return (
            <button
              key={sys.id}
              type="button"
              onClick={() => onSelectSystem(sys.id)}
              aria-current={active ? 'page' : undefined}
              className={`px-3 py-1.5 text-xs md:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                active
                  ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/35'
                  : 'text-slate-400 hover:text-slate-100 border border-transparent hover:bg-slate-800/60'
              }`}
            >
              {sys.shortLabel}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single Primary Action */}
      <button
        type="button"
        onClick={onResetView}
        className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700/80 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-cyan-400"
      >
        <RotateCcw className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
        <span className="hidden xs:inline sm:inline">Reset View</span>
      </button>
    </header>
  );
}
