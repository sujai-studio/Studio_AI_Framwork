import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import * as THREE from 'three';
import type { AudioBands, OrbState } from './orbStateMachine';

export interface HomeOrbMeshProps {
  readonly color: string;
  readonly energy: number;
  readonly state: OrbState;
  readonly audioBands: AudioBands;
  readonly horizontalShiftRatio: number;
  readonly verticalShiftRatio: number;
  readonly orbScale: number;
  readonly reducedMotion: boolean;
  readonly paused: boolean;
}

const HOME_ORB_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uReducedMotion;
  uniform vec3 uAudioBands;

  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = position;
    float motion = mix(1.0, 0.0, uReducedMotion);
    float audioPulse = (uAudioBands.x * 0.5 + uAudioBands.y * 0.35 + uAudioBands.z * 0.15);
    float breathe = sin(uTime * 1.6) * 0.012 * (0.5 + uEnergy) * motion;
    float voiceRipple = sin(position.y * 5.0 + uTime * 6.0) * 0.015 * audioPulse * motion;

    vec3 displaced = position * (1.0 + breathe + voiceRipple);
    vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);

    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPosition.xyz);

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const HOME_ORB_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uEnergy;
  uniform float uReducedMotion;

  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float valueNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);

    return mix(
      mix(
        mix(hash31(i + vec3(0.0, 0.0, 0.0)), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x),
        f.y
      ),
      mix(
        mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x),
        f.y
      ),
      f.z
    );
  }

  void main() {
    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewDir);

    // Top-left studio key light + subtle lower fill
    vec3 keyDir = normalize(vec3(-0.48, 0.62, 0.62));
    vec3 fillDir = normalize(vec3(0.55, -0.45, 0.4));

    float keyDiff = max(dot(N, keyDir), 0.0);
    float fillDiff = max(dot(N, fillDir), 0.0);

    // Soft specular highlight
    vec3 halfVec = normalize(keyDir + V);
    float spec = pow(max(dot(N, halfVec), 0.0), 42.0);

    // Crisp Fresnel rim for silhouette definition on both dark and light canvases
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.6);

    // Subtle organic surface shimmer
    float motion = mix(1.0, 0.0, uReducedMotion);
    float n = valueNoise(vLocalPos * 2.4 + vec3(uTime * 0.28 * motion));
    float shimmer = (n - 0.5) * (0.14 + uEnergy * 0.12);

    vec3 shadowTone = uColor * 0.24;
    vec3 midTone = uColor * (0.72 + shimmer);
    vec3 rimTone = mix(uColor, vec3(1.0), 0.35);

    vec3 color = mix(shadowTone, midTone, smoothstep(0.0, 0.95, keyDiff * 0.85 + fillDiff * 0.22));
    color += rimTone * fresnel * 0.42;
    color += mix(uColor, vec3(1.0), 0.65) * spec * (0.48 + uEnergy * 0.2);

    gl_FragColor = vec4(color, 1.0);
  }
`;

export function HomeOrbMesh({
  color,
  energy,
  audioBands,
  horizontalShiftRatio,
  verticalShiftRatio,
  orbScale,
  reducedMotion,
  paused,
}: HomeOrbMeshProps): ReactElement {
  const viewport = useThree((s) => s.viewport);
  const meshRef = useRef<THREE.Mesh>(null);
  const targetColorRef = useRef<THREE.Color>(new THREE.Color(color || undefined));

  const geometry = useMemo(() => new THREE.SphereGeometry(1.05, 64, 64), []);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: HOME_ORB_VERTEX_SHADER,
      fragmentShader: HOME_ORB_FRAGMENT_SHADER,
      transparent: false,
      depthWrite: true,
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0.45 },
        uColor: { value: new THREE.Color() },
        uReducedMotion: { value: 0 },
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
    if (color) {
      targetColorRef.current.set(color);
    }
  }, [color]);

  useEffect(() => {
    const energyUniform = material.uniforms.uEnergy;
    const reducedUniform = material.uniforms.uReducedMotion;
    if (energyUniform) {
      energyUniform.value = energy;
    }
    if (reducedUniform) {
      reducedUniform.value = reducedMotion ? 1 : 0;
    }
  }, [energy, material, reducedMotion]);

  useFrame((_, delta) => {
    if (paused) {
      return;
    }

    const clampedDelta = Math.min(delta, 0.05);
    const timeUniform = material.uniforms.uTime;
    if (timeUniform && typeof timeUniform.value === 'number') {
      timeUniform.value += clampedDelta * (reducedMotion ? 0.1 : 1);
    }

    const colorUniform = material.uniforms.uColor;
    if (colorUniform && colorUniform.value instanceof THREE.Color) {
      colorUniform.value.lerp(targetColorRef.current, Math.min(1, clampedDelta * 7));
    }

    const audioUniform = material.uniforms.uAudioBands;
    if (audioUniform && audioUniform.value instanceof THREE.Vector3) {
      const alpha = Math.min(1, clampedDelta * 12);
      audioUniform.value.x += (audioBands.low - audioUniform.value.x) * alpha;
      audioUniform.value.y += (audioBands.mid - audioUniform.value.y) * alpha;
      audioUniform.value.z += (audioBands.high - audioUniform.value.z) * alpha;
    }

    if (meshRef.current) {
      meshRef.current.position.x = viewport.width * horizontalShiftRatio;
      meshRef.current.position.y = viewport.height * verticalShiftRatio;
      meshRef.current.scale.setScalar(orbScale);
    }
  });

  return <mesh ref={meshRef} geometry={geometry} material={material} />;
}
