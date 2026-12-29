import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import * as THREE from 'three';
import { createFibonacciGeometry } from './createFibonacciGeometry';
import { HomeOrbMesh } from './HomeOrbMesh';
import { ORB_STATE_IDS, type AudioBands, type OrbState } from './orbStateMachine';
import { PARTICLE_FRAGMENT_SHADER, PARTICLE_VERTEX_SHADER } from './particleShaders';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

export interface ParticleSphereProps {
  count?: number;
  energy?: number;
  color?: string;
  state?: OrbState;
  progress?: number;
  audioBands?: AudioBands;
  sizeScale?: number;
  alphaScale?: number;
  dpr?: [number, number];
  horizontalShiftRatio?: number;
  verticalShiftRatio?: number;
  orbScale?: number;
  variant?: 'particles' | 'home';
  reducedMotion?: boolean;
  errorNonce?: number;
  onFpsUpdate?: (fps: number) => void;
}

interface ParticleCloudProps {
  count: number;
  energy: number;
  color: string;
  state: OrbState;
  progress: number;
  audioBands: AudioBands;
  sizeScale: number;
  alphaScale: number;
  horizontalShiftRatio: number;
  verticalShiftRatio: number;
  orbScale: number;
  reducedMotion: boolean;
  errorNonce: number;
  paused: boolean;
  onFpsUpdate?: ((fps: number) => void) | undefined;
}

const DEFAULT_AUDIO_BANDS: AudioBands = { low: 0, mid: 0, high: 0 };

function ParticleCloud({
  count,
  energy,
  color,
  state,
  progress,
  audioBands,
  sizeScale,
  alphaScale,
  horizontalShiftRatio,
  verticalShiftRatio,
  orbScale,
  reducedMotion,
  errorNonce,
  paused,
  onFpsUpdate,
}: ParticleCloudProps): ReactElement {
  const viewport = useThree((s) => s.viewport);
  const pointsRef = useRef<THREE.Points>(null);
  const morphRef = useRef<number>(1);
  const prevStateIdRef = useRef<number>(ORB_STATE_IDS[state]);
  const targetStateIdRef = useRef<number>(ORB_STATE_IDS[state]);
  const targetColorRef = useRef<THREE.Color>(new THREE.Color(color || undefined));
  const errorBurstRef = useRef<number>(0);
  const pointerTargetRef = useRef<THREE.Vector2>(new THREE.Vector2(0, 0));

  const fpsFramesRef = useRef<number>(0);
  const fpsElapsedRef = useRef<number>(0);

  const geometry = useMemo(() => createFibonacciGeometry(count, 1.05), [count]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  const material = useMemo(() => {
    const pixelRatio = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio, 2) : 1;

    return new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERTEX_SHADER,
      fragmentShader: PARTICLE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0.45 },
        uColor: { value: new THREE.Color() },
        uPixelRatio: { value: pixelRatio },
        uSizeScale: { value: 1 },
        uAlphaScale: { value: 0.72 },
        uMorph: { value: 1 },
        uProgress: { value: 0 },
        uErrorBurst: { value: 0 },
        uReducedMotion: { value: 0 },
        uPrevState: { value: 0 },
        uTargetState: { value: 0 },
        uPointer: { value: new THREE.Vector2(0, 0) },
        uAudioBands: { value: new THREE.Vector3(0, 0, 0) },
      },
    });
  }, []);

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  useEffect(() => {
    const nextId = ORB_STATE_IDS[state];
    if (nextId !== targetStateIdRef.current) {
      prevStateIdRef.current = targetStateIdRef.current;
      targetStateIdRef.current = nextId;
      morphRef.current = reducedMotion ? 1 : 0;

      const prevUniform = material.uniforms.uPrevState;
      const targetUniform = material.uniforms.uTargetState;
      const morphUniform = material.uniforms.uMorph;
      if (prevUniform) {
        prevUniform.value = prevStateIdRef.current;
      }
      if (targetUniform) {
        targetUniform.value = targetStateIdRef.current;
      }
      if (morphUniform) {
        morphUniform.value = morphRef.current;
      }
    }
  }, [material, reducedMotion, state]);

  useEffect(() => {
    if (state === 'error') {
      errorBurstRef.current = 1;
    }
  }, [errorNonce, state]);

  useEffect(() => {
    targetColorRef.current.set(color);
  }, [color]);

  useEffect(() => {
    const energyUniform = material.uniforms.uEnergy;
    const sizeScaleUniform = material.uniforms.uSizeScale;
    const alphaScaleUniform = material.uniforms.uAlphaScale;
    const reducedMotionUniform = material.uniforms.uReducedMotion;

    if (energyUniform) {
      energyUniform.value = energy;
    }
    if (sizeScaleUniform) {
      sizeScaleUniform.value = sizeScale;
    }
    if (alphaScaleUniform) {
      alphaScaleUniform.value = alphaScale;
    }
    if (reducedMotionUniform) {
      reducedMotionUniform.value = reducedMotion ? 1 : 0;
    }
  }, [alphaScale, energy, material, reducedMotion, sizeScale]);

  useFrame((rootState, delta) => {
    if (paused) {
      return;
    }

    const clampedDelta = Math.min(delta, 0.05);

    if (onFpsUpdate && delta > 0) {
      fpsFramesRef.current += 1;
      fpsElapsedRef.current += delta;
      if (fpsElapsedRef.current >= 0.5) {
        onFpsUpdate(Math.round(fpsFramesRef.current / fpsElapsedRef.current));
        fpsFramesRef.current = 0;
        fpsElapsedRef.current = 0;
      }
    }

    const timeUniform = material.uniforms.uTime;
    if (timeUniform && typeof timeUniform.value === 'number') {
      timeUniform.value += clampedDelta * (reducedMotion ? 0.12 : 1);
    }

    if (morphRef.current < 1) {
      morphRef.current = Math.min(1, morphRef.current + clampedDelta * 2.4);
      const morphUniform = material.uniforms.uMorph;
      if (morphUniform) {
        morphUniform.value = morphRef.current;
      }
    }

    if (errorBurstRef.current > 0) {
      errorBurstRef.current = Math.max(0, errorBurstRef.current - clampedDelta * 0.85);
      const burstUniform = material.uniforms.uErrorBurst;
      if (burstUniform) {
        burstUniform.value = errorBurstRef.current;
      }
    }

    const colorUniform = material.uniforms.uColor;
    if (colorUniform && colorUniform.value instanceof THREE.Color) {
      colorUniform.value.lerp(targetColorRef.current, Math.min(1, clampedDelta * 5.5));
    }

    const progressUniform = material.uniforms.uProgress;
    if (progressUniform && typeof progressUniform.value === 'number') {
      progressUniform.value += (progress - progressUniform.value) * Math.min(1, clampedDelta * 6);
    }

    const pointerUniform = material.uniforms.uPointer;
    if (pointerUniform && pointerUniform.value instanceof THREE.Vector2) {
      pointerTargetRef.current.set(rootState.pointer.x, rootState.pointer.y);
      pointerUniform.value.lerp(pointerTargetRef.current, Math.min(1, clampedDelta * 6));
    }

    const audioUniform = material.uniforms.uAudioBands;
    if (audioUniform && audioUniform.value instanceof THREE.Vector3) {
      const lerpAlpha = Math.min(1, clampedDelta * 12);
      audioUniform.value.x += (audioBands.low - audioUniform.value.x) * lerpAlpha;
      audioUniform.value.y += (audioBands.mid - audioUniform.value.y) * lerpAlpha;
      audioUniform.value.z += (audioBands.high - audioUniform.value.z) * lerpAlpha;
    }

    if (pointsRef.current) {
      const shiftAlpha = reducedMotion ? 1 : Math.min(1, clampedDelta * 5.5);
      pointsRef.current.position.x +=
        (viewport.width * horizontalShiftRatio - pointsRef.current.position.x) * shiftAlpha;
      pointsRef.current.position.y +=
        (viewport.height * verticalShiftRatio - pointsRef.current.position.y) * shiftAlpha;
      const nextScale =
        pointsRef.current.scale.x + (orbScale - pointsRef.current.scale.x) * shiftAlpha;
      pointsRef.current.scale.setScalar(nextScale);
      if (!reducedMotion) {
        pointsRef.current.rotation.y += clampedDelta * (0.08 + energy * 0.18);
      }
    }
  });

  return <points ref={pointsRef} geometry={geometry} material={material} />;
}

export function ParticleSphere({
  count = 150_000,
  energy = 0.45,
  color,
  state = 'idle',
  progress = 0,
  audioBands = DEFAULT_AUDIO_BANDS,
  sizeScale = 0.7,
  alphaScale = 0.45,
  dpr = [1, 2],
  horizontalShiftRatio = 0,
  verticalShiftRatio = 0,
  orbScale = 1,
  variant = 'particles',
  reducedMotion,
  errorNonce = 0,
  onFpsUpdate,
}: ParticleSphereProps): ReactElement {
  const osReducedMotion = usePrefersReducedMotion();
  const effectiveReducedMotion = reducedMotion ?? osReducedMotion;
  const resolvedColor = color ?? '';

  const [isHidden, setIsHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false,
  );

  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }

    const handleVisibilityChange = (): void => {
      setIsHidden(document.visibilityState === 'hidden');
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return (
    <Canvas
      frameloop={isHidden ? 'never' : 'always'}
      dpr={dpr}
      camera={{ position: [0, 0, 6.4], fov: 40 }}
      gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
      style={{ width: '100%', height: '100%', background: 'transparent' }}
    >
      {variant === 'home' ? (
        <HomeOrbMesh
          color={resolvedColor}
          energy={energy}
          state={state}
          audioBands={audioBands}
          horizontalShiftRatio={horizontalShiftRatio}
          verticalShiftRatio={verticalShiftRatio}
          orbScale={orbScale}
          reducedMotion={effectiveReducedMotion}
          paused={isHidden}
        />
      ) : (
        <ParticleCloud
          count={count}
          energy={energy}
          color={resolvedColor}
          state={state}
          progress={progress}
          audioBands={audioBands}
          sizeScale={sizeScale}
          alphaScale={alphaScale}
          horizontalShiftRatio={horizontalShiftRatio}
          verticalShiftRatio={verticalShiftRatio}
          orbScale={orbScale}
          reducedMotion={effectiveReducedMotion}
          errorNonce={errorNonce}
          paused={isHidden}
          onFpsUpdate={onFpsUpdate}
        />
      )}
    </Canvas>
  );
}
