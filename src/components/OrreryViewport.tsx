import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  OrbitalTelemetrySnapshot,
  StarSystemData,
  StarSystemId,
} from '../astronomy/types';
import { STAR_SYSTEMS } from '../astronomy/systems';
import { computeOrbitalState } from '../astronomy/kepler';
import {
  buildSystemScene,
  createStarfield,
  type BuiltSystemScene,
} from '../three/celestialFactory';

export interface OrreryLayers {
  orbits: boolean;
  habitableZone: boolean;
  astrometricGrid: boolean;
  labels: boolean;
}

export interface LiveTelemetryState {
  elapsedDays: number;
  focusedSnapshot: OrbitalTelemetrySnapshot | null;
  systemSnapshots: Record<string, OrbitalTelemetrySnapshot>;
}

export interface OrreryViewportProps {
  systemId: StarSystemId;
  focusedBodyId: string | null;
  isPlaying: boolean;
  daysPerSecond: number;
  layers: OrreryLayers;
  resetSignal: number;
  elapsedDaysRef: React.MutableRefObject<number>;
  onSelectBody: (bodyId: string | null) => void;
  onTelemetryTick: (state: LiveTelemetryState) => void;
  onContextError: (msg: string | null) => void;
}

// Pre-allocated scratch math helpers (zero GC inside render loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _deltaFollow = new THREE.Vector3();
const _projVec = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function OrreryViewport({
  systemId,
  focusedBodyId,
  isPlaying,
  daysPerSecond,
  layers,
  resetSignal,
  elapsedDaysRef,
  onSelectBody,
  onTelemetryTick,
  onContextError,
}: OrreryViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelContainerRef = useRef<HTMLDivElement | null>(null);
  const labelButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  // Keep reactive props in refs so WebGLRenderer never tears down on UI updates
  const propsRef = useRef({
    systemId,
    focusedBodyId,
    isPlaying,
    daysPerSecond,
    layers,
    onSelectBody,
    onTelemetryTick,
    onContextError,
  });
  propsRef.current = {
    systemId,
    focusedBodyId,
    isPlaying,
    daysPerSecond,
    layers,
    onSelectBody,
    onTelemetryTick,
    onContextError,
  };

  // Internal camera transition trigger ref
  const cameraIntentRef = useRef<{
    mode: 'transition-to-body' | 'follow-body' | 'transition-to-overview' | 'free';
    targetBodyId: string | null;
    hasPrevPos: boolean;
    prevBodyPos: THREE.Vector3;
  }>({
    mode: 'transition-to-overview',
    targetBodyId: null,
    hasPrevPos: false,
    prevBodyPos: new THREE.Vector3(),
  });

  const sceneControllerRef = useRef<{
    rebuildSystem: (sysId: StarSystemId) => void;
    applyLayerVisibility: (layers: OrreryLayers) => void;
    requestImmediateRender: () => void;
    triggerFocusTransition: (bodyId: string | null) => void;
  } | null>(null);

  // React to system switch
  useEffect(() => {
    sceneControllerRef.current?.rebuildSystem(systemId);
  }, [systemId]);

  // React to layer visibility changes
  useEffect(() => {
    sceneControllerRef.current?.applyLayerVisibility(layers);
    sceneControllerRef.current?.requestImmediateRender();
  }, [layers]);

  // React to focused body changes
  useEffect(() => {
    sceneControllerRef.current?.triggerFocusTransition(focusedBodyId);
    sceneControllerRef.current?.requestImmediateRender();
  }, [focusedBodyId]);

  // React to explicit reset view button
  useEffect(() => {
    if (resetSignal > 0) {
      sceneControllerRef.current?.triggerFocusTransition(propsRef.current.focusedBodyId);
      sceneControllerRef.current?.requestImmediateRender();
    }
  }, [resetSignal]);

  // React to play/pause changes
  useEffect(() => {
    sceneControllerRef.current?.requestImmediateRender();
  }, [isPlaying, daysPerSecond]);

  // Initialize Three.js WebGLRenderer & scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      propsRef.current.onContextError('WebGL is unavailable in this browser.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      propsRef.current.onContextError('Graphics context paused. Restoring viewport...');
    };
    const handleContextRestored = () => {
      propsRef.current.onContextError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05070c);
    scene.fog = new THREE.FogExp2(0x05070c, 0.0014);

    // Studio environment reflection for metallic brass gimbals & ocean speculars
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const camera = new THREE.PerspectiveCamera(46, width / height, 0.25, 1600);
    const initialSystem = STAR_SYSTEMS[propsRef.current.systemId];
    const initDist = initialSystem.defaultCameraDistance;
    camera.position.set(0, initDist * 0.56, initDist * 0.86);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.8;
    controls.maxDistance = 220;
    controls.maxPolarAngle = Math.PI * 0.88;
    controls.minPolarAngle = 0.08;
    controls.target.set(0, 0, 0);

    // Cancel camera glide when user manually drags/zooms
    controls.addEventListener('start', () => {
      const intent = cameraIntentRef.current;
      if (intent.mode === 'transition-to-body') {
        intent.mode = 'follow-body';
      } else if (intent.mode === 'transition-to-overview') {
        intent.mode = 'free';
      }
    });

    // Lighting rig: Star PointLight + cool Hemisphere fill + subtle rim fill
    const starLight = new THREE.PointLight(0xfff1d6, 3.2, 420, 0.22);
    starLight.position.set(0, 0, 0);
    scene.add(starLight);

    const hemiLight = new THREE.HemisphereLight(0x7dd3fc, 0x0b1120, 0.52);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.42);
    rimLight.position.set(-45, 55, -60);
    scene.add(rimLight);

    // Deep-space parallax starfield
    const starfield = createStarfield(1600);
    scene.add(starfield.mesh);

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    let activeBuilt: BuiltSystemScene | null = null;
    let activeSystemData: StarSystemData = initialSystem;

    const rebuildSystem = (sysId: StarSystemId) => {
      if (activeBuilt) {
        scene.remove(activeBuilt.root);
        activeBuilt.dispose();
        activeBuilt = null;
      }

      activeSystemData = STAR_SYSTEMS[sysId];
      activeBuilt = buildSystemScene(activeSystemData, maxAnisotropy, isSoftwareGl);
      scene.add(activeBuilt.root);

      // Recolor central PointLight to match stellar photosphere temperature
      starLight.color.set(activeSystemData.star.colorHex);
      starLight.intensity = activeSystemData.star.tempK < 3500 ? 3.5 : 3.2;

      applyLayerVisibility(propsRef.current.layers);
      positionAllBodies(elapsedDaysRef.current);

      // Reset camera cleanly to new system's overview
      cameraIntentRef.current = {
        mode: 'transition-to-overview',
        targetBodyId: null,
        hasPrevPos: false,
        prevBodyPos: new THREE.Vector3(),
      };
      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
    };

    const applyLayerVisibility = (layerState: OrreryLayers) => {
      if (!activeBuilt) return;
      activeBuilt.orbitLinesGroup.visible = layerState.orbits;
      activeBuilt.habitableZoneMesh.visible = layerState.habitableZone;
      activeBuilt.astrometricGroup.visible = layerState.astrometricGrid;
      if (labelContainerRef.current) {
        labelContainerRef.current.style.opacity = layerState.labels ? '1' : '0';
        labelContainerRef.current.style.pointerEvents = layerState.labels ? 'auto' : 'none';
      }
    };

    const triggerFocusTransition = (bodyId: string | null) => {
      if (!bodyId) {
        cameraIntentRef.current = {
          mode: 'transition-to-overview',
          targetBodyId: null,
          hasPrevPos: false,
          prevBodyPos: new THREE.Vector3(),
        };
      } else {
        cameraIntentRef.current = {
          mode: 'transition-to-body',
          targetBodyId: bodyId,
          hasPrevPos: false,
          prevBodyPos: new THREE.Vector3(),
        };
      }
    };

    // Raycaster strictly on layer 1 hit proxies
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNDC = new THREE.Vector2();
    let hoveredBodyId: string | null = null;
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverCheck = 0;

    const updatePointerNDC = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (dist > 6 || !activeBuilt) return;

      updatePointerNDC(ev);
      raycaster.setFromCamera(pointerNDC, camera);
      const hits = raycaster.intersectObjects(activeBuilt.clickableMeshes, false);
      if (hits.length > 0) {
        const hitBodyId = hits[0].object.userData.bodyId as string | undefined;
        if (hitBodyId) {
          propsRef.current.onSelectBody(hitBodyId);
        }
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 50 || !activeBuilt) return;
      lastHoverCheck = now;

      updatePointerNDC(ev);
      raycaster.setFromCamera(pointerNDC, camera);
      const hits = raycaster.intersectObjects(activeBuilt.clickableMeshes, false);
      const nextHover = hits.length > 0 ? (hits[0].object.userData.bodyId as string) : null;
      if (nextHover !== hoveredBodyId) {
        hoveredBodyId = nextHover;
        renderer.domElement.style.cursor = hoveredBodyId ? 'pointer' : 'grab';
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    let lastTelemetryPush = 0;
    const latestSnapshots: Record<string, OrbitalTelemetrySnapshot> = {};

    const positionAllBodies = (simDays: number) => {
      if (!activeBuilt) return;
      const starMass = activeSystemData.star.massSolar;
      const starLum = activeSystemData.star.luminositySolar;

      for (const planet of activeBuilt.planets) {
        const snap = computeOrbitalState(planet.body, starMass, starLum, simDays);
        latestSnapshots[planet.body.id] = snap;
        planet.rootGroup.position.set(snap.x, snap.y, snap.z);

        // Planetary axial spin
        const rotHours = planet.body.rotationPeriodHours || 24;
        const spinTurns = (simDays * 24) / rotHours;
        planet.surfaceMesh.rotation.y = spinTurns * Math.PI * 2;
        if (planet.cloudMesh) {
          planet.cloudMesh.rotation.y = spinTurns * Math.PI * 2 * 1.14;
        }

        // Moons
        for (const m of planet.moons) {
          const moonAngle = (simDays / m.orbitalPeriodDays) * Math.PI * 2;
          m.pivot.rotation.y = -moonAngle;
        }

        // Reticle & orbit highlight for focused/hovered body
        const isFocused = propsRef.current.focusedBodyId === planet.body.id;
        const isHovered = hoveredBodyId === planet.body.id;
        const reticleMat = planet.reticleMesh.material as THREE.MeshBasicMaterial;
        reticleMat.opacity = isFocused ? 0.85 : isHovered ? 0.45 : 0.0;
        reticleMat.color.setHex(isFocused ? 0x22d3ee : 0xf59e0b);

        const orbitMat = planet.orbitLine.material as THREE.LineBasicMaterial;
        if (isFocused) {
          orbitMat.opacity = 0.92;
          orbitMat.color.setHex(0x22d3ee);
        } else if (isHovered) {
          orbitMat.opacity = 0.72;
          orbitMat.color.setHex(0xfbbf24);
        } else {
          orbitMat.opacity = 0.36;
          orbitMat.color.set(planet.orbitLine.userData.baseColor as string);
        }
      }

      if (activeBuilt.asteroidBelt) {
        activeBuilt.asteroidBelt.rotation.y = simDays * 0.00045;
      }
    };

    const getTargetWorldPosition = (bodyId: string | null, out: THREE.Vector3): boolean => {
      if (!activeBuilt || !bodyId) return false;
      if (bodyId === activeSystemData.star.id) {
        out.set(0, 0, 0);
        return true;
      }
      const found = activeBuilt.planets.find((p) => p.body.id === bodyId);
      if (!found) return false;
      out.copy(found.rootGroup.position);
      return true;
    };

    const updateProjectedLabels = () => {
      if (!activeBuilt || !propsRef.current.layers.labels) return;
      const w = renderer.domElement.clientWidth;
      const h = renderer.domElement.clientHeight;

      const updateOne = (id: string, worldPos: THREE.Vector3, yOffset: number) => {
        const btn = labelButtonRefs.current.get(id);
        if (!btn) return;
        _projVec.copy(worldPos);
        _projVec.y += yOffset;
        _projVec.project(camera);

        if (_projVec.z > 1 || _projVec.z < -1) {
          btn.style.opacity = '0';
          btn.style.pointerEvents = 'none';
          return;
        }
        const sx = (_projVec.x * 0.5 + 0.5) * w;
        const sy = (-_projVec.y * 0.5 + 0.5) * h;

        if (sx < -60 || sx > w + 60 || sy < -30 || sy > h + 30) {
          btn.style.opacity = '0';
          btn.style.pointerEvents = 'none';
          return;
        }
        btn.style.opacity = '1';
        btn.style.pointerEvents = 'auto';
        btn.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      };

      _vecC.set(0, 0, 0);
      updateOne(activeSystemData.star.id, _vecC, activeSystemData.star.sceneRadius + 1.2);
      for (const p of activeBuilt.planets) {
        updateOne(p.body.id, p.rootGroup.position, p.body.sceneRadius + 0.85);
      }
    };

    const pushTelemetry = (force = false) => {
      const now = performance.now();
      if (!force && now - lastTelemetryPush < 100) return;
      lastTelemetryPush = now;
      const fId = propsRef.current.focusedBodyId;
      propsRef.current.onTelemetryTick({
        elapsedDays: elapsedDaysRef.current,
        focusedSnapshot: fId ? latestSnapshots[fId] ?? null : null,
        systemSnapshots: { ...latestSnapshots },
      });
    };

    // Build initial system
    rebuildSystem(propsRef.current.systemId);
    pushTelemetry(true);

    sceneControllerRef.current = {
      rebuildSystem: (sysId) => {
        rebuildSystem(sysId);
        pushTelemetry(true);
      },
      applyLayerVisibility,
      requestImmediateRender: () => {
        positionAllBodies(elapsedDaysRef.current);
        pushTelemetry(true);
        scheduleTickIfIdle();
      },
      triggerFocusTransition,
    };

    let frameId = 0;
    let isLoopActive = true;
    let prevTimeMs = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (!isLoopActive) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function scheduleTickIfIdle() {
      // On GPU we always run 60fps rAF; on software WebGL we ensure a frame is drawn when OrbitControls move
      if (isSoftwareGl && !propsRef.current.isPlaying) {
        // Render one coalesced frame
        stepAndRender(0);
      }
    }

    controls.addEventListener('change', () => {
      if (isSoftwareGl && !propsRef.current.isPlaying) {
        updateProjectedLabels();
        renderer.render(scene, camera);
      }
    });

    function stepAndRender(dt: number) {
      if (!activeBuilt) return;

      // Advance simulation clock when playing
      if (propsRef.current.isPlaying && dt > 0) {
        elapsedDaysRef.current += dt * propsRef.current.daysPerSecond;
      }

      // Animate star photosphere & gimbal cradle subtly
      const elapsedSec = performance.now() * 0.001;
      activeBuilt.star.photosphereMat.uniforms.uTime.value = elapsedSec;
      activeBuilt.star.cradleGroup.rotation.y = elapsedSec * 0.06;

      positionAllBodies(elapsedDaysRef.current);

      // Camera transition & moving-body tracking with exponential damping
      const intent = cameraIntentRef.current;
      const dampAlpha = 1 - Math.exp(-5.5 * Math.max(dt, 0.016));

      if (intent.targetBodyId && getTargetWorldPosition(intent.targetBodyId, _vecA)) {
        if (intent.mode === 'transition-to-body') {
          const planetObj = activeBuilt.planets.find((p) => p.body.id === intent.targetBodyId);
          const bodyRadius = planetObj
            ? planetObj.body.sceneRadius * (planetObj.body.ringConfig ? 1.85 : 1.0)
            : activeSystemData.star.sceneRadius * 1.4;
          const idealDist = Math.max(bodyRadius * 4.8, 4.4);

          // Offset angled slightly sunward/sideways so terminator + sunlit limb are clearly framed
          _vecB.copy(_vecA);
          if (_vecB.lengthSq() < 0.01) {
            _vecB.set(0, 0, 1);
          } else {
            _vecB.normalize();
          }
          // Cross with +Y to get a crisp 3/4 terminator camera angle
          _vecC.set(-_vecB.z, 0, _vecB.x).normalize();
          const desiredCamPos = _vecB
            .multiplyScalar(idealDist * 0.72)
            .addScaledVector(_vecC, idealDist * 0.62);
          desiredCamPos.y += idealDist * 0.44;
          desiredCamPos.add(_vecA);

          controls.target.lerp(_vecA, dampAlpha);
          camera.position.lerp(desiredCamPos, dampAlpha);

          if (
            camera.position.distanceTo(desiredCamPos) < 0.18 &&
            controls.target.distanceTo(_vecA) < 0.08
          ) {
            intent.mode = 'follow-body';
          }
          intent.prevBodyPos.copy(_vecA);
          intent.hasPrevPos = true;
        } else if (intent.mode === 'follow-body') {
          if (intent.hasPrevPos) {
            _deltaFollow.subVectors(_vecA, intent.prevBodyPos);
            controls.target.add(_deltaFollow);
            camera.position.add(_deltaFollow);
          }
          // Gently keep target locked to body center
          controls.target.lerp(_vecA, dampAlpha * 0.8);
          intent.prevBodyPos.copy(_vecA);
          intent.hasPrevPos = true;
        }
      } else if (intent.mode === 'transition-to-overview') {
        const dist = activeSystemData.defaultCameraDistance;
        _vecA.set(0, 0, 0);
        _vecB.set(0, dist * 0.56, dist * 0.86);
        controls.target.lerp(_vecA, dampAlpha);
        camera.position.lerp(_vecB, dampAlpha);
        if (camera.position.distanceTo(_vecB) < 0.25 && controls.target.distanceTo(_vecA) < 0.1) {
          intent.mode = 'free';
        }
      }

      controls.update();
      updateProjectedLabels();
      renderer.render(scene, camera);
      pushTelemetry(false);
    }

    function tick() {
      if (!isLoopActive) return;
      const now = performance.now();
      const dt = Math.min((now - prevTimeMs) / 1000, 0.1);
      prevTimeMs = now;

      stepAndRender(dt);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    // Start loop
    if (isSoftwareGl) {
      // Draw initial frame immediately and pace subsequent frames via afterDraw
      stepAndRender(0);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      if (isSoftwareGl) {
        stepAndRender(0);
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      isLoopActive = false;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();
      if (activeBuilt) {
        scene.remove(activeBuilt.root);
        activeBuilt.dispose();
      }
      starfield.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const currentSystem = STAR_SYSTEMS[systemId];

  return (
    <div className="relative w-full h-full overflow-hidden select-none">
      {/* Dedicated WebGL Mount Container */}
      <div
        ref={mountRef}
        data-testid="orrery-canvas-container"
        className="absolute inset-0 w-full h-full"
      />

      {/* Projected Semantic DOM Planet Labels (Zero 60Hz React State) */}
      <div
        ref={labelContainerRef}
        className="absolute inset-0 overflow-hidden pointer-events-none z-10 transition-opacity duration-200"
        style={{ opacity: layers.labels ? 1 : 0 }}
      >
        <button
          type="button"
          ref={(el) => {
            if (el) labelButtonRefs.current.set(currentSystem.star.id, el);
            else labelButtonRefs.current.delete(currentSystem.star.id);
          }}
          onClick={() => onSelectBody(currentSystem.star.id)}
          className={`absolute top-0 left-0 px-2 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap rounded transition-colors cursor-pointer ${
            focusedBodyId === currentSystem.star.id
              ? 'bg-amber-500/90 text-slate-950 font-semibold'
              : 'bg-[#090d16]/85 text-amber-300 border border-amber-400/25 hover:border-amber-300/60'
          }`}
          style={{ opacity: 0 }}
        >
          {currentSystem.star.shortName}
        </button>

        {currentSystem.bodies.map((body) => {
          const isFocused = focusedBodyId === body.id;
          return (
            <button
              key={body.id}
              type="button"
              ref={(el) => {
                if (el) labelButtonRefs.current.set(body.id, el);
                else labelButtonRefs.current.delete(body.id);
              }}
              onClick={() => onSelectBody(body.id)}
              className={`absolute top-0 left-0 px-2 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap rounded transition-colors cursor-pointer ${
                isFocused
                  ? 'bg-cyan-400 text-slate-950 font-semibold'
                  : 'bg-[#090d16]/85 text-slate-200 border border-slate-500/30 hover:border-cyan-400/60 hover:text-cyan-200'
              }`}
              style={{ opacity: 0 }}
            >
              {body.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
