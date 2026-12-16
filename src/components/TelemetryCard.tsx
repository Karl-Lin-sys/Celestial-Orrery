import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, X } from 'lucide-react';
import { computeHabitableZoneAU } from '../astronomy/kepler';
import type {
  CelestialBodyData,
  OrbitalTelemetrySnapshot,
  StarSystemData,
} from '../astronomy/types';

interface TelemetryCardProps {
  system: StarSystemData;
  focusedBodyId: string | null;
  snapshot: OrbitalTelemetrySnapshot | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectBody: (bodyId: string | null) => void;
  onStepBody: (direction: -1 | 1) => void;
}

function formatHabitableStatus(status: CelestialBodyData['habitableZoneStatus']): {
  label: string;
  toneClass: string;
} {
  switch (status) {
    case 'inside':
      return { label: 'Habitable Zone', toneClass: 'text-emerald-400' };
    case 'inner-edge':
      return { label: 'Inner HZ Edge', toneClass: 'text-amber-300' };
    case 'outer-edge':
      return { label: 'Outer HZ Edge', toneClass: 'text-sky-300' };
    default:
      return { label: 'Outside HZ', toneClass: 'text-slate-400' };
  }
}

export function TelemetryCard({
  system,
  focusedBodyId,
  snapshot,
  collapsed,
  onToggleCollapse,
  onSelectBody,
  onStepBody,
}: TelemetryCardProps) {
  const isStar = focusedBodyId === system.star.id;
  const focusedBody = !isStar
    ? system.bodies.find((b) => b.id === focusedBodyId) ?? null
    : null;

  const hzBounds = computeHabitableZoneAU(system.star.luminositySolar);

  // Header title based on current selection
  const headerTitle = focusedBody
    ? focusedBody.name
    : isStar
      ? system.star.name
      : system.name;

  return (
    <aside
      aria-label="Orbital telemetry"
      data-testid="telemetry-card"
      className="fixed top-16 left-4 z-20 w-[min(316px,calc(100vw-2rem))] bg-[#090d16]/94 border border-slate-700/70 rounded-xl shadow-xl overflow-hidden"
    >
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-800/80">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-semibold text-slate-100 truncate">
            {headerTitle}
          </h2>
          <p className="text-[11px] text-slate-400 truncate">
            {focusedBody ? (
              <>
                <span>{focusedBody.designation}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className={formatHabitableStatus(focusedBody.habitableZoneStatus).toneClass}>
                  {formatHabitableStatus(focusedBody.habitableZoneStatus).label}
                </span>
              </>
            ) : isStar ? (
              <>
                <span>{system.star.spectralType}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>{system.star.tempK.toLocaleString()} K</span>
              </>
            ) : (
              <>
                <span>{system.constellation}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>
                  {system.distanceLightYears === 0
                    ? '0 ly'
                    : `${system.distanceLightYears.toFixed(1)} ly`}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onStepBody(-1)}
            aria-label="Previous celestial body"
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 rounded transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onStepBody(1)}
            aria-label="Next celestial body"
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 rounded transition-colors cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          {focusedBodyId && (
            <button
              type="button"
              onClick={() => onSelectBody(null)}
              aria-label="Return to system overview"
              className="p-1.5 text-slate-400 hover:text-cyan-300 hover:bg-slate-800/70 rounded transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand telemetry panel' : 'Collapse telemetry panel'}
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 rounded transition-colors cursor-pointer"
          >
            {collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Body */}
      {!collapsed && (
        <div className="px-3.5 py-3 space-y-3 max-h-[calc(100vh-14.5rem)] overflow-y-auto orrery-scroll">
          {focusedBody && snapshot ? (
            <>
              {/* Live Keplerian Readout Grid */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 pb-2.5 border-b border-slate-800/70">
                <div>
                  <div className="text-[11px] text-slate-400">Orbital Radius</div>
                  <div className="font-mono-tabular text-base font-semibold text-cyan-300">
                    {snapshot.distanceAU.toFixed(4)}
                    <span className="text-[11px] font-normal text-slate-400 ml-1">AU</span>
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Orbital Velocity</div>
                  <div className="font-mono-tabular text-base font-semibold text-slate-100">
                    {snapshot.velocityKmS.toFixed(2)}
                    <span className="text-[11px] font-normal text-slate-400 ml-1">km/s</span>
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">True Anomaly</div>
                  <div className="font-mono-tabular text-sm font-medium text-slate-200">
                    {snapshot.trueAnomalyDeg.toFixed(1)}°
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Stellar Flux</div>
                  <div className="font-mono-tabular text-sm font-medium text-amber-300">
                    {snapshot.insolationEarth >= 10
                      ? snapshot.insolationEarth.toFixed(1)
                      : snapshot.insolationEarth.toFixed(2)}
                    <span className="text-[11px] font-normal text-slate-400 ml-1">S⊕</span>
                  </div>
                </div>
              </div>

              {/* Orbital Phase Progress */}
              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                  <span>Orbital Phase</span>
                  <span className="font-mono-tabular text-slate-200">
                    {(snapshot.orbitalPhase * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-cyan-400 rounded-full"
                    style={{ width: `${(snapshot.orbitalPhase * 100).toFixed(1)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-500 mt-1">
                  <span>Peri {snapshot.perihelionAU.toFixed(3)} AU</span>
                  <span>Aph {snapshot.aphelionAU.toFixed(3)} AU</span>
                </div>
              </div>

              {/* Physical & Orbital Parameters */}
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-2 border-t border-slate-800/70 text-xs">
                <div>
                  <dt className="text-[11px] text-slate-500">Orbital Period</dt>
                  <dd className="font-mono-tabular text-slate-200">
                    {focusedBody.orbitalPeriodDays >= 1000
                      ? `${(focusedBody.orbitalPeriodDays / 365.25).toFixed(2)} yr`
                      : `${focusedBody.orbitalPeriodDays.toFixed(2)} d`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Eccentricity</dt>
                  <dd className="font-mono-tabular text-slate-200">
                    {focusedBody.eccentricity.toFixed(4)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Inclination</dt>
                  <dd className="font-mono-tabular text-slate-200">
                    {focusedBody.inclinationDeg.toFixed(2)}°
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Mean Temp</dt>
                  <dd className="font-mono-tabular text-slate-200">
                    {focusedBody.meanTempK} K ({focusedBody.meanTempK - 273} °C)
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Radius</dt>
                  <dd className="font-mono-tabular text-slate-200">
                    {focusedBody.radiusEarth.toFixed(2)} R⊕
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Mass</dt>
                  <dd className="font-mono-tabular text-slate-200">
                    {focusedBody.massEarth >= 10
                      ? focusedBody.massEarth.toFixed(1)
                      : focusedBody.massEarth.toFixed(3)}{' '}
                    M⊕
                  </dd>
                </div>
              </dl>

              {/* Atmosphere & Discovery Note */}
              <div className="pt-2 border-t border-slate-800/70 space-y-1.5">
                <div className="text-[11px] text-slate-400">
                  <span className="text-slate-500">Atmosphere: </span>
                  <span className="text-slate-300">{focusedBody.atmosphereSummary}</span>
                </div>
                <p className="text-xs leading-relaxed text-slate-400">
                  {focusedBody.discoveryNote}
                </p>
              </div>
            </>
          ) : (
            /* Host Star or System Overview Telemetry */
            <>
              <div className="grid grid-cols-2 gap-x-3 gap-y-2 pb-2.5 border-b border-slate-800/70">
                <div>
                  <div className="text-[11px] text-slate-400">Stellar Mass</div>
                  <div className="font-mono-tabular text-base font-semibold text-amber-300">
                    {system.star.massSolar.toFixed(3)}
                    <span className="text-[11px] font-normal text-slate-400 ml-1">M☉</span>
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Luminosity</div>
                  <div className="font-mono-tabular text-base font-semibold text-slate-100">
                    {system.star.luminositySolar < 0.01
                      ? system.star.luminositySolar.toFixed(5)
                      : system.star.luminositySolar.toFixed(3)}
                    <span className="text-[11px] font-normal text-slate-400 ml-1">L☉</span>
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Habitable Zone</div>
                  <div className="font-mono-tabular text-xs font-medium text-emerald-400">
                    {hzBounds.conservativeInnerAU.toFixed(3)}–{hzBounds.conservativeOuterAU.toFixed(3)} AU
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Confirmed Worlds</div>
                  <div className="font-mono-tabular text-xs font-medium text-slate-200">
                    {system.bodies.length} planets
                  </div>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-slate-400">
                {system.star.description}
              </p>

              <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-800/70">
                <span>Method: {system.discoveryMethod}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>Click any world to track</span>
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
