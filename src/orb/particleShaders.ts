export const PARTICLE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uPixelRatio;
  uniform float uSizeScale;
  uniform float uMorph;
  uniform float uProgress;
  uniform float uErrorBurst;
  uniform float uReducedMotion;
  uniform int uPrevState;
  uniform int uTargetState;
  uniform vec2 uPointer;
  uniform vec3 uAudioBands;

  attribute float aSeed;
  attribute float aIndex;

  varying float vIntensity;
  varying float vSeed;
  varying float vActiveArc;

  const float PI = 3.14159265359;
  const float TAU = 6.28318530718;

  // 3D Simplex noise (Ashima Arts / Stefan Gustavson)
  vec4 permute(vec4 x) {
    return mod(((x * 34.0) + 1.0) * x, 289.0);
  }

  vec4 taylorInvSqrt(vec4 r) {
    return 1.79284291400159 - 0.85373472095314 * r;
  }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);

    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);

    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;

    i = mod(i, 289.0);
    vec4 p = permute(
      permute(
        permute(i.z + vec4(0.0, i1.z, i2.z, 1.0))
        + i.y + vec4(0.0, i1.y, i2.y, 1.0)
      )
      + i.x + vec4(0.0, i1.x, i2.x, 1.0)
    );

    float n_ = 1.0 / 7.0;
    vec3 ns = n_ * D.wyz - D.xzx;

    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);

    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);

    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);

    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);

    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));

    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);

    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x;
    p1 *= norm.y;
    p2 *= norm.z;
    p3 *= norm.w;

    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }

  vec3 snoiseVec3(vec3 x) {
    float s  = snoise(x);
    float s1 = snoise(vec3(x.y - 19.1, x.z + 33.4, x.x + 47.2));
    float s2 = snoise(vec3(x.z + 74.2, x.x - 124.5, x.y + 99.4));
    return vec3(s, s1, s2);
  }

  vec3 curlNoise(vec3 p) {
    const float e = 0.12;
    vec3 dx = vec3(e, 0.0, 0.0);
    vec3 dy = vec3(0.0, e, 0.0);
    vec3 dz = vec3(0.0, 0.0, e);

    vec3 p_x0 = snoiseVec3(p - dx);
    vec3 p_x1 = snoiseVec3(p + dx);
    vec3 p_y0 = snoiseVec3(p - dy);
    vec3 p_y1 = snoiseVec3(p + dy);
    vec3 p_z0 = snoiseVec3(p - dz);
    vec3 p_z1 = snoiseVec3(p + dz);

    float x = (p_y1.z - p_y0.z) - (p_z1.y - p_z0.y);
    float y = (p_z1.x - p_z0.x) - (p_x1.z - p_x0.z);
    float z = (p_x1.y - p_x0.y) - (p_y1.x - p_y0.x);

    return normalize(vec3(x, y, z) + vec3(1e-5)) * 0.5;
  }

  mat2 rot2(float a) {
    float c = cos(a);
    float s = sin(a);
    return mat2(c, -s, s, c);
  }

  vec3 computeStatePos(
    int stateId,
    vec3 basePos,
    vec3 normalDir,
    vec3 curl,
    float motionScale,
    out float stateIntensity,
    out float activeArc
  ) {
    stateIntensity = 0.75;
    activeArc = 0.0;

    // 0: IDLE - breathing currents that react to the cursor
    if (stateId == 0) {
      float breathe = 1.0 + sin(uTime * 1.15) * 0.045 * motionScale;
      vec3 pointerTarget = vec3(uPointer * 1.15, 0.55);
      float distToPointer = distance(basePos, pointerTarget);
      float pointerInfluence = smoothstep(1.15, 0.0, distToPointer) * motionScale;
      vec3 repel = normalize(basePos - pointerTarget + vec3(0.0, 0.0, 0.01)) * pointerInfluence * 0.24;
      vec3 flow = curl * (0.09 + uEnergy * 0.14 + pointerInfluence * 0.18) * motionScale;
      stateIntensity = 0.72 + pointerInfluence * 0.45;
      return basePos * breathe + flow + repel;
    }

    // 1: LISTENING - opens toward the user (+Z) and ripples
    if (stateId == 1) {
      float frontMask = smoothstep(-0.2, 0.85, normalDir.z);
      float radialDist = length(normalDir.xy);
      float ripple = sin(radialDist * 14.0 - uTime * 4.5) * 0.065 * motionScale;
      vec3 opened = basePos;
      opened.xy *= 1.0 + frontMask * 0.34;
      opened.z -= frontMask * 0.42;
      opened += normalDir * ripple * (0.5 + frontMask * 0.8);
      opened += curl * 0.05 * motionScale;
      stateIntensity = 0.75 + frontMask * 0.4 + max(0.0, ripple) * 3.0;
      return opened;
    }

    // 2: THINKING - folding swirl streams
    if (stateId == 2) {
      float foldAngle = uTime * (1.2 + uEnergy * 0.9) * motionScale + normalDir.y * 3.2;
      vec3 folded = basePos;
      folded.xz = rot2(foldAngle) * folded.xz;
      float stream = sin(aIndex * 24.0 - uTime * 2.8 * motionScale);
      folded += curl * (0.22 + 0.14 * abs(stream)) * motionScale;
      folded *= 0.88 + 0.18 * sin(normalDir.y * 4.0 + uTime * 1.6 * motionScale);
      stateIntensity = 0.7 + 0.4 * abs(stream);
      return folded;
    }

    // 3: ACTING - orbit rings that fill from real task progress
    if (stateId == 3) {
      float ringIdx = floor(aSeed * 3.0);
      float ringRadius = 0.78 + ringIdx * 0.24;
      float angle = aIndex * TAU * 3.0 + uTime * (0.6 + ringIdx * 0.25) * motionScale;
      vec3 ringPos = vec3(
        cos(angle) * ringRadius,
        (aSeed - 0.5) * 0.06,
        sin(angle) * ringRadius
      );
      float tilt = (ringIdx - 1.0) * 0.52;
      ringPos.yz = rot2(tilt) * ringPos.yz;
      ringPos.xy = rot2(0.35 + ringIdx * 0.2) * ringPos.xy;

      float arcFill = step(aIndex, clamp(uProgress, 0.0, 1.0));
      activeArc = arcFill;
      ringPos *= mix(1.08, 0.96, arcFill);
      ringPos += curl * mix(0.08, 0.025, arcFill) * motionScale;
      stateIntensity = mix(0.32, 1.15, arcFill);
      return ringPos;
    }

    // 4: SPEAKING - driven by audio bands (low, mid, high)
    if (stateId == 4) {
      float lowPulse = uAudioBands.x * 0.28;
      float midWave = sin(normalDir.y * 10.0 + uTime * 6.0 * motionScale) * uAudioBands.y * 0.18;
      float highShimmer = snoise(normalDir * 6.0 + uTime * 4.5 * motionScale) * uAudioBands.z * 0.16;
      vec3 spoken = basePos * (1.0 + lowPulse) + normalDir * (midWave + highShimmer);
      spoken += curl * (0.06 + uAudioBands.z * 0.14) * motionScale;
      stateIntensity = 0.75 + lowPulse * 1.4 + uAudioBands.y * 0.35 + uAudioBands.z * 0.35;
      return spoken;
    }

    // 5: ERROR - briefly breaks apart and reforms
    float burst = uErrorBurst * motionScale;
    vec3 shardDir = normalize(normalDir + curl * 1.6 + vec3((aSeed - 0.5) * 0.8));
    float scatter = burst * (0.45 + aSeed * 1.15);
    vec3 jitter = vec3(
      sin(aSeed * 91.7 + uTime * 18.0),
      cos(aSeed * 53.3 - uTime * 16.0),
      sin(aSeed * 37.1 + uTime * 14.0)
    ) * burst * 0.12;
    stateIntensity = 0.85 + burst * 0.65;
    return basePos + shardDir * scatter + jitter;
  }

  void main() {
    vec3 normalDir = normalize(position);
    float motionScale = mix(1.0, 0.15, uReducedMotion);

    vec3 noiseCoord = normalDir * (1.35 + uEnergy * 0.8) + vec3(uTime * 0.22 * motionScale);
    vec3 curl = curlNoise(noiseCoord);

    float intensityA = 0.75;
    float arcA = 0.0;
    vec3 posA = computeStatePos(
      uPrevState,
      position,
      normalDir,
      curl,
      motionScale,
      intensityA,
      arcA
    );

    float intensityB = 0.75;
    float arcB = 0.0;
    vec3 posB = computeStatePos(
      uTargetState,
      position,
      normalDir,
      curl,
      motionScale,
      intensityB,
      arcB
    );

    float morphSmooth = smoothstep(0.0, 1.0, uMorph);
    float transitionSwirl = sin(morphSmooth * PI) * 0.26 * motionScale;

    vec3 morphed = mix(posA, posB, morphSmooth) + curl * transitionSwirl;
    vec4 mvPosition = modelViewMatrix * vec4(morphed, 1.0);

    gl_Position = projectionMatrix * mvPosition;

    float baseSize = mix(9.0, 17.0, aSeed) * uSizeScale * (0.88 + uEnergy * 0.42);
    gl_PointSize = (baseSize * uPixelRatio) / max(1.0, -mvPosition.z);

    vIntensity = mix(intensityA, intensityB, morphSmooth);
    vSeed = aSeed;
    vActiveArc = mix(arcA, arcB, morphSmooth);
  }
`;

export const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uEnergy;
  uniform float uAlphaScale;

  varying float vIntensity;
  varying float vSeed;
  varying float vActiveArc;

  void main() {
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) {
      discard;
    }

    float falloff = smoothstep(0.5, 0.05, dist);
    float core = smoothstep(0.22, 0.0, dist);
    float alpha = falloff * uAlphaScale * vIntensity * (0.72 + 0.28 * vSeed + uEnergy * 0.35);

    vec3 arcTint = mix(uColor, vec3(0.45, 0.85, 1.0), vActiveArc * 0.45);
    vec3 finalColor = arcTint + vec3(core * 0.32);

    gl_FragColor = vec4(finalColor, alpha);
  }
`;
