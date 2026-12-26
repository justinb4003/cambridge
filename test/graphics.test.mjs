import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  heightFieldToNormalRGBA,
  heightFieldToNormalCanvas,
  getAsphaltPBR,
  getSidewalkPBR,
  getGrassPBR,
  getWaterNormalMap,
  createEnhancedEnvMapCanvas,
} from "../src/graphics/pbrTextures.js";

function decodeNormal(rgba, idx) {
  const p = idx * 4;
  return [
    (rgba[p] / 255) * 2 - 1,
    (rgba[p + 1] / 255) * 2 - 1,
    (rgba[p + 2] / 255) * 2 - 1,
  ];
}

test("heightFieldToNormalRGBA: flat heightfield produces (128, 128, 255, 255) everywhere", () => {
  const w = 16;
  const h = 16;
  const flat = new Float32Array(w * h).fill(0.5);
  const rgba = heightFieldToNormalRGBA(flat, w, h, 2.6);

  assert.ok(rgba instanceof Uint8ClampedArray);
  assert.equal(rgba.length, w * h * 4);

  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    assert.equal(rgba[p], 128, `Expected R=128 at pixel ${i}`);
    assert.equal(rgba[p + 1], 128, `Expected G=128 at pixel ${i}`);
    assert.equal(rgba[p + 2], 255, `Expected B=255 at pixel ${i}`);
    assert.equal(rgba[p + 3], 255, `Expected A=255 at pixel ${i}`);
  }
});

test("heightFieldToNormalRGBA: produces unit-length normals and expected X/Y tilts on sloped heightfields", () => {
  const w = 32;
  const h = 32;
  const TAU = Math.PI * 2;

  // Periodic X-wave: h(x, y) = 0.5 + 0.5 * sin(2π x / w)
  // At x = 0: dh/dx > 0 -> normal tilts -X (nx < 0, R < 128), ny ≈ 0 (G = 128)
  // At x = w/2: dh/dx < 0 -> normal tilts +X (nx > 0, R > 128), ny ≈ 0 (G = 128)
  const xWave = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      xWave[y * w + x] = 0.5 + 0.5 * Math.sin((TAU * x) / w);
    }
  }
  const xRgba = heightFieldToNormalRGBA(xWave, w, h, 4.0);

  for (let i = 0; i < w * h; i++) {
    const [nx, ny, nz] = decodeNormal(xRgba, i);
    const len = Math.hypot(nx, ny, nz);
    assert.ok(Math.abs(len - 1.0) < 0.025, `Normal at ${i} should be unit length (got ${len})`);
    assert.ok(nz > 0, `Normal Z should point outward (got ${nz})`);
  }

  const riseIdx = 8 * w + 0; // rising along +X
  assert.ok(xRgba[riseIdx * 4] < 100, `Rising +X slope should tilt normal left (R=${xRgba[riseIdx * 4]})`);
  assert.equal(xRgba[riseIdx * 4 + 1], 128, "Pure X-wave should have neutral Y normal");

  const fallIdx = 8 * w + w / 2; // falling along +X
  assert.ok(xRgba[fallIdx * 4] > 156, `Falling +X slope should tilt normal right (R=${xRgba[fallIdx * 4]})`);
  assert.equal(xRgba[fallIdx * 4 + 1], 128, "Pure X-wave should have neutral Y normal");

  // Periodic Y-wave: h(x, y) = 0.5 + 0.5 * sin(2π y / h)
  // At y = 0: dh/dy > 0 -> OpenGL +V normal tilts +Y (ny > 0, G > 128), nx ≈ 0 (R = 128)
  // At y = h/2: dh/dy < 0 -> normal tilts -Y (ny < 0, G < 128)
  const yWave = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = 0.5 + 0.5 * Math.sin((TAU * y) / h);
    for (let x = 0; x < w; x++) yWave[y * w + x] = v;
  }
  const yRgba = heightFieldToNormalRGBA(yWave, w, h, 4.0);

  const yRiseIdx = 0 * w + 8;
  assert.equal(yRgba[yRiseIdx * 4], 128, "Pure Y-wave should have neutral X normal");
  assert.ok(yRgba[yRiseIdx * 4 + 1] > 156, `Rising +Y slope should tilt normal +Y (G=${yRgba[yRiseIdx * 4 + 1]})`);

  const yFallIdx = (h / 2) * w + 8;
  assert.equal(yRgba[yFallIdx * 4], 128, "Pure Y-wave should have neutral X normal");
  assert.ok(yRgba[yFallIdx * 4 + 1] < 100, `Falling +Y slope should tilt normal -Y (G=${yRgba[yFallIdx * 4 + 1]})`);
});

test("heightFieldToNormalRGBA: wraps seamlessly across both X and Y edges", () => {
  const w = 64;
  const h = 64;
  const TAU = Math.PI * 2;
  const field = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      field[y * w + x] =
        0.5 +
        0.25 * Math.sin((TAU * (2 * x + y)) / w) +
        0.25 * Math.cos((TAU * (x - 3 * y)) / h);
    }
  }
  const rgba = heightFieldToNormalRGBA(field, w, h, 3.0);

  // Measure interior max adjacent delta vs seam (edge w-1 <-> 0 and h-1 <-> 0) delta
  let maxInteriorDelta = 0;
  let maxSeamXDelta = 0;
  let maxSeamYDelta = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const pRight = (y * w + ((x + 1) % w)) * 4;
      const pDown = (((y + 1) % h) * w + x) * 4;
      const dx = Math.max(Math.abs(rgba[p] - rgba[pRight]), Math.abs(rgba[p + 1] - rgba[pRight + 1]));
      const dy = Math.max(Math.abs(rgba[p] - rgba[pDown]), Math.abs(rgba[p + 1] - rgba[pDown + 1]));
      if (x === w - 1) maxSeamXDelta = Math.max(maxSeamXDelta, dx);
      else maxInteriorDelta = Math.max(maxInteriorDelta, dx);
      if (y === h - 1) maxSeamYDelta = Math.max(maxSeamYDelta, dy);
      else maxInteriorDelta = Math.max(maxInteriorDelta, dy);
    }
  }

  assert.ok(
    maxSeamXDelta <= maxInteriorDelta + 1,
    `X seam delta (${maxSeamXDelta}) should match smooth interior delta (${maxInteriorDelta})`,
  );
  assert.ok(
    maxSeamYDelta <= maxInteriorDelta + 1,
    `Y seam delta (${maxSeamYDelta}) should match smooth interior delta (${maxInteriorDelta})`,
  );
});

test("DOM-guarded PBR generators execute cleanly in Node without throwing and cache results", () => {
  const flat = new Float32Array(16).fill(0.5);
  assert.equal(heightFieldToNormalCanvas(flat, 4, 4), null);

  const asphaltDry = getAsphaltPBR(false);
  const asphaltWet = getAsphaltPBR(true);
  assert.deepEqual(asphaltDry, { map: null, normalMap: null, roughnessMap: null });
  assert.deepEqual(asphaltWet, { map: null, normalMap: null, roughnessMap: null });
  assert.equal(getAsphaltPBR(false), asphaltDry, "Dry asphalt PBR should be cached");
  assert.equal(getAsphaltPBR(true), asphaltWet, "Wet asphalt PBR should be cached");
  assert.notEqual(asphaltDry, asphaltWet, "Dry and wet asphalt cache entries should be distinct");

  const walkDry = getSidewalkPBR(false);
  const walkWet = getSidewalkPBR(true);
  assert.deepEqual(walkDry, { map: null, normalMap: null, roughnessMap: null });
  assert.deepEqual(walkWet, { map: null, normalMap: null, roughnessMap: null });
  assert.equal(getSidewalkPBR(false), walkDry, "Dry sidewalk PBR should be cached");
  assert.equal(getSidewalkPBR(true), walkWet, "Wet sidewalk PBR should be cached");
  assert.notEqual(walkDry, walkWet, "Dry and wet sidewalk cache entries should be distinct");

  const grass = getGrassPBR();
  assert.deepEqual(grass, { map: null, normalMap: null, roughnessMap: null });
  assert.equal(getGrassPBR(), grass, "Grass PBR should be cached");

  for (const mode of ["day", "golden", "morning", "springAfterRain", "blueHourEmber", "rain", "unknown"]) {
    assert.equal(createEnhancedEnvMapCanvas(mode), null);
  }
});

test("getWaterNormalMap returns a cached, seamless 256x256 DataTexture with unit-length ripple normals in Node", () => {
  const tex = getWaterNormalMap();
  assert.equal(getWaterNormalMap(), tex, "Water normal map should be cached");
  assert.ok(tex instanceof T.DataTexture, "Without a DOM, getWaterNormalMap should return a THREE.DataTexture");
  assert.equal(tex.wrapS, T.RepeatWrapping);
  assert.equal(tex.wrapT, T.RepeatWrapping);
  assert.equal(tex.image.width, 256);
  assert.equal(tex.image.height, 256);

  const data = tex.image.data;
  assert.equal(data.length, 256 * 256 * 4);

  let minR = 255;
  let maxR = 0;
  let minG = 255;
  let maxG = 0;
  for (let i = 0; i < 256 * 256; i++) {
    const p = i * 4;
    if (data[p] < minR) minR = data[p];
    if (data[p] > maxR) maxR = data[p];
    if (data[p + 1] < minG) minG = data[p + 1];
    if (data[p + 1] > maxG) maxG = data[p + 1];

    const [nx, ny, nz] = decodeNormal(data, i);
    const len = Math.hypot(nx, ny, nz);
    assert.ok(Math.abs(len - 1.0) < 0.025, `Water normal ${i} must be unit-length (got ${len})`);
    assert.ok(nz > 0.2, `Water normal ${i} must face upward (nz=${nz})`);
    assert.equal(data[p + 3], 255);
  }

  assert.ok(maxR - minR > 40, `Water ripples should have rich X normal variation (span=${maxR - minR})`);
  assert.ok(maxG - minG > 40, `Water ripples should have rich Y normal variation (span=${maxG - minG})`);

  // Verify seamless wrapping across left/right and top/bottom borders
  let maxSeamX = 0;
  let maxSeamY = 0;
  let maxInterior = 0;
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const p = (y * 256 + x) * 4;
      const pr = (y * 256 + ((x + 1) & 255)) * 4;
      const pd = (((y + 1) & 255) * 256 + x) * 4;
      const dx = Math.max(Math.abs(data[p] - data[pr]), Math.abs(data[p + 1] - data[pr + 1]));
      const dy = Math.max(Math.abs(data[p] - data[pd]), Math.abs(data[p + 1] - data[pd + 1]));
      if (x === 255) maxSeamX = Math.max(maxSeamX, dx);
      else maxInterior = Math.max(maxInterior, dx);
      if (y === 255) maxSeamY = Math.max(maxSeamY, dy);
      else maxInterior = Math.max(maxInterior, dy);
    }
  }
  assert.ok(maxSeamX <= maxInterior + 2, `Water X seam (${maxSeamX}) should match interior (${maxInterior})`);
  assert.ok(maxSeamY <= maxInterior + 2, `Water Y seam (${maxSeamY}) should match interior (${maxInterior})`);
});
