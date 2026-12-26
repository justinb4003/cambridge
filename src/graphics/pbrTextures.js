// 100% Original Procedural PBR Texture, Normal-Map & Equirectangular EnvMap Generator (MIT License).
// Zero external assets — generates seamless tiled asphalt, concrete sidewalks, New England turf,
// animated multi-frequency water ripple normals, and 1024x512 atmospheric Cambridge sky probes.
import * as T from "three";

const hasDOM = typeof document !== "undefined";

// --- Fast Deterministic Seeded PRNG (Mulberry32) ---
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(x, y, seed) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// --- Fast 100% Seamless Periodic Value fBm ---
// Uses power-of-2 periodic grids with precomputed 1D quintic Hermite tables so there are
// zero tile seams and zero C2 derivative creases in generated normal maps.
const tableCache = new Map();
function getPeriodic1DTable(size, freq) {
  const key = (size << 12) | freq;
  let cached = tableCache.get(key);
  if (cached) return cached;
  const mask = freq - 1;
  const i0 = new Int32Array(size);
  const i1 = new Int32Array(size);
  const s = new Float32Array(size);
  const scale = freq / size;
  for (let i = 0; i < size; i++) {
    const g = i * scale;
    const f0 = g | 0;
    const f = g - f0;
    i0[i] = f0 & mask;
    i1[i] = (f0 + 1) & mask;
    // Quintic fade for smooth C2 normal derivatives
    s[i] = f * f * f * (f * (f * 6 - 15) + 10);
  }
  cached = { i0, i1, s };
  tableCache.set(key, cached);
  return cached;
}

function addPeriodicOctave(out, size, freqX, freqY, weight, rng) {
  const grid = new Float32Array(freqX * freqY);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();

  const tx = getPeriodic1DTable(size, freqX);
  const ty = freqX === freqY ? tx : getPeriodic1DTable(size, freqY);
  const ix0 = tx.i0;
  const ix1 = tx.i1;
  const sx = tx.s;
  const iy0Arr = ty.i0;
  const iy1Arr = ty.i1;
  const syArr = ty.s;

  for (let y = 0; y < size; y++) {
    const iy0 = iy0Arr[y] * freqX;
    const iy1 = iy1Arr[y] * freqX;
    const sy = syArr[y];
    const rowOffset = y * size;

    for (let x = 0; x < size; x++) {
      const a0 = ix0[x];
      const a1 = ix1[x];
      const u = sx[x];
      const v00 = grid[iy0 + a0];
      const v10 = grid[iy0 + a1];
      const v01 = grid[iy1 + a0];
      const v11 = grid[iy1 + a1];
      const top = v00 + (v10 - v00) * u;
      const bot = v01 + (v11 - v01) * u;
      out[rowOffset + x] += (top + (bot - top) * sy) * weight;
    }
  }
}

function buildPeriodicFbm(size, octaves, seed) {
  const rng = mulberry32(seed);
  const out = new Float32Array(size * size);
  let weightSum = 0;
  for (let i = 0; i < octaves.length; i++) {
    const o = octaves[i];
    const fx = o.fx ?? o.freq;
    const fy = o.fy ?? o.freq;
    addPeriodicOctave(out, size, fx, fy, o.weight, rng);
    weightSum += o.weight;
  }
  if (weightSum > 0 && Math.abs(weightSum - 1) > 1e-6) {
    const inv = 1 / weightSum;
    for (let i = 0; i < out.length; i++) out[i] *= inv;
  }
  return out;
}

// --- 1. Scharr 3x3 Normal Map Helpers ---

/**
 * Convert a seamless 2D Float32 height field into tangent-space RGBA normal bytes.
 * Uses the 3x3 Scharr gradient kernel ([-3,0,+3; -10,0,+10; -3,0,+3] / 16) with
 * full periodic wrap on both X and Y.
 * OpenGL / Three.js tangent-space convention:
 *   +X right (dh/dx > 0 -> nx < 0), +Y up in UV / -y in canvas (dh/dy > 0 -> ny > 0), +Z out.
 *
 * @param {Float32Array | number[]} heightFloat32
 * @param {number} w
 * @param {number} h
 * @param {number} [strength=2.6]
 * @returns {Uint8ClampedArray}
 */
export function heightFieldToNormalRGBA(heightFloat32, w, h, strength = 2.6) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const scale = strength * 0.0625;
  const w1 = w - 1;
  const h1 = h - 1;

  for (let y = 0; y < h; y++) {
    const rowM = (y === 0 ? h1 : y - 1) * w;
    const rowC = y * w;
    const rowP = (y === h1 ? 0 : y + 1) * w;

    for (let x = 0; x < w; x++) {
      const xm = x === 0 ? w1 : x - 1;
      const xp = x === w1 ? 0 : x + 1;

      const tl = heightFloat32[rowM + xm];
      const tc = heightFloat32[rowM + x];
      const tr = heightFloat32[rowM + xp];
      const ml = heightFloat32[rowC + xm];
      const mr = heightFloat32[rowC + xp];
      const bl = heightFloat32[rowP + xm];
      const bc = heightFloat32[rowP + x];
      const br = heightFloat32[rowP + xp];

      // 3x3 Scharr operator (sharper rotational isotropy than Sobel)
      const nx = -(3 * (tr - tl) + 10 * (mr - ml) + 3 * (br - bl)) * scale;
      const ny = (3 * (bl - tl) + 10 * (bc - tc) + 3 * (br - tr)) * scale;
      const invLen = 127.5 / Math.sqrt(nx * nx + ny * ny + 1.0);

      const p = (rowC + x) << 2;
      rgba[p] = (nx * invLen + 128.0) | 0;
      rgba[p + 1] = (ny * invLen + 128.0) | 0;
      rgba[p + 2] = (invLen + 128.0) | 0;
      rgba[p + 3] = 255;
    }
  }
  return rgba;
}

/**
 * Convert a seamless 2D Float32 height field into a browser <canvas> normal map.
 * Returns null when running outside a DOM environment.
 */
export function heightFieldToNormalCanvas(heightFloat32, w, h, strength = 2.6) {
  if (!hasDOM) return null;
  const rgba = heightFieldToNormalRGBA(heightFloat32, w, h, strength);
  return rgbaToCanvas(rgba, w, h);
}

function rgbaToCanvas(rgba, w, h) {
  if (!hasDOM) return null;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d");
  if (typeof ImageData !== "undefined") {
    ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
  } else {
    const img = ctx.createImageData(w, h);
    img.data.set(rgba);
    ctx.putImageData(img, 0, 0);
  }
  return cv;
}

function canvasToRepeatingTexture(canvas, isSRGB = false, anisotropy = 8) {
  if (!canvas) return null;
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = isSRGB ? T.SRGBColorSpace : T.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

// --- 2. Weathered New England Asphalt PBR (512x512, Dry & Wet) ---

const asphaltCache = new Map();
let sharedAsphaltFields = null;

function buildSeamlessCrackMasks(size, seed) {
  const crackDepth = new Float32Array(size * size);
  const tarMask = new Float32Array(size * size);
  const rng = mulberry32(seed);
  const mask = size - 1;
  const TAU = Math.PI * 2;

  function stampPoint(fx, fy, crackR, tarR, intensity) {
    const cx = fx | 0;
    const cy = fy | 0;
    const rMax = Math.ceil(tarR);
    const tarR2 = tarR * tarR;
    const invCrackR = 1 / crackR;
    const tarEdge0 = crackR * 0.5;
    const invTarSpan = 1 / Math.max(0.001, tarR - tarEdge0);

    for (let dy = -rMax; dy <= rMax; dy++) {
      const py = (cy + dy) & mask;
      const ddy = cy + dy - fy;
      const ddy2 = ddy * ddy;
      const row = py * size;
      for (let dx = -rMax; dx <= rMax; dx++) {
        const ddx = cx + dx - fx;
        const d2 = ddx * ddx + ddy2;
        if (d2 > tarR2) continue;
        const d = Math.sqrt(d2);
        const px = (cx + dx) & mask;
        const idx = row + px;
        let t = (d - tarEdge0) * invTarSpan;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const tarVal = (1 - t * t * (3 - 2 * t)) * intensity;
        if (tarVal > tarMask[idx]) tarMask[idx] = tarVal;
        if (d < crackR) {
          const cVal = (1 - d * invCrackR) * intensity;
          if (cVal > crackDepth[idx]) crackDepth[idx] = cVal;
        }
      }
    }
  }

  // 3 primary periodic cracks (integer wrap counts along X/Y so they join seamlessly!)
  const crackDefs = [
    { wrapX: 0, wrapY: 1, baseX: size * 0.19, baseY: 0, amp: 24, steps: 720, intensity: 0.92 },
    { wrapX: 1, wrapY: 0, baseX: 0, baseY: size * 0.64, amp: 20, steps: 720, intensity: 0.78 },
    { wrapX: 1, wrapY: 1, baseX: size * 0.42, baseY: size * 0.11, amp: 18, steps: 820, intensity: 0.65 },
  ];

  for (let c = 0; c < crackDefs.length; c++) {
    const def = crackDefs[c];
    const p1 = rng() * TAU;
    const p2 = rng() * TAU;
    const p3 = rng() * TAU;
    const p4 = rng() * TAU;
    const fadePhase = rng() * TAU;

    for (let i = 0; i < def.steps; i++) {
      const t = i / def.steps;
      const ang = TAU * t;
      const wander =
        Math.sin(ang * 2 + p1) * def.amp * 0.55 +
        Math.sin(ang * 5 + p2) * def.amp * 0.28 +
        Math.sin(ang * 11 + p3) * def.amp * 0.14 +
        Math.sin(ang * 23 + p4) * def.amp * 0.06;

      let px = def.baseX + def.wrapX * size * t;
      let py = def.baseY + def.wrapY * size * t;
      if (def.wrapX === 0) {
        px += wander;
      } else if (def.wrapY === 0) {
        py += wander;
      } else {
        px += wander * 0.72;
        py -= wander * 0.72;
      }

      const vis = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(ang * 2 + fadePhase));
      stampPoint(px, py, 0.95 + 0.45 * vis, 2.6 + 1.4 * vis, def.intensity * vis);

      // Occasional hairline spider branch tapering cleanly to zero
      if (i % 200 === 75) {
        let bx = px;
        let by = py;
        let dir = (rng() - 0.5) * TAU;
        const bLen = 24 + ((rng() * 30) | 0);
        for (let s = 0; s < bLen; s++) {
          const bt = 1 - s / bLen;
          dir += (rng() - 0.5) * 0.42;
          bx += Math.cos(dir) * 1.15;
          by += Math.sin(dir) * 1.15;
          stampPoint(bx, by, 0.85 * bt + 0.25, 2.0 * bt + 0.5, def.intensity * 0.65 * bt);
        }
      }
    }
  }

  return { crackDepth, tarMask };
}

function getSharedAsphaltFields(size) {
  if (sharedAsphaltFields) return sharedAsphaltFields;
  const macro = buildPeriodicFbm(
    size,
    [
      { freq: 4, weight: 0.48 },
      { freq: 8, weight: 0.32 },
      { freq: 16, weight: 0.20 },
    ],
    104729,
  );
  const grit = buildPeriodicFbm(
    size,
    [
      { freq: 32, weight: 0.42 },
      { freq: 64, weight: 0.58 },
    ],
    224737,
  );
  const { crackDepth, tarMask } = buildSeamlessCrackMasks(size, 492871);
  sharedAsphaltFields = { macro, grit, crackDepth, tarMask };
  return sharedAsphaltFields;
}

/**
 * Cached 512x512 seamless weathered New England asphalt PBR texture set.
 * @param {boolean} [isWet=false]
 * @returns {{ map: THREE.CanvasTexture|null, normalMap: THREE.CanvasTexture|null, roughnessMap: THREE.CanvasTexture|null }}
 */
export function getAsphaltPBR(isWet = false) {
  const key = isWet ? "wet" : "dry";
  if (asphaltCache.has(key)) return asphaltCache.get(key);
  if (!hasDOM) {
    const empty = { map: null, normalMap: null, roughnessMap: null };
    asphaltCache.set(key, empty);
    return empty;
  }

  const size = 512;
  const total = size * size;
  const TAU = Math.PI * 2;
  const invSize = 1 / size;

  const { macro, grit, crackDepth, tarMask } = getSharedAsphaltFields(size);
  const puddleField = isWet
    ? buildPeriodicFbm(
        size,
        [
          { freq: 4, weight: 0.58 },
          { freq: 8, weight: 0.42 },
        ],
        350377,
      )
    : null;

  const albedo = new Uint8ClampedArray(total * 4);
  const roughRGBA = new Uint8ClampedArray(total * 4);
  const height = new Float32Array(total);

  // Precompute Gaussian tire-wear LUT indexed by |d| in [0, 0.5]
  const LUT_N = 512;
  const tireLut = new Float32Array(LUT_N + 1);
  for (let i = 0; i <= LUT_N; i++) {
    const d = (i / LUT_N) * 0.5;
    tireLut[i] = Math.exp(-(d * d) / 0.0082) * 0.85;
  }

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const sway = 0.016 * Math.sin(TAU * v + 0.6) + 0.008 * Math.cos(TAU * 2 * v - 0.3);
    const track1 = 0.27 + sway;
    const track2 = 0.73 + sway * 0.85;
    const row = y * size;
    const yHalf = y >> 1;

    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const idx = row + x;
      const p4 = idx << 2;

      // Wrap-safe longitudinal tire wear bands using fast Gaussian LUT
      let d1 = Math.abs(u - track1);
      if (d1 > 0.5) d1 = 1 - d1;
      let d2 = Math.abs(u - track2);
      if (d2 > 0.5) d2 = 1 - d2;
      const tireWear = tireLut[(d1 * 1024) | 0] + tireLut[(d2 * 1024) | 0];

      const m = macro[idx];
      const g = grit[idx];

      // Single fast per-pixel 32-bit hash yields fine grit & quartz speckle cleanly
      let h1 = Math.imul(x, 374761393) + Math.imul(y, 668265263) + 1054597777;
      h1 = Math.imul(h1 ^ (h1 >>> 13), 1274126177);
      h1 = (h1 ^ (h1 >>> 16)) >>> 0;
      const fine = (h1 & 0xffff) * 1.52587890625e-5; // [0, 1)
      const microPick = (h1 >>> 16) * 1.52587890625e-5; // [0, 1)

      let h2 = Math.imul(x >> 1, 374761393) + Math.imul(yHalf, 668265263) + 1325836741;
      h2 = Math.imul(h2 ^ (h2 >>> 13), 1274126177);
      const stonePick = ((h2 ^ (h2 >>> 16)) >>> 16) * 1.52587890625e-5;

      // Base dark-charcoal New England asphalt binder
      const baseL = 56 + (m - 0.5) * 20 + (g - 0.5) * 18 - tireWear * 6.5;
      let r = baseL - 1.5 + (m - 0.5) * 4;
      let gr = baseL;
      let b = baseL + 3.0;

      // Crushed mineral aggregate grit: quartz, granite & dark basalt specks
      let stoneH = (g - 0.5) * 0.42 + (fine - 0.5) * 0.28;
      if (microPick > 0.90) {
        const lift = 22 + (microPick - 0.90) * 190;
        r += lift * 1.03;
        gr += lift;
        b += lift * 0.94;
        stoneH += 0.16;
      } else if (stonePick > 0.72) {
        const lift = 9 + (fine - 0.5) * 14;
        r += lift * 0.96;
        gr += lift;
        b += lift * 1.05;
        stoneH += 0.08;
      } else if (stonePick < 0.26) {
        const drop = 11 + fine * 10;
        r -= drop;
        gr -= drop;
        b -= drop * 0.88;
        stoneH -= 0.06;
      }

      stoneH *= 1 - tireWear * 0.26;

      // Hairline tar-sealed cracks
      const tar = tarMask[idx];
      const crack = crackDepth[idx];
      if (tar > 0.01) {
        const tarBlend = tar * 0.82 > 0.85 ? 0.85 : tar * 0.82;
        r += (27 - r) * tarBlend;
        gr += (29 - gr) * tarBlend;
        b += (33 - b) * tarBlend;
      }
      if (crack > 0.01) {
        const cBlend = crack * 0.9 > 0.92 ? 0.92 : crack * 0.9;
        r += (14 - r) * cBlend;
        gr += (15 - gr) * cBlend;
        b += (18 - b) * cBlend;
      }

      let hVal = 0.52 + (m - 0.5) * 0.12 + stoneH + tar * 0.045 - crack * 0.44;
      let rough;

      if (isWet) {
        const puddleRaw = puddleField[idx] + tireWear * 0.18 - (m - 0.5) * 0.12;
        let pt = (puddleRaw - 0.55) * 5.882352941;
        if (pt < 0) pt = 0;
        else if (pt > 1) pt = 1;
        const puddle = pt * pt * (3 - 2 * pt);

        const wetDark = 0.70 - 0.20 * puddle;
        r = r * wetDark - puddle * 2;
        gr = gr * wetDark;
        b = b * wetDark + puddle * 4;

        // Standing water fills micro-pores and flattens surface normals
        hVal += (0.50 - hVal) * (puddle * 0.88);

        // Damp aggregate 0.38..0.58 vs mirror-like wet puddles 0.08..0.22
        let dampRough = 0.49 + (g - 0.5) * 0.14 + (fine - 0.5) * 0.06 - tireWear * 0.05 - tar * 0.10;
        if (dampRough < 0.38) dampRough = 0.38;
        else if (dampRough > 0.58) dampRough = 0.58;
        let puddleRough = 0.08 + fine * 0.06 + (1 - puddle) * 0.08;
        if (puddleRough > 0.22) puddleRough = 0.22;
        rough = dampRough + (puddleRough - dampRough) * puddle;
      } else {
        // Dry asphalt: 0.68..0.90
        rough = 0.82 + (g - 0.5) * 0.12 + (fine - 0.5) * 0.06 - tireWear * 0.095 - tar * 0.11 + crack * 0.05;
        if (rough < 0.68) rough = 0.68;
        else if (rough > 0.90) rough = 0.90;
      }

      height[idx] = hVal < 0 ? 0 : hVal > 1 ? 1 : hVal;

      albedo[p4] = (r + 0.5) | 0;
      albedo[p4 + 1] = (gr + 0.5) | 0;
      albedo[p4 + 2] = (b + 0.5) | 0;
      albedo[p4 + 3] = 255;

      const rv = (rough * 255 + 0.5) | 0;
      roughRGBA[p4] = rv;
      roughRGBA[p4 + 1] = rv;
      roughRGBA[p4 + 2] = rv;
      roughRGBA[p4 + 3] = 255;
    }
  }

  const map = canvasToRepeatingTexture(rgbaToCanvas(albedo, size, size), true, 8);
  const normalMap = canvasToRepeatingTexture(
    heightFieldToNormalCanvas(height, size, size, isWet ? 2.4 : 3.0),
    false,
    8,
  );
  const roughnessMap = canvasToRepeatingTexture(rgbaToCanvas(roughRGBA, size, size), false, 8);

  const result = { map, normalMap, roughnessMap };
  asphaltCache.set(key, result);
  return result;
}

// --- 3. New England Broom-Finished Concrete Sidewalk PBR (512x512, 4x4 Slabs) ---

const sidewalkCache = new Map();
let sharedSidewalkFields = null;

function getSharedSidewalkFields(size) {
  if (sharedSidewalkFields) return sharedSidewalkFields;
  const macro = buildPeriodicFbm(
    size,
    [
      { freq: 4, weight: 0.48 },
      { freq: 8, weight: 0.32 },
      { freq: 16, weight: 0.20 },
    ],
    512927,
  );
  const stain = buildPeriodicFbm(
    size,
    [
      { freq: 8, weight: 0.55 },
      { freq: 16, weight: 0.45 },
    ],
    619321,
  );
  const sand = buildPeriodicFbm(
    size,
    [
      { freq: 32, weight: 0.45 },
      { freq: 64, weight: 0.55 },
    ],
    741457,
  );
  // Directional broom-finish brush micro-grain (stretched horizontally along X)
  const broom = buildPeriodicFbm(
    size,
    [
      { fx: 16, fy: 128, weight: 0.55 },
      { fx: 32, fy: 256, weight: 0.45 },
    ],
    812347,
  );
  sharedSidewalkFields = { macro, stain, sand, broom };
  return sharedSidewalkFields;
}

/**
 * Cached 512x512 seamless New England broom-finished concrete sidewalk PBR texture set (4x4 slabs).
 * @param {boolean} [isWet=false]
 * @returns {{ map: THREE.CanvasTexture|null, normalMap: THREE.CanvasTexture|null, roughnessMap: THREE.CanvasTexture|null }}
 */
export function getSidewalkPBR(isWet = false) {
  const key = isWet ? "wet" : "dry";
  if (sidewalkCache.has(key)) return sidewalkCache.get(key);
  if (!hasDOM) {
    const empty = { map: null, normalMap: null, roughnessMap: null };
    sidewalkCache.set(key, empty);
    return empty;
  }

  const size = 512;
  const total = size * size;
  const slabSize = 128; // 4x4 grid of slabs
  const { macro, stain, sand, broom } = getSharedSidewalkFields(size);

  // Per-slab deterministic tonal & weathering variation (4x4 slabs)
  const slabRng = mulberry32(314159);
  const slabTone = new Float32Array(16);
  const slabWarm = new Float32Array(16);
  for (let i = 0; i < 16; i++) {
    slabTone[i] = (slabRng() - 0.5) * 17;
    slabWarm[i] = (slabRng() - 0.5) * 7;
  }

  const albedo = new Uint8ClampedArray(total * 4);
  const roughRGBA = new Uint8ClampedArray(total * 4);
  const height = new Float32Array(total);

  for (let y = 0; y < size; y++) {
    const sy = y >> 7;
    const ly = y & 127;
    const dyRaw = ly < slabSize - ly ? ly : slabSize - ly;
    const isMajorY = (y & 255) < 8 || (y & 255) > 248;
    const cy = (ly - 64) * 0.015625;
    const cy2 = cy * cy;
    const row = y * size;
    const slabRow = sy << 2;

    for (let x = 0; x < size; x++) {
      const sx = x >> 7;
      const lx = x & 127;
      const dxRaw = lx < slabSize - lx ? lx : slabSize - lx;
      const isMajorX = (x & 255) < 8 || (x & 255) > 248;

      const idx = row + x;
      const p4 = idx << 2;
      const slabIdx = slabRow + sx;

      const m = macro[idx];
      const st = stain[idx];
      const sd = sand[idx];
      const br = broom[idx];
      const chip = (sd - 0.5) * 1.45;

      let hf = Math.imul(x, 374761393) + Math.imul(y, 668265263) + 590062273;
      hf = Math.imul(hf ^ (hf >>> 13), 1274126177);
      const fine = ((hf ^ (hf >>> 16)) >>> 16) * 1.52587890625e-5;

      // Distance to nearest recessed seam with tiny organic weathered chipping
      const isMajor = dxRaw < dyRaw ? isMajorX : isMajorY;
      const minRaw = dxRaw < dyRaw ? dxRaw : dyRaw;
      const dEdge = minRaw + chip > 0 ? minRaw + chip : 0;
      const jointHalfW = isMajor ? 2.4 : 1.75;
      const bevelOuter = isMajor ? 6.6 : 5.4;

      // Warm weathered New England limestone-grey concrete
      const cx = (lx - 64) * 0.015625;
      const centerDist = Math.min(1, Math.sqrt(cx * cx + cy2));
      let base = 176 + slabTone[slabIdx] + (m - 0.5) * 18 + (sd - 0.5) * 14 + (fine - 0.5) * 9 + (1 - centerDist) * 4.5;
      if (st > 0.62) base -= (st - 0.62) * 32;

      // Broom brush shading (suppressed near troweled slab border)
      let bt = (dEdge - bevelOuter) * 0.13333333;
      if (bt < 0) bt = 0;
      else if (bt > 1) bt = 1;
      const borderTrowel = bt * bt * (3 - 2 * bt);
      base += (br - 0.5) * 11 * borderTrowel;

      let r = base + 3.5 + slabWarm[slabIdx] * 0.5;
      let g = base + 1.0;
      let b = base - 4.5 - slabWarm[slabIdx] * 0.4;

      // Tiny limestone & dark sand specks
      if (fine > 0.93) {
        r += 14;
        g += 13;
        b += 10;
      } else if (fine < 0.08) {
        r -= 16;
        g -= 15;
        b -= 14;
      }

      // 3D recessed bevel & expansion joint profile
      let hVal =
        0.68 +
        (m - 0.5) * 0.06 +
        (sd - 0.5) * 0.07 +
        (br - 0.5) * 0.085 * borderTrowel +
        (fine - 0.5) * 0.03;
      let jointMask = 0;

      if (dEdge < bevelOuter) {
        if (dEdge < jointHalfW) {
          const t = dEdge / jointHalfW;
          jointMask = 1 - t * t;
          hVal -= (isMajor ? 0.56 : 0.46) * (1 - t * 0.55);
          const creviceDark = Math.min(0.82, 0.76 * (1 - t * 0.55));
          r += (64 - r) * creviceDark;
          g += (63 - g) * creviceDark;
          b += (55 - b) * creviceDark;
        } else {
          const u = (dEdge - jointHalfW) / (bevelOuter - jointHalfW);
          const bevelCurve = u * u * (3 - 2 * u);
          hVal -= (1 - bevelCurve) * (isMajor ? 0.25 : 0.20);
          const edgeWear = (1 - bevelCurve) * 0.18;
          r += (118 - r) * edgeWear;
          g += (115 - g) * edgeWear;
          b += (108 - b) * edgeWear;
        }
      }

      // Wet concrete & darker damp expansion joints
      let rough;
      if (isWet) {
        let jd = (dEdge - 1.5) * 0.068965517;
        if (jd < 0) jd = 0;
        else if (jd > 1) jd = 1;
        const jointDamp = 1 - jd * jd * (3 - 2 * jd);
        let dp = (st + jointDamp * 0.32 - 0.42) * 3.3333333;
        if (dp < 0) dp = 0;
        else if (dp > 1) dp = 1;
        const dampPatch = dp * dp * (3 - 2 * dp);
        const dampTotal = dampPatch + jointDamp * 0.45;
        const wetScale = 0.74 - 0.16 * (dampTotal > 1 ? 1 : dampTotal);
        r *= wetScale;
        g *= wetScale;
        b = b * wetScale + 3;
        if (jointMask > 0.01) {
          r *= 0.72;
          g *= 0.74;
          b *= 0.72;
        }
        // Wet sidewalk roughness: 0.24..0.52
        rough = 0.48 - dampPatch * 0.16 - jointDamp * 0.10 + (sd - 0.5) * 0.08 + (fine - 0.5) * 0.04;
        if (rough < 0.24) rough = 0.24;
        else if (rough > 0.52) rough = 0.52;
      } else {
        // Dry matte concrete: 0.78..0.94
        rough =
          0.86 +
          (sd - 0.5) * 0.07 +
          (br - 0.5) * 0.05 * borderTrowel -
          (1 - centerDist) * 0.04 +
          jointMask * 0.07;
        if (rough < 0.78) rough = 0.78;
        else if (rough > 0.94) rough = 0.94;
      }

      height[idx] = hVal < 0 ? 0 : hVal > 1 ? 1 : hVal;

      albedo[p4] = (r + 0.5) | 0;
      albedo[p4 + 1] = (g + 0.5) | 0;
      albedo[p4 + 2] = (b + 0.5) | 0;
      albedo[p4 + 3] = 255;

      const rv = (rough * 255 + 0.5) | 0;
      roughRGBA[p4] = rv;
      roughRGBA[p4 + 1] = rv;
      roughRGBA[p4 + 2] = rv;
      roughRGBA[p4 + 3] = 255;
    }
  }

  const map = canvasToRepeatingTexture(rgbaToCanvas(albedo, size, size), true, 8);
  const normalMap = canvasToRepeatingTexture(
    heightFieldToNormalCanvas(height, size, size, 2.8),
    false,
    8,
  );
  const roughnessMap = canvasToRepeatingTexture(rgbaToCanvas(roughRGBA, size, size), false, 8);

  const result = { map, normalMap, roughnessMap };
  sidewalkCache.set(key, result);
  return result;
}

// --- 4. New England Park / Campus Lawn Turf PBR (512x512) ---

let grassCache = null;

/**
 * Cached 512x512 seamless New England park & campus lawn turf PBR texture set.
 * @returns {{ map: THREE.CanvasTexture|null, normalMap: THREE.CanvasTexture|null, roughnessMap: THREE.CanvasTexture|null }}
 */
export function getGrassPBR() {
  if (grassCache) return grassCache;
  if (!hasDOM) {
    grassCache = { map: null, normalMap: null, roughnessMap: null };
    return grassCache;
  }

  const size = 512;
  const mask = size - 1;
  const total = size * size;

  const macro = buildPeriodicFbm(
    size,
    [
      { freq: 4, weight: 0.50 },
      { freq: 8, weight: 0.30 },
      { freq: 16, weight: 0.20 },
    ],
    133719,
  );
  const clump = buildPeriodicFbm(
    size,
    [
      { freq: 16, weight: 0.45 },
      { freq: 32, weight: 0.55 },
    ],
    269311,
  );

  const rBuf = new Float32Array(total);
  const gBuf = new Float32Array(total);
  const bBuf = new Float32Array(total);
  const height = new Float32Array(total);
  const rough = new Float32Array(total);

  // Layer 1: Organic rich soil, moss & deep turf understory (no flat cartoony green!)
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const idx = row + x;
      const m = macro[idx];
      const cl = clump[idx];

      let hf = Math.imul(x, 374761393) + Math.imul(y, 668265263) + 751644113;
      hf = Math.imul(hf ^ (hf >>> 13), 1274126177);
      const f = ((hf ^ (hf >>> 16)) >>> 16) * 1.52587890625e-5;

      let soilMix = (0.46 - cl) * 1.9;
      if (soilMix < 0) soilMix = 0;
      else if (soilMix > 0.72) soilMix = 0.72;

      const gR = 46 + m * 24;
      const gG = 74 + m * 28;
      const gB = 31 + m * 10;
      rBuf[idx] = gR + (58 + f * 12 - gR) * soilMix + (f - 0.5) * 10;
      gBuf[idx] = gG + (52 + f * 10 - gG) * soilMix + (f - 0.5) * 12;
      bBuf[idx] = gB + (32 + f * 8 - gB) * soilMix + (f - 0.5) * 7;
      height[idx] = 0.16 + cl * 0.20 + (m - 0.5) * 0.08 + (f - 0.5) * 0.05;
      rough[idx] = 0.94 - cl * 0.03 + (f - 0.5) * 0.02;
    }
  }

  // Layer 2: ~18,000 seamless toroidally-wrapped organic grass blades (rotation-matrix stepping avoids inner trig!)
  const rng = mulberry32(887123);
  const passes = [
    {
      count: 6800,
      lenMin: 4,
      lenMax: 8,
      hBase: 0.28,
      hTip: 0.58,
      roughTip: 0.91,
      palette: [
        [38, 69, 29],
        [45, 78, 33],
        [56, 79, 36],
      ],
    },
    {
      count: 6800,
      lenMin: 4,
      lenMax: 9,
      hBase: 0.42,
      hTip: 0.78,
      roughTip: 0.88,
      palette: [
        [58, 92, 38],
        [70, 102, 43],
        [78, 100, 44],
        [52, 86, 40],
      ],
    },
    {
      count: 4600,
      lenMin: 3,
      lenMax: 7,
      hBase: 0.58,
      hTip: 0.94,
      roughTip: 0.85,
      palette: [
        [92, 118, 54],
        [104, 126, 60],
        [82, 112, 48],
        [118, 114, 68], // occasional natural warm straw/thatch wisp
      ],
    },
  ];

  const TAU = Math.PI * 2;
  for (let p = 0; p < passes.length; p++) {
    const pass = passes[p];
    const pal = pass.palette;
    const palCount = p === 2 ? 3 : pal.length;
    const lenSpan = pass.lenMax - pass.lenMin + 1;

    for (let i = 0; i < pass.count; i++) {
      let fx = rng() * size;
      let fy = rng() * size;
      const rootIdx = ((fy | 0) & mask) * size + ((fx | 0) & mask);
      const m = macro[rootIdx];
      const ang = m * TAU * 0.45 + (rng() - 0.5) * 4.4;
      const bend = (rng() - 0.5) * 0.24;
      const cb = Math.cos(bend);
      const sb = Math.sin(bend);
      let vx = Math.cos(ang) * 0.85;
      let vy = Math.sin(ang) * 0.85;
      const steps = pass.lenMin + ((rng() * lenSpan) | 0);
      const invSteps = steps > 1 ? 1 / (steps - 1) : 1;

      const col = p === 2 && rng() < 0.06 ? pal[3] : pal[(rng() * palCount) | 0];
      const shadeMod = 0.86 + m * 0.28 + (rng() - 0.5) * 0.14;
      const cR = col[0] * shadeMod;
      const cG = col[1] * shadeMod;
      const cB = col[2] * shadeMod;

      for (let s = 0; s < steps; s++) {
        const t = steps > 1 ? s * invSteps : 1;
        const px = (fx | 0) & mask;
        const py = (fy | 0) & mask;
        const idx = py * size + px;

        const bladeH = pass.hBase + (pass.hTip - pass.hBase) * t;
        if (bladeH >= height[idx] - 0.08) {
          const ao = 0.72 + 0.34 * t;
          const alpha = 0.62 + 0.30 * t;
          rBuf[idx] += (cR * ao - rBuf[idx]) * alpha;
          gBuf[idx] += (cG * ao - gBuf[idx]) * alpha;
          bBuf[idx] += (cB * ao - bBuf[idx]) * alpha;
          if (bladeH > height[idx]) height[idx] = bladeH;
          const targetRough = 0.95 + (pass.roughTip - 0.95) * t;
          rough[idx] += (targetRough - rough[idx]) * alpha;
        }

        fx += vx;
        fy += vy;
        const nvx = vx * cb - vy * sb;
        vy = vx * sb + vy * cb;
        vx = nvx;
      }
    }
  }

  // Subtle scattered wild clover flecks (small 3-leaf clusters wrapped seamlessly)
  for (let i = 0; i < 360; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const baseAng = rng() * TAU;
    const isBlossom = rng() < 0.09;
    for (let leaf = 0; leaf < 3; leaf++) {
      const a = baseAng + (leaf * TAU) / 3;
      const lx = ((cx + Math.cos(a) * 1.4) | 0) & mask;
      const ly = ((cy + Math.sin(a) * 1.4) | 0) & mask;
      const idx = ly * size + lx;
      if (isBlossom) {
        rBuf[idx] += (188 - rBuf[idx]) * 0.55;
        gBuf[idx] += (192 - gBuf[idx]) * 0.55;
        bBuf[idx] += (164 - bBuf[idx]) * 0.55;
      } else {
        rBuf[idx] += (58 - rBuf[idx]) * 0.62;
        gBuf[idx] += (106 - gBuf[idx]) * 0.62;
        bBuf[idx] += (48 - bBuf[idx]) * 0.62;
      }
      if (height[idx] < 0.94) height[idx] += 0.06;
      if (rough[idx] > 0.86) rough[idx] = 0.86;
    }
  }

  const albedo = new Uint8ClampedArray(total * 4);
  const roughRGBA = new Uint8ClampedArray(total * 4);
  for (let i = 0; i < total; i++) {
    const p4 = i << 2;
    albedo[p4] = (rBuf[i] + 0.5) | 0;
    albedo[p4 + 1] = (gBuf[i] + 0.5) | 0;
    albedo[p4 + 2] = (bBuf[i] + 0.5) | 0;
    albedo[p4 + 3] = 255;

    let rvVal = rough[i];
    if (rvVal < 0.84) rvVal = 0.84;
    else if (rvVal > 0.96) rvVal = 0.96;
    const rv = (rvVal * 255 + 0.5) | 0;
    roughRGBA[p4] = rv;
    roughRGBA[p4 + 1] = rv;
    roughRGBA[p4 + 2] = rv;
    roughRGBA[p4 + 3] = 255;
  }

  const map = canvasToRepeatingTexture(rgbaToCanvas(albedo, size, size), true, 8);
  const normalMap = canvasToRepeatingTexture(
    heightFieldToNormalCanvas(height, size, size, 2.8),
    false,
    8,
  );
  const roughnessMap = canvasToRepeatingTexture(rgbaToCanvas(roughRGBA, size, size), false, 8);

  grassCache = { map, normalMap, roughnessMap };
  return grassCache;
}

// --- 5. Seamless Animated Multi-Frequency Water Ripple Normal Map (256x256) ---

let waterNormalCache = null;

function generateWaterRippleNormalRGBA(size = 256) {
  const heights = new Float32Array(size * size);
  const TAU = Math.PI * 2;

  // Multi-frequency periodic wave harmonics with INTEGER (kx, ky) wave numbers
  // so the resulting height & normal field tiles 100% seamlessly in both X and Y!
  const harmonics = [
    // Gentle river swells
    { kx: 1, ky: 2, amp: 0.24, phase: 0.4 },
    { kx: 2, ky: -1, amp: 0.22, phase: 1.9 },
    { kx: -2, ky: 3, amp: 0.17, phase: 3.1 },
    { kx: 3, ky: 1, amp: 0.16, phase: 4.8 },
    // Medium wind-driven ripples
    { kx: 4, ky: -3, amp: 0.125, phase: 0.7 },
    { kx: -5, ky: 2, amp: 0.115, phase: 2.5 },
    { kx: 3, ky: 6, amp: 0.10, phase: 5.2 },
    { kx: 6, ky: -4, amp: 0.09, phase: 1.3 },
    { kx: -7, ky: -3, amp: 0.08, phase: 4.1 },
    { kx: 8, ky: 2, amp: 0.072, phase: 2.9 },
    // Fine sparkling capillary ripples
    { kx: 9, ky: -7, amp: 0.055, phase: 0.2 },
    { kx: -11, ky: 5, amp: 0.048, phase: 3.7 },
    { kx: 12, ky: 8, amp: 0.042, phase: 1.6 },
    { kx: -14, ky: -6, amp: 0.036, phase: 5.5 },
    { kx: 15, ky: -11, amp: 0.030, phase: 2.2 },
    { kx: -13, ky: 13, amp: 0.028, phase: 4.4 },
  ];

  // Separable trig lookup tables eliminate inner-loop Math.sin/Math.cos calls
  const sinX = new Float32Array(size);
  const cosX = new Float32Array(size);
  const sinY = new Float32Array(size);
  const cosY = new Float32Array(size);

  for (let h = 0; h < harmonics.length; h++) {
    const { kx, ky, amp, phase } = harmonics[h];
    const stepX = (TAU * kx) / size;
    const stepY = (TAU * ky) / size;
    for (let i = 0; i < size; i++) {
      const ax = i * stepX + phase;
      const ay = i * stepY;
      sinX[i] = Math.sin(ax);
      cosX[i] = Math.cos(ax);
      sinY[i] = Math.sin(ay);
      cosY[i] = Math.cos(ay);
    }
    const sharpAmp = amp * 0.16;
    for (let y = 0; y < size; y++) {
      const sy = sinY[y];
      const cy = cosY[y];
      const row = y * size;
      for (let x = 0; x < size; x++) {
        // sin(ax + ay) and cos(2*(ax + ay)) for natural sharp wave crests & wide troughs
        const s = sinX[x] * cy + cosX[x] * sy;
        const c = cosX[x] * cy - sinX[x] * sy;
        heights[row + x] += amp * s + sharpAmp * (c * c - s * s);
      }
    }
  }

  // Normalize heights to [0, 1] for consistent Scharr strength
  let minH = Infinity;
  let maxH = -Infinity;
  for (let i = 0; i < heights.length; i++) {
    const v = heights[i];
    if (v < minH) minH = v;
    if (v > maxH) maxH = v;
  }
  const invSpan = 1 / (maxH - minH || 1);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = (heights[i] - minH) * invSpan;
  }

  return heightFieldToNormalRGBA(heights, size, size, 3.0);
}

/**
 * Cached 256x256 seamless multi-frequency water ripple normal map.
 * Returns a THREE.CanvasTexture in the browser, or a valid THREE.DataTexture in Node.js.
 * @returns {THREE.CanvasTexture | THREE.DataTexture}
 */
export function getWaterNormalMap() {
  if (waterNormalCache) return waterNormalCache;
  const size = 256;
  const rgba = generateWaterRippleNormalRGBA(size);

  let tex;
  if (hasDOM) {
    tex = new T.CanvasTexture(rgbaToCanvas(rgba, size, size));
  } else {
    const bytes = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
    tex = new T.DataTexture(bytes, size, size, T.RGBAFormat, T.UnsignedByteType);
  }

  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.NoColorSpace;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;

  waterNormalCache = tex;
  return tex;
}

// --- 6. Enhanced 1024x512 Equirectangular Atmospheric Cambridge EnvMap Canvas ---

const ENV_PRESETS = {
  day: {
    skyStops: [
      [0.0, "#144894"],
      [0.18, "#2c6ec2"],
      [0.34, "#6ea8e0"],
      [0.445, "#c5dff0"],
      [0.495, "#f0ebe0"],
      [0.506, "#343942"],
      [0.62, "#242830"],
      [1.0, "#12151b"],
    ],
    rayleighGlow: "rgba(255, 244, 218, 0.30)",
    sunCore: "#ffffff",
    sunMid: "rgba(255, 246, 216, 0.92)",
    sunHalo: "rgba(255, 234, 188, 0.26)",
    sunX: 760,
    sunY: 110,
    sunRadius: 118,
    sunSharp: 1.0,
    cloudCount: 34,
    cloudLight: "rgba(255, 253, 248, 0.72)",
    cloudShadow: "rgba(138, 166, 198, 0.44)",
    cloudOpacity: 0.85,
    farSkyline: "#879bb0",
    bldgs: ["#6b574d", "#846858", "#596370", "#948474", "#78574c"],
    trim: "#c2b6a6",
    winLit: "#c9e2f8",
    winChance: 0.72,
    winGlow: false,
    trees: ["#2c4727", "#3a5a30", "#223b20"],
    lamps: false,
  },
  golden: {
    skyStops: [
      [0.0, "#152c5e"],
      [0.18, "#394d7d"],
      [0.33, "#9c5e4e"],
      [0.44, "#e3965b"],
      [0.495, "#f8cb86"],
      [0.506, "#322826"],
      [0.64, "#231c1b"],
      [1.0, "#120f11"],
    ],
    rayleighGlow: "rgba(255, 194, 110, 0.46)",
    sunCore: "#fff7e2",
    sunMid: "rgba(255, 198, 102, 0.96)",
    sunHalo: "rgba(255, 146, 68, 0.36)",
    sunX: 218,
    sunY: 186,
    sunRadius: 150,
    sunSharp: 0.95,
    cloudCount: 30,
    cloudLight: "rgba(255, 214, 152, 0.76)",
    cloudShadow: "rgba(116, 72, 74, 0.48)",
    cloudOpacity: 0.88,
    farSkyline: "#7c5c56",
    bldgs: ["#523b34", "#6e4c3e", "#3d3c49", "#7d5b49", "#5c3f38"],
    trim: "#a88166",
    winLit: "#ffd182",
    winChance: 0.62,
    winGlow: true,
    trees: ["#2c3a20", "#3e4824", "#212d1a"],
    lamps: false,
  },
  morning: {
    skyStops: [
      [0.0, "#1e529c"],
      [0.20, "#4e89cc"],
      [0.35, "#95c2e8"],
      [0.445, "#e0dfd4"],
      [0.495, "#f5dec0"],
      [0.506, "#363a42"],
      [0.64, "#272b32"],
      [1.0, "#14171d"],
    ],
    rayleighGlow: "rgba(255, 224, 172, 0.36)",
    sunCore: "#fffcf0",
    sunMid: "rgba(255, 228, 166, 0.92)",
    sunHalo: "rgba(255, 206, 138, 0.28)",
    sunX: 824,
    sunY: 152,
    sunRadius: 132,
    sunSharp: 0.92,
    cloudCount: 28,
    cloudLight: "rgba(255, 244, 226, 0.72)",
    cloudShadow: "rgba(154, 174, 198, 0.40)",
    cloudOpacity: 0.80,
    farSkyline: "#97a3b0",
    bldgs: ["#736055", "#8c7464", "#626d7a", "#9c8978", "#806256"],
    trim: "#cec0ae",
    winLit: "#ffebc4",
    winChance: 0.68,
    winGlow: false,
    trees: ["#314f2a", "#436434", "#284223"],
    lamps: false,
  },
  springAfterRain: {
    skyStops: [
      [0.0, "#295a96"],
      [0.18, "#5182b8"],
      [0.34, "#97b8d6"],
      [0.445, "#ccdbe4"],
      [0.495, "#e1e8eb"],
      [0.506, "#272e36"],
      [0.64, "#1d232a"],
      [1.0, "#101419"],
    ],
    rayleighGlow: "rgba(232, 242, 248, 0.32)",
    sunCore: "#ffffff",
    sunMid: "rgba(246, 238, 220, 0.86)",
    sunHalo: "rgba(218, 230, 242, 0.28)",
    sunX: 718,
    sunY: 128,
    sunRadius: 130,
    sunSharp: 0.82,
    cloudCount: 40,
    cloudLight: "rgba(246, 250, 254, 0.78)",
    cloudShadow: "rgba(104, 126, 152, 0.52)",
    cloudOpacity: 0.92,
    farSkyline: "#7c8b99",
    bldgs: ["#585458", "#706660", "#4a5662", "#7f7972", "#645652"],
    trim: "#a7a5a0",
    winLit: "#cfe0f0",
    winChance: 0.70,
    winGlow: false,
    trees: ["#244a26", "#335e30", "#1c3b20"],
    lamps: false,
  },
  blueHourEmber: {
    skyStops: [
      [0.0, "#060e24"],
      [0.18, "#102048"],
      [0.34, "#243b69"],
      [0.44, "#674b5b"],
      [0.495, "#b5694e"],
      [0.506, "#151a24"],
      [0.64, "#0f131c"],
      [1.0, "#080b11"],
    ],
    rayleighGlow: "rgba(242, 134, 82, 0.38)",
    sunCore: "#ffcf96",
    sunMid: "rgba(242, 150, 88, 0.78)",
    sunHalo: "rgba(214, 102, 66, 0.28)",
    sunX: 180,
    sunY: 222,
    sunRadius: 148,
    sunSharp: 0.55,
    cloudCount: 28,
    cloudLight: "rgba(216, 130, 98, 0.48)",
    cloudShadow: "rgba(22, 34, 62, 0.62)",
    cloudOpacity: 0.84,
    farSkyline: "#1d2538",
    bldgs: ["#1b202e", "#262838", "#161d2c", "#2d2938", "#222232"],
    trim: "#393d4e",
    winLit: "#ffcb6e",
    winChance: 0.46,
    winGlow: true,
    trees: ["#111c19", "#172620", "#0d1514"],
    lamps: true,
  },
  rain: {
    skyStops: [
      [0.0, "#121c2e"],
      [0.18, "#263348"],
      [0.34, "#46546a"],
      [0.445, "#677284"],
      [0.495, "#828b9b"],
      [0.506, "#1b2028"],
      [0.64, "#141820"],
      [1.0, "#0c0f15"],
    ],
    rayleighGlow: "rgba(176, 190, 210, 0.20)",
    sunCore: "#dce4f0",
    sunMid: "rgba(176, 190, 212, 0.42)",
    sunHalo: "rgba(148, 162, 184, 0.22)",
    sunX: 282,
    sunY: 168,
    sunRadius: 155,
    sunSharp: 0.25,
    cloudCount: 48,
    cloudLight: "rgba(146, 158, 176, 0.44)",
    cloudShadow: "rgba(42, 52, 68, 0.56)",
    cloudOpacity: 0.94,
    farSkyline: "#333c4a",
    bldgs: ["#252a33", "#313640", "#1f252e", "#3a3f48", "#2b2f38"],
    trim: "#4c525e",
    winLit: "#ffc978",
    winChance: 0.50,
    winGlow: true,
    trees: ["#18241d", "#202e24", "#121b16"],
    lamps: true,
  },
};

function drawWrappedRadial(ctx, w, cx, cy, r0, r1, stops) {
  for (const offset of [-w, 0, w]) {
    const x = cx + offset;
    if (x + r1 < 0 || x - r1 > w) continue;
    const g = ctx.createRadialGradient(x, cy, r0, x, cy, r1);
    for (let i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, cy, r1, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Create a 1024x512 equirectangular reflection probe canvas for PMREM generation.
 * Supports: "day", "golden", "morning", "springAfterRain", "blueHourEmber", "rain".
 * Returns null outside a DOM environment.
 *
 * @param {string} [lightId="day"]
 * @returns {HTMLCanvasElement | null}
 */
export function createEnhancedEnvMapCanvas(lightId = "day") {
  if (!hasDOM) return null;
  const W = 1024;
  const H = 512;
  const horizonY = 256;

  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const c = cv.getContext("2d");

  const p = ENV_PRESETS[lightId] || ENV_PRESETS.day;
  const rng = mulberry32(
    77123 + [...String(lightId)].reduce((acc, ch, i) => acc + ch.charCodeAt(0) * (i + 17), 0),
  );

  // 1. Atmospheric sky & earth hemisphere gradient
  const skyGrad = c.createLinearGradient(0, 0, 0, H);
  for (let i = 0; i < p.skyStops.length; i++) {
    skyGrad.addColorStop(p.skyStops[i][0], p.skyStops[i][1]);
  }
  c.fillStyle = skyGrad;
  c.fillRect(0, 0, W, H);

  // 2. Rayleigh horizontal horizon scatter band centered on solar azimuth
  c.save();
  c.beginPath();
  c.rect(0, 0, W, horizonY + 8);
  c.clip();
  for (const offset of [-W, 0, W]) {
    const sx = p.sunX + offset;
    c.save();
    c.translate(sx, horizonY - 6);
    c.scale(2.8, 0.52);
    const rg = c.createRadialGradient(0, 0, 8, 0, 0, 180);
    rg.addColorStop(0.0, p.rayleighGlow);
    rg.addColorStop(0.55, p.rayleighGlow.replace(/[\d.]+\)$/, "0.10)"));
    rg.addColorStop(1.0, "rgba(255,255,255,0)");
    c.fillStyle = rg;
    c.beginPath();
    c.arc(0, 0, 180, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  // 3. Soft volumetric multi-layered cloud bands across the upper hemisphere
  c.globalAlpha = p.cloudOpacity;
  for (let i = 0; i < p.cloudCount; i++) {
    const cx = rng() * W;
    const elev = Math.pow(rng(), 0.72);
    const cy = 28 + elev * 202;
    const widthScale = 44 + (1 - elev) * 76 + rng() * 58;
    const heightScale = (14 + (1 - elev) * 20) * (0.6 + rng() * 0.65);
    const puffs = 4 + Math.floor(rng() * 5);

    for (let j = 0; j < puffs; j++) {
      const px = cx + (j - (puffs - 1) * 0.5) * (widthScale * 0.34) + (rng() - 0.5) * 18;
      const py = cy + (rng() - 0.5) * heightScale * 0.55;
      const rx = widthScale * (0.36 + rng() * 0.36);
      const ry = heightScale * (0.45 + rng() * 0.45);

      for (const offset of [-W, 0, W]) {
        const wx = px + offset;
        if (wx + rx < -10 || wx - rx > W + 10) continue;

        // Soft cloud underside shadow
        c.save();
        c.translate(wx, py + ry * 0.24);
        c.scale(1, ry / rx);
        const sg = c.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
        sg.addColorStop(0, p.cloudShadow);
        sg.addColorStop(1, "rgba(0,0,0,0)");
        c.fillStyle = sg;
        c.beginPath();
        c.arc(0, 0, rx, 0, Math.PI * 2);
        c.fill();
        c.restore();

        // Sunlit volumetric cloud crown
        c.save();
        c.translate(wx, py - ry * 0.14);
        c.scale(1, (ry * 0.88) / rx);
        const lg = c.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx * 0.94);
        lg.addColorStop(0, p.cloudLight);
        lg.addColorStop(0.55, p.cloudLight.replace(/[\d.]+\)$/, "0.26)"));
        lg.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = lg;
        c.beginPath();
        c.arc(0, 0, rx * 0.94, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
    }
  }
  c.globalAlpha = 1.0;

  // 4. Crisp solar disc + atmospheric corona glow
  drawWrappedRadial(c, W, p.sunX, p.sunY, 2, p.sunRadius * 1.65, [
    [0.0, p.sunHalo],
    [0.5, p.sunHalo.replace(/[\d.]+\)$/, "0.08)")],
    [1.0, "rgba(255,255,255,0)"],
  ]);
  drawWrappedRadial(c, W, p.sunX, p.sunY, 1, p.sunRadius * 0.55, [
    [0.0, p.sunCore],
    [0.14 * p.sunSharp + 0.06, p.sunMid],
    [0.55, p.sunHalo],
    [1.0, "rgba(255,255,255,0)"],
  ]);
  c.restore();

  // 5. Distant Cambridge / Boston horizon skyline silhouette (atmospheric perspective)
  c.fillStyle = p.farSkyline;
  c.globalAlpha = 0.55;
  let fx = 0;
  let fIdx = 0;
  while (fx < W) {
    const fw = 22 + ((fIdx * 29) % 44);
    const fh = 18 + ((fIdx * 41) % 62);
    c.fillRect(fx, horizonY - fh, fw - 1, fh + 2);
    if (fIdx % 7 === 2) {
      c.beginPath();
      c.arc(fx + fw * 0.5, horizonY - fh, fw * 0.34, Math.PI, 0);
      c.fill();
      c.fillRect(fx + fw * 0.5 - 2, horizonY - fh - fw * 0.55, 4, fw * 0.28);
    } else if (fIdx % 9 === 5) {
      c.beginPath();
      c.moveTo(fx + fw * 0.2, horizonY - fh);
      c.lineTo(fx + fw * 0.5, horizonY - fh - 26);
      c.lineTo(fx + fw * 0.8, horizonY - fh);
      c.fill();
    }
    fx += fw;
    fIdx++;
  }
  c.globalAlpha = 1.0;

  // 6. Near Cambridge brick, limestone & brownstone skyline with windows
  let bx = 0;
  let bIdx = 0;
  while (bx < W) {
    const bw = 28 + ((bIdx * 37) % 52);
    const bh = 24 + ((bIdx * 53) % 66);
    const topY = horizonY - bh;
    const bCol = p.bldgs[bIdx % p.bldgs.length];

    c.fillStyle = bCol;
    c.fillRect(bx, topY, bw - 2, bh + 4);

    if (bIdx % 4 === 1) {
      c.beginPath();
      c.moveTo(bx - 1, topY);
      c.lineTo(bx + (bw - 2) * 0.5, topY - 12);
      c.lineTo(bx + bw - 1, topY);
      c.fill();
    } else {
      c.fillStyle = p.trim;
      c.fillRect(bx, topY, bw - 2, 3);
    }

    for (let wy = topY + 7; wy < horizonY - 12; wy += 9) {
      for (let wx = bx + 4; wx < bx + bw - 8; wx += 8) {
        const hVal = hash2D(wx, wy, 907 + bIdx);
        if (hVal < p.winChance) {
          c.fillStyle = p.winLit;
          c.globalAlpha = p.winGlow ? 0.55 + (hVal / p.winChance) * 0.45 : 0.65;
          c.fillRect(wx, wy, 4, 5);
        }
      }
    }
    c.globalAlpha = 1.0;

    bx += bw;
    bIdx++;
  }

  // 7. Leafy Cambridge elm/maple tree canopy band along horizon base
  const treeRng = mulberry32(60413);
  for (let i = 0; i < 92; i++) {
    const tx = treeRng() * W;
    const tr = 9 + treeRng() * 15;
    const ty = horizonY - tr * 0.35 + (treeRng() - 0.5) * 6;
    c.fillStyle = p.trees[i % p.trees.length];
    for (const offset of [-W, 0, W]) {
      const wx = tx + offset;
      if (wx + tr < 0 || wx - tr > W) continue;
      c.beginPath();
      c.arc(wx, ty, tr, 0, Math.PI * 2);
      c.fill();
    }
  }

  // Warm streetlamp glints along the lower horizon at dusk/rain
  if (p.lamps) {
    for (let lx = 24; lx < W; lx += 64) {
      drawWrappedRadial(c, W, lx + ((lx * 7) % 19), horizonY - 3, 1, 14, [
        [0.0, "rgba(255, 232, 168, 0.95)"],
        [0.35, "rgba(255, 188, 98, 0.45)"],
        [1.0, "rgba(255, 160, 60, 0)"],
      ]);
    }
  }

  // 8. Grounded lower-hemisphere asphalt/earth reflection sheen
  const groundFade = c.createLinearGradient(0, horizonY, 0, H);
  groundFade.addColorStop(0.0, "rgba(255, 255, 255, 0.08)");
  groundFade.addColorStop(0.14, "rgba(0, 0, 0, 0.16)");
  groundFade.addColorStop(1.0, "rgba(0, 0, 0, 0.42)");
  c.fillStyle = groundFade;
  c.fillRect(0, horizonY, W, H - horizonY);

  return cv;
}
