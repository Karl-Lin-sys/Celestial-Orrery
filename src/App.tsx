import { useCallback, useEffect, useRef, useState } from 'react';
import { STAR_SYSTEMS } from './astronomy/systems';
import type { StarSystemId } from './astronomy/types';
import { ControlDock } from './components/ControlDock';
import {
  OrreryViewport,
  type LiveTelemetryState,
  type OrreryLayers,
} from './components/OrreryViewport';
import { TelemetryCard } from './components/TelemetryCard';
import { TopBar } from './components/TopBar';

export default function App() {
  const [systemId, setSystemId] = useState<StarSystemId>('solar');
  const [focusedBodyId, setFocusedBodyId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speedMagnitude, setSpeedMagnitude] = useState<number>(15);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [zenMode, setZenMode] = useState<boolean>(false);
  const [telemetryCollapsed, setTelemetryCollapsed] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < 640,
  );
  const [resetSignal, setResetSignal] = useState<number>(0);
  const [contextError, setContextError] = useState<string | null>(null);
  const [layers, setLayers] = useState<OrreryLayers>({
    orbits: true,
    habitableZone: true,
    astrometricGrid: true,
    labels: true,
  });

  const elapsedDaysRef = useRef<number>(0);
  const [telemetry, setTelemetry] = useState<LiveTelemetryState>({
    elapsedDays: 0,
    focusedSnapshot: null,
    systemSnapshots: {},
  });

  const currentSystem = STAR_SYSTEMS[systemId];

  const handleSelectSystem = useCallback((nextId: StarSystemId) => {
    setSystemId(nextId);
    setFocusedBodyId(null);
    elapsedDaysRef.current = 0;
    // Calibrate sensible default playback speed per system's orbital timescale
    if (nextId === 'trappist1') {
      setSpeedMagnitude(0.5); // 1.5–18 day periods look great at 12 hr/s
    } else if (nextId === 'kepler186') {
      setSpeedMagnitude(2); // 3.8–130 day periods
    } else if (nextId === 'cancri55') {
      setSpeedMagnitude(1); // 0.74d ultra-short lava world + outer giants
    } else {
      setSpeedMagnitude(15); // Solar System
    }
  }, []);

  const handleResetView = useCallback(() => {
    setFocusedBodyId(null);
    setResetSignal((n) => n + 1);
  }, []);

  const handleStepBody = useCallback(
    (step: -1 | 1) => {
      const order: Array<string | null> = [
        null,
        currentSystem.star.id,
        ...currentSystem.bodies.map((b) => b.id),
      ];
      const idx = order.indexOf(focusedBodyId);
      const nextIdx = (idx + step + order.length) % order.length;
      setFocusedBodyId(order[nextIdx] ?? null);
    },
    [currentSystem, focusedBodyId],
  );

  const handleToggleLayer = useCallback((key: keyof OrreryLayers) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  // Keyboard shortcuts: Space (play/pause), H (zen mode), Esc (overview), Left/Right (step body)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'h' || e.key === 'H') {
        setZenMode((z) => !z);
      } else if (e.key === 'Escape') {
        setFocusedBodyId(null);
      } else if (e.key === 'ArrowRight') {
        handleStepBody(1);
      } else if (e.key === 'ArrowLeft') {
        handleStepBody(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStepBody]);

  return (
    <main
      data-system={systemId}
      data-focused={focusedBodyId ?? 'overview'}
      data-playing={isPlaying ? 'true' : 'false'}
      className="relative w-screen h-screen overflow-hidden bg-[#05070c]"
    >
      <OrreryViewport
        systemId={systemId}
        focusedBodyId={focusedBodyId}
        isPlaying={isPlaying}
        daysPerSecond={speedMagnitude * direction}
        layers={layers}
        resetSignal={resetSignal}
        elapsedDaysRef={elapsedDaysRef}
        onSelectBody={setFocusedBodyId}
        onTelemetryTick={setTelemetry}
        onContextError={setContextError}
      />

      {contextError && (
        <div
          role="alert"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#05070c]/95 p-6 text-center"
        >
          <div className="max-w-md border border-slate-700 bg-[#090d16] rounded-xl p-6 space-y-2">
            <h1 className="font-display text-lg font-semibold text-slate-100">
              3D Viewport Unavailable
            </h1>
            <p className="text-sm text-slate-400">{contextError}</p>
          </div>
        </div>
      )}

      {!zenMode && (
        <>
          <TopBar
            systemId={systemId}
            onSelectSystem={handleSelectSystem}
            onResetView={handleResetView}
          />

          <TelemetryCard
            system={currentSystem}
            focusedBodyId={focusedBodyId}
            snapshot={
              focusedBodyId ? telemetry.systemSnapshots[focusedBodyId] ?? null : null
            }
            collapsed={telemetryCollapsed}
            onToggleCollapse={() => setTelemetryCollapsed((c) => !c)}
            onSelectBody={setFocusedBodyId}
            onStepBody={handleStepBody}
          />
        </>
      )}

      <ControlDock
        system={currentSystem}
        focusedBodyId={focusedBodyId}
        isPlaying={isPlaying}
        speedMagnitude={speedMagnitude}
        direction={direction}
        elapsedDays={telemetry.elapsedDays}
        layers={layers}
        zenMode={zenMode}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onToggleDirection={() => setDirection((d) => (d === 1 ? -1 : 1))}
        onChangeSpeed={setSpeedMagnitude}
        onSelectBody={setFocusedBodyId}
        onToggleLayer={handleToggleLayer}
        onToggleZenMode={() => setZenMode((z) => !z)}
      />
    </main>
  );
}
