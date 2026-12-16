import {
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  Orbit,
  Pause,
  Play,
  Rewind,
  Tag,
} from 'lucide-react';
import { formatSimulationEpoch } from '../astronomy/kepler';
import type { StarSystemData } from '../astronomy/types';
import type { OrreryLayers } from './OrreryViewport';

interface ControlDockProps {
  system: StarSystemData;
  focusedBodyId: string | null;
  isPlaying: boolean;
  speedMagnitude: number;
  direction: 1 | -1;
  elapsedDays: number;
  layers: OrreryLayers;
  zenMode: boolean;
  onTogglePlay: () => void;
  onToggleDirection: () => void;
  onChangeSpeed: (daysPerSec: number) => void;
  onSelectBody: (bodyId: string | null) => void;
  onToggleLayer: (key: keyof OrreryLayers) => void;
  onToggleZenMode: () => void;
}

const SPEED_PRESETS = [
  { label: '1 hr/s', value: 1 / 24 },
  { label: '1 d/s', value: 1 },
  { label: '15 d/s', value: 15 },
  { label: '3 mo/s', value: 90 },
  { label: '1 yr/s', value: 365.25 },
];

// Logarithmic slider mapping [0, 100] <-> [0.0416, 365.25] days/sec
const MIN_LOG = Math.log(1 / 24);
const MAX_LOG = Math.log(365.25);

function speedToSlider(speed: number): number {
  const clamped = Math.max(1 / 24, Math.min(365.25, speed));
  return ((Math.log(clamped) - MIN_LOG) / (MAX_LOG - MIN_LOG)) * 100;
}

function sliderToSpeed(sliderVal: number): number {
  const t = Math.max(0, Math.min(100, sliderVal)) / 100;
  return Math.exp(MIN_LOG + t * (MAX_LOG - MIN_LOG));
}

function formatRateLabel(daysPerSec: number, direction: 1 | -1): string {
  const prefix = direction < 0 ? '-' : '';
  if (daysPerSec < 0.5) {
    return `${prefix}${(daysPerSec * 24).toFixed(1)} hr/s`;
  }
  if (daysPerSec < 60) {
    return `${prefix}${daysPerSec.toFixed(daysPerSec < 5 ? 1 : 0)} d/s`;
  }
  return `${prefix}${(daysPerSec / 30.4375).toFixed(1)} mo/s`;
}

export function ControlDock({
  system,
  focusedBodyId,
  isPlaying,
  speedMagnitude,
  direction,
  elapsedDays,
  layers,
  zenMode,
  onTogglePlay,
  onToggleDirection,
  onChangeSpeed,
  onSelectBody,
  onToggleLayer,
  onToggleZenMode,
}: ControlDockProps) {
  const epoch = formatSimulationEpoch(elapsedDays);
  const sliderVal = speedToSlider(speedMagnitude);

  return (
    <div
      className="fixed bottom-4 left-1/2 z-20 w-[min(920px,95vw)] flex flex-col items-center pointer-events-none transition-transform duration-300 ease-out"
      style={{
        transform: zenMode
          ? 'translate(-50%, calc(100% - 26px))'
          : 'translate(-50%, 0)',
      }}
    >
      {/* Collapse / Expand Zen Mode Tab */}
      <button
        type="button"
        onClick={onToggleZenMode}
        aria-expanded={!zenMode}
        aria-label={zenMode ? 'Show controls (H)' : 'Hide controls (H)'}
        className="pointer-events-auto flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium text-slate-300 hover:text-white bg-[#090d16]/95 border border-b-0 border-slate-700/70 rounded-t-lg transition-colors cursor-pointer"
      >
        {zenMode ? (
          <>
            <ChevronUp className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span>Show Controls</span>
          </>
        ) : (
          <>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>Hide Controls</span>
          </>
        )}
      </button>

      {/* Main Unified Dock */}
      <section
        aria-label="Orrery playback and navigation controls"
        className="pointer-events-auto w-full bg-[#090d16]/95 border border-slate-700/75 rounded-xl px-3.5 py-2.5 shadow-2xl space-y-2"
      >
        {/* Row 1: Playback, Time-Scale Scrubber & Layer Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Play / Reverse / Epoch */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
              className="flex items-center justify-center w-8 h-8 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleDirection}
              aria-pressed={direction < 0}
              aria-label={direction < 0 ? 'Reverse time active, switch to forward' : 'Reverse orbital playback'}
              className={`flex items-center justify-center w-8 h-8 rounded-lg border transition-colors cursor-pointer ${
                direction < 0
                  ? 'bg-amber-400/20 text-amber-300 border-amber-400/50'
                  : 'bg-slate-800/80 text-slate-300 border-slate-700/70 hover:text-white'
              }`}
            >
              <Rewind className="w-3.5 h-3.5" />
            </button>

            <div className="pl-1.5 border-l border-slate-800">
              <div className="font-mono-tabular text-xs font-semibold text-slate-100 leading-tight">
                {epoch.dateLabel}
              </div>
              <div className="font-mono-tabular text-[10px] text-slate-400 leading-tight">
                {epoch.elapsedYears} · {formatRateLabel(speedMagnitude, direction)}
              </div>
            </div>
          </div>

          {/* Time-Scale Presets & Continuous Logarithmic Slider */}
          <div className="flex items-center gap-2 flex-1 min-w-[230px] max-w-[380px]">
            <div className="hidden sm:flex items-center gap-0.5 bg-slate-900/90 p-0.5 rounded-md border border-slate-800">
              {SPEED_PRESETS.map((preset) => {
                const isClose =
                  Math.abs(Math.log(speedMagnitude) - Math.log(preset.value)) < 0.25;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onChangeSpeed(preset.value)}
                    className={`px-2 py-1 text-[11px] font-mono-tabular rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isClose
                        ? 'bg-cyan-400/20 text-cyan-300 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <label className="sr-only" htmlFor="time-scale-slider">
              Simulation time scale
            </label>
            <input
              id="time-scale-slider"
              type="range"
              min={0}
              max={100}
              step={0.5}
              value={sliderVal}
              onChange={(e) => onChangeSpeed(sliderToSpeed(Number(e.target.value)))}
              className="orrery-slider flex-1 min-w-[80px]"
            />
          </div>

          {/* Layer Visibility Toggles */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onToggleLayer('orbits')}
              aria-pressed={layers.orbits}
              className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layers.orbits
                  ? 'bg-slate-800 text-slate-100 border-slate-600/80'
                  : 'bg-transparent text-slate-500 border-slate-800/80 hover:text-slate-300'
              }`}
            >
              <Orbit className="w-3 h-3 text-cyan-400" aria-hidden="true" />
              <span>Orbits</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleLayer('habitableZone')}
              aria-pressed={layers.habitableZone}
              className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layers.habitableZone
                  ? 'bg-slate-800 text-slate-100 border-slate-600/80'
                  : 'bg-transparent text-slate-500 border-slate-800/80 hover:text-slate-300'
              }`}
            >
              <Eye className="w-3 h-3 text-emerald-400" aria-hidden="true" />
              <span>HZ</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleLayer('astrometricGrid')}
              aria-pressed={layers.astrometricGrid}
              className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layers.astrometricGrid
                  ? 'bg-slate-800 text-slate-100 border-slate-600/80'
                  : 'bg-transparent text-slate-500 border-slate-800/80 hover:text-slate-300'
              }`}
            >
              <Compass className="w-3 h-3 text-amber-400" aria-hidden="true" />
              <span>Dial</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleLayer('labels')}
              aria-pressed={layers.labels}
              className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layers.labels
                  ? 'bg-slate-800 text-slate-100 border-slate-600/80'
                  : 'bg-transparent text-slate-500 border-slate-800/80 hover:text-slate-300'
              }`}
            >
              <Tag className="w-3 h-3 text-sky-400" aria-hidden="true" />
              <span>Labels</span>
            </button>
          </div>
        </div>

        {/* Row 2: Quick Planet Focus Selector Strip */}
        <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-800/80 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => onSelectBody(null)}
            className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              focusedBodyId === null
                ? 'bg-cyan-400 text-slate-950 font-semibold'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            Overview
          </button>

          <button
            type="button"
            onClick={() => onSelectBody(system.star.id)}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              focusedBodyId === system.star.id
                ? 'bg-amber-400 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            }`}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: system.star.colorHex }}
              aria-hidden="true"
            />
            <span>{system.star.shortName}</span>
          </button>

          {system.bodies.map((body) => {
            const active = focusedBodyId === body.id;
            return (
              <button
                key={body.id}
                type="button"
                onClick={() => onSelectBody(body.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-cyan-400 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: body.primaryColor }}
                  aria-hidden="true"
                />
                <span>{body.name}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
