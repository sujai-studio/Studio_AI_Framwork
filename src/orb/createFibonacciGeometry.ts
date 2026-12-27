import * as THREE from 'three';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function createFibonacciGeometry(count: number, radius = 1): THREE.BufferGeometry {
  const safeCount = Math.max(1, Math.floor(count));
  const positions = new Float32Array(safeCount * 3);
  const seeds = new Float32Array(safeCount);
  const indices = new Float32Array(safeCount);
  const denom = safeCount === 1 ? 1 : safeCount - 1;

  for (let i = 0; i < safeCount; i += 1) {
    const t = safeCount === 1 ? 0 : i / denom;
    const y = safeCount === 1 ? 0 : 1 - t * 2;
    const radialSlice = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * i;

    const offset = i * 3;
    positions[offset] = Math.cos(theta) * radialSlice * radius;
    positions[offset + 1] = y * radius;
    positions[offset + 2] = Math.sin(theta) * radialSlice * radius;

    seeds[i] = (i * 0.61803398875) % 1;
    indices[i] = t;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geometry.setAttribute('aIndex', new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();

  return geometry;
}
