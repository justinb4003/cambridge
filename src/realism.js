// Photorealism Material Upgrader & Mapped Cambridge Streetlamps.
// Upgrades Open Cambridge's flat MeshLambertMaterial buildings, roofs, facades, and roads
// into full PBR MeshStandardMaterials with:
// - Generated Sobel normal maps (gives brick mortar, clapboards, stone & shingles real 3D relief!)
// - Smart glass-detecting roughness maps (glossy sky-reflecting windows vs matte masonry!)
// - Warm night-time emissive apartment/shop windows at dusk & night
// - Richer weathered asphalt & deeper natural New England contrast
// - Glowing streetlamps placed at Open Cambridge's real mapped `streets.lights` locations
import * as T from "three";
import earcut from "earcut";
import { createLightHaloSprite } from "./vehicles/textures.js";
import {
  heightFieldToNormalRGBA,
  getAsphaltPBR,
  getSidewalkPBR,
  getGrassPBR,
  getWaterNormalMap,
} from "./graphics/pbrTextures.js";

const hasDOM = typeof document !== "undefined";
const pbrCache = new WeakMap();
const nightEmissiveMats = new Set();

// Derive a crisp 3x3 Scharr tangent-space normal map, smart glass-detecting roughness & metalness maps,
// and warm gradient night-window emissive map at full facade resolution (up to 512px!).
function derivePBRMaps(sourceTex, isFacade = false) {
  if (!hasDOM || !sourceTex?.image) return {};
  const img = sourceTex.image;
  const w = Math.min(isFacade ? 384 : 512, img.width || 0);
  const h = Math.min(512, img.height || 0);
  if (w < 8 || h < 8) return {};

  let src = null;
  if (sourceTex.isDataTexture && img.data && img.width && img.height) {
    // Handle THREE.DataTexture (used by Open Cambridge Widener Library & MIT Stata Center!)
    const raw = img.data;
    const sw = img.width;
    const sh = img.height;
    const channels = Math.max(3, Math.round(raw.length / (sw * sh)));
    src = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(sh - 1, Math.floor((y * sh) / h));
      for (let x = 0; x < w; x++) {
        const sx = Math.min(sw - 1, Math.floor((x * sw) / w));
        const sp = (sy * sw + sx) * channels;
        const dp = (y * w + x) * 4;
        src[dp] = raw[sp] ?? 180;
        src[dp + 1] = raw[sp + 1] ?? 180;
        src[dp + 2] = raw[sp + 2] ?? 180;
        src[dp + 3] = 255;
      }
    }
  } else {
    try {
      const work = document.createElement("canvas");
      work.width = w;
      work.height = h;
      const ctx = work.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      src = ctx.getImageData(0, 0, w, h).data;
    } catch {
      return {};
    }
  }

  // Height field from perceptual luminance (slightly recessed for glass panes to create window reveal depth!)
  const lum = new Float32Array(w * h);
  const glassMask = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    const r = src[p], g = src[p + 1], b = src[p + 2];
    const l = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const isGlass = isFacade && l < 0.35 && b >= r - 6 && Math.abs(r - g) < 30;
    glassMask[i] = isGlass ? 1 : 0;
    lum[i] = isGlass ? l * 0.45 : l;
  }

  // Crisp 3x3 Scharr normal map (sharper rotational symmetry on brick mortar, clapboards & window lintels!)
  const normRGBA = heightFieldToNormalRGBA(lum, w, h, isFacade ? 3.2 : 3.4);
  const normCanvas = document.createElement("canvas");
  normCanvas.width = w;
  normCanvas.height = h;
  const nCtx = normCanvas.getContext("2d");
  const nData = nCtx.createImageData(w, h);
  nData.data.set(normRGBA);

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext("2d");
  const rData = rCtx.createImageData(w, h);

  let metalCanvas = null;
  let mCtx = null;
  let mData = null;
  let emCanvas = null;
  let eCtx = null;
  let eData = null;
  if (isFacade) {
    metalCanvas = document.createElement("canvas");
    metalCanvas.width = w;
    metalCanvas.height = h;
    mCtx = metalCanvas.getContext("2d");
    mData = mCtx.createImageData(w, h);

    emCanvas = document.createElement("canvas");
    emCanvas.width = w;
    emCanvas.height = h;
    eCtx = emCanvas.getContext("2d");
    eData = eCtx.createImageData(w, h);
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p4 = idx * 4;
      const isGlass = glassMask[idx] === 1;
      const l = lum[idx];

      // Flatten interior normal slightly inside window glass while keeping strong recessed mullions/frames
      if (isGlass) {
        nData.data[p4] = Math.round((nData.data[p4] - 128) * 0.2 + 128);
        nData.data[p4 + 1] = Math.round((nData.data[p4 + 1] - 128) * 0.2 + 128);
      }

      // Roughness: crisp glossy glass (~0.08), tactile rough masonry/shingles (~0.76..0.95)
      const roughVal = isGlass ? 20 : Math.round(194 + (1 - l) * 48);
      rData.data[p4] = roughVal;
      rData.data[p4 + 1] = roughVal;
      rData.data[p4 + 2] = roughVal;
      rData.data[p4 + 3] = 255;

      if (mData) {
        // Subtle Fresnel-like sky reflection boost on glass panes, 0 on brick/clapboard
        const mv = isGlass ? 102 : 0;
        mData.data[p4] = mv;
        mData.data[p4 + 1] = mv;
        mData.data[p4 + 2] = mv;
        mData.data[p4 + 3] = 255;
      }

      // Warm inhabited apartment/campus windows with vertical interior ceiling-lamp falloff!
      if (eData) {
        if (isGlass) {
          const cellX = Math.floor(x / 24);
          const cellY = Math.floor(y / 32);
          const cellHash = ((cellX * 37 + cellY * 73) >>> 0) % 10;
          const lit = cellHash < 4;
          const localV = (y % 32) / 32; // 0 = top of window (warmer ceiling light), 1 = sill
          const roomGrad = 1.05 - localV * 0.42;
          const warmth = (cellHash === 0 ? 1.0 : cellHash === 1 ? 0.78 : 0.52) * roomGrad;
          eData.data[p4] = lit ? Math.min(255, Math.round(255 * warmth)) : 0;
          eData.data[p4 + 1] = lit ? Math.min(255, Math.round(198 * warmth)) : 0;
          eData.data[p4 + 2] = lit ? Math.min(255, Math.round(118 * warmth)) : 0;
          eData.data[p4 + 3] = 255;
        } else {
          eData.data[p4] = 0;
          eData.data[p4 + 1] = 0;
          eData.data[p4 + 2] = 0;
          eData.data[p4 + 3] = 255;
        }
      }
    }
  }

  nCtx.putImageData(nData, 0, 0);
  rCtx.putImageData(rData, 0, 0);

  const cfgTex = (cv, srgb = false) => {
    const t = new T.CanvasTexture(cv);
    t.wrapS = sourceTex.wrapS;
    t.wrapT = sourceTex.wrapT;
    t.repeat.copy(sourceTex.repeat);
    t.anisotropy = 4;
    if (srgb) t.colorSpace = T.SRGBColorSpace;
    return t;
  };

  const normalMap = cfgTex(normCanvas, false);
  const roughnessMap = cfgTex(roughCanvas, false);
  let metalnessMap = null;
  if (metalCanvas && mCtx && mData) {
    mCtx.putImageData(mData, 0, 0);
    metalnessMap = cfgTex(metalCanvas, false);
  }
  let emissiveMap = null;
  if (emCanvas && eCtx && eData) {
    eCtx.putImageData(eData, 0, 0);
    emissiveMap = cfgTex(emCanvas, true);
  }
  return { normalMap, roughnessMap, metalnessMap, emissiveMap };
}

function toPBRMaterial(mat, isNight) {
  if (!mat || !mat.isMeshLambertMaterial) return mat;
  // Preserve Open Cambridge's bespoke GLSL shaders (District masonry, Mass Ave storefronts,
  // illustrated 3D parallax room interiors, sky-reflecting glass & Memorial waterfront!)
  if (
    mat.customProgramCacheKey !== T.Material.prototype.customProgramCacheKey ||
    mat.onBeforeCompile !== T.Material.prototype.onBeforeCompile ||
    mat.defines?.DISTRICT_WALL ||
    mat.userData?.reflective
  ) {
    return mat;
  }
  if (pbrCache.has(mat)) {
    const cached = pbrCache.get(mat);
    if (cached.userData.isFacadeNight) {
      cached.emissiveIntensity = isNight ? 1.25 : 0.0;
    }
    return cached;
  }

  // Detect facade textures (384x512 repeating building wall/window sheets)
  const img = mat.map?.image;
  const isFacade = Boolean(img && img.width === 384 && img.height === 512);
  const derived = mat.map ? derivePBRMaps(mat.map, isFacade) : {};

  // Slightly deepen chalky/pastel albedos so buildings feel solid & photographic under ACES
  const baseColor = mat.color ? mat.color.clone().multiplyScalar(isFacade ? 0.85 : 0.84) : new T.Color(0xd8d8d8);

  const pbr = new T.MeshStandardMaterial({
    color: baseColor,
    map: mat.map || null,
    normalMap: derived.normalMap || null,
    normalScale: new T.Vector2(isFacade ? 0.95 : 0.82, isFacade ? 0.95 : 0.82),
    roughnessMap: derived.roughnessMap || null,
    roughness: derived.roughnessMap ? 1.0 : 0.86,
    metalnessMap: derived.metalnessMap || null,
    metalness: derived.metalnessMap ? 1.0 : isFacade ? 0.06 : 0.03,
    envMapIntensity: isFacade ? 1.25 : 0.62,
    vertexColors: Boolean(mat.vertexColors),
    side: mat.side,
    transparent: Boolean(mat.transparent),
    opacity: mat.opacity,
    alphaTest: mat.alphaTest,
    depthWrite: mat.depthWrite,
  });

  if (derived.emissiveMap) {
    pbr.emissive = new T.Color(0xffd28e);
    pbr.emissiveMap = derived.emissiveMap;
    pbr.emissiveIntensity = isNight ? 1.25 : 0.0;
    pbr.userData.isFacadeNight = true;
    nightEmissiveMats.add(pbr);
  }
  pbr.userData.shared = true;
  pbrCache.set(mat, pbr);
  return pbr;
}

// Upgrade all building, roof, porch, fence, and foliage-trunk meshes in a streamed city group to full PBR
export function upgradeCityGroupToPBR(group, isNight = false) {
  if (!group) return;
  group.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    // Skip alpha-tested tree canopy cards (they use custom backlit foliage shader)
    if (obj.material.alphaTest > 0.1 || obj.material.isShaderMaterial) return;
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((m) => toPBRMaterial(m, isNight));
    } else if (obj.material.isMeshLambertMaterial) {
      obj.material = toPBRMaterial(obj.material, isNight);
    }
    obj.castShadow = true;
    obj.receiveShadow = true;
  });
}

export function setNightWindowsIntensity(isNight) {
  for (const mat of nightEmissiveMats) {
    mat.emissiveIntensity = isNight ? 1.2 : 0.0;
  }
}

// Upgrade Open Cambridge roads, sidewalks, and grass with rich 512x512 procedural PBR maps
// (weathered asphalt + cracks + wet puddles, concrete sidewalk slabs + joints, lush New England park turf!)
export function enrichRoadMaterials(surfaces, lightId) {
  const isRain = lightId === "rain";
  const isDusk = lightId === "blueHourEmber" || isRain;
  const isWet = isRain || lightId === "springAfterRain";

  if (surfaces?.mats?.pave?.mat) {
    const m = surfaces.mats.pave.mat;
    const pbr = getAsphaltPBR(isWet);
    if (pbr.map) {
      m.map = pbr.map;
      m.normalMap = pbr.normalMap;
      m.normalScale = new T.Vector2(isWet ? 0.62 : 0.92, isWet ? 0.62 : 0.92);
      m.roughnessMap = pbr.roughnessMap;
      m.roughness = 1.0;
      m.color.setHex(isRain ? 0xb8c0cc : isDusk ? 0xcad0da : 0xe4e7ec);
    } else {
      m.color.setHex(isWet ? 0x5c626c : 0x767c85);
      m.roughness = isRain ? 0.2 : 0.8;
    }
    m.metalness = isRain ? 0.16 : isDusk ? 0.08 : 0.02;
    m.envMapIntensity = isRain ? 1.95 : isWet ? 1.45 : isDusk ? 1.25 : 0.8;
    m.needsUpdate = true;
  }

  if (surfaces?.mats?.walk?.mat) {
    const m = surfaces.mats.walk.mat;
    const pbr = getSidewalkPBR(isWet);
    if (pbr.map) {
      // 4x4 slabs per tile on 5-ft UV grid -> repeat 0.25 makes each slab an exact 5x5 ft concrete panel!
      pbr.map.repeat.set(0.25, 0.25);
      if (pbr.normalMap) pbr.normalMap.repeat.set(0.25, 0.25);
      if (pbr.roughnessMap) pbr.roughnessMap.repeat.set(0.25, 0.25);
      m.map = pbr.map;
      m.normalMap = pbr.normalMap;
      m.normalScale = new T.Vector2(0.85, 0.85);
      m.roughnessMap = pbr.roughnessMap;
      m.roughness = 1.0;
      m.color.setHex(isWet ? 0xd2cec6 : 0xebe7df);
    } else {
      m.color.setHex(isWet ? 0xb8b2a7 : 0xd4cfc4);
      m.roughness = isRain ? 0.3 : 0.86;
    }
    m.envMapIntensity = isRain ? 1.35 : 0.65;
    m.needsUpdate = true;
  }

  if (surfaces?.mats?.grass?.mat) {
    const oldGrass = surfaces.mats.grass.mat;
    const gPbr = getGrassPBR();
    if (gPbr.map) {
      gPbr.map.repeat.set(0.5, 0.5);
      if (gPbr.normalMap) gPbr.normalMap.repeat.set(0.5, 0.5);
      if (gPbr.roughnessMap) gPbr.roughnessMap.repeat.set(0.5, 0.5);
      // Upgrade Lambert grass to full PBR MeshStandardMaterial with Scharr normal relief!
      if (!oldGrass.isMeshStandardMaterial) {
        const std = new T.MeshStandardMaterial({
          color: 0xd8e0ce,
          map: gPbr.map,
          normalMap: gPbr.normalMap,
          normalScale: new T.Vector2(0.9, 0.9),
          roughnessMap: gPbr.roughnessMap,
          roughness: 1.0,
          metalness: 0.0,
          aoMap: oldGrass.aoMap || null,
          vertexColors: true,
          side: T.DoubleSide,
          envMapIntensity: 0.45,
        });
        std.userData.shared = true;
        surfaces.mats.grass.mat = std;
      } else {
        oldGrass.map = gPbr.map;
        oldGrass.normalMap = gPbr.normalMap;
        oldGrass.roughnessMap = gPbr.roughnessMap;
        oldGrass.color.setHex(isDusk ? 0xaab49e : 0xd8e0ce);
        oldGrass.needsUpdate = true;
      }
    } else {
      oldGrass.color.setHex(0xb8c4a6);
    }
  }

  // Also sync wet/dry env reflection intensity on cloned neighborhood paving materials if active
  if (surfaces?.neighborhood?.pave?.mat) {
    const nm = surfaces.neighborhood.pave.mat;
    nm.metalness = isRain ? 0.16 : isDusk ? 0.08 : 0.02;
    nm.envMapIntensity = isRain ? 1.9 : isWet ? 1.4 : isDusk ? 1.2 : 0.8;
    nm.needsUpdate = true;
  }
}

// Animated Reflective PBR Water Overlay for Charles River, Fresh Pond & Cambridge Ponds!
let sharedWaterMat = null;
const waterTriCache = new WeakMap();

export function createReflectiveWater(parent, waterPolys, cx, cy, radius = 740) {
  if (!waterPolys || !waterPolys.length || !parent) return null;

  if (!sharedWaterMat) {
    const norm = getWaterNormalMap();
    if (norm) {
      norm.wrapS = T.RepeatWrapping;
      norm.wrapT = T.RepeatWrapping;
      norm.repeat.set(1, 1);
    }
    sharedWaterMat = new T.MeshStandardMaterial({
      color: 0x26526a,
      normalMap: norm || null,
      normalScale: new T.Vector2(0.68, 0.68),
      roughness: 0.08,
      metalness: 0.22,
      envMapIntensity: 1.85,
      side: T.DoubleSide,
    });
    sharedWaterMat.userData.shared = true;
  }

  const positions = [];
  const uvs = [];
  const indices = [];
  const r2 = radius * radius;

  for (let p = 0; p < waterPolys.length; p++) {
    const poly = waterPolys[p];
    if (!poly || !poly[0] || poly[0].length < 6) continue;
    const outer = poly[0];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < outer.length; i += 2) {
      const wx = outer[i] * 0.1, wy = outer[i + 1] * 0.1;
      if (wx < x0) x0 = wx; if (wx > x1) x1 = wx;
      if (wy < y0) y0 = wy; if (wy > y1) y1 = wy;
    }
    const dx = Math.max(0, x0 - cx, cx - x1);
    const dy = Math.max(0, y0 - cy, cy - y1);
    if (dx * dx + dy * dy > r2) continue;

    let triIdx = waterTriCache.get(poly);
    if (!triIdx) {
      const flat = [];
      const holes = [];
      for (const ring of poly) {
        if (flat.length) holes.push(flat.length / 2);
        for (let i = 0; i < ring.length; i++) flat.push(ring[i]);
      }
      triIdx = earcut(flat, holes, 2);
      waterTriCache.set(poly, triIdx);
    }

    const base = positions.length / 3;
    for (const ring of poly) {
      for (let i = 0; i < ring.length; i += 2) {
        const wx = ring[i] * 0.1;
        const wy = ring[i + 1] * 0.1;
        positions.push(wx, -0.04, -wy);
        uvs.push(wx / 28, wy / 28);
      }
    }
    for (let i = 0; i < triIdx.length; i++) indices.push(base + triIdx[i]);
  }

  if (!indices.length) return null;
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new T.Mesh(geo, sharedWaterMat);
  mesh.name = "ReflectiveCambridgeWater";
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function updateWaterAnimation(dt) {
  if (sharedWaterMat?.normalMap) {
    sharedWaterMat.normalMap.offset.x = (sharedWaterMat.normalMap.offset.x + dt * 0.028) % 1;
    sharedWaterMat.normalMap.offset.y = (sharedWaterMat.normalMap.offset.y + dt * 0.019) % 1;
  }
}

// Mount glowing night halos & warm overhead PointLight pools directly onto Open Cambridge's
// real 23-ft lathed streetlamp fixture heads (`ground.userData.lampHeads`) — zero duplicate poles!
export function createStreetlamps(parent, lightPoints, cx, cy, isNight, lampHeads = null, maxLamps = 56) {
  if (!isNight) return null;

  const candidates = [];
  if (lampHeads && lampHeads.length) {
    for (let i = 0; i < lampHeads.length; i++) {
      const v = lampHeads[i];
      const d2 = (v.x - cx) * (v.x - cx) + (-v.z - cy) * (-v.z - cy);
      if (d2 < 460 * 460) candidates.push({ x: v.x, y: v.y, z: v.z, d2 });
    }
  } else if (lightPoints && lightPoints.length) {
    for (let i = 0; i < lightPoints.length; i++) {
      const pt = lightPoints[i];
      const x = pt[0] * 0.1;
      const y = pt[1] * 0.1;
      const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d2 < 460 * 460) candidates.push({ x, y: 22.8, z: -y, d2 });
    }
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.d2 - b.d2);
  const chosen = candidates.slice(0, maxLamps);

  const group = new T.Group();
  group.name = "CambridgeStreetlampGlows";

  const bulbMat = new T.MeshBasicMaterial({ color: new T.Color(3.4, 2.5, 1.45) });
  const bulbGeo = new T.SphereGeometry(0.48, 8, 6);
  const bulbs = new T.InstancedMesh(bulbGeo, bulbMat, chosen.length);
  const m = new T.Matrix4();

  for (let i = 0; i < chosen.length; i++) {
    const { x, y, z } = chosen[i];
    m.makeTranslation(x, y, z);
    bulbs.setMatrixAt(i, m);
    if (i < 32) {
      const halo = createLightHaloSprite(0xffcb78, 10.5, 10.5);
      halo.sprite.position.set(x, y - 0.15, z);
      halo.mat.opacity = 0.64;
      group.add(halo.sprite);
    }
  }
  bulbs.instanceMatrix.needsUpdate = true;
  group.add(bulbs);

  // Warm dynamic overhead PointLight pools on the nearest 4 streetlamps at night
  for (let i = 0; i < Math.min(4, chosen.length); i++) {
    const { x, y, z } = chosen[i];
    const pl = new T.PointLight(0xffbe6b, 62, 105, 1.4);
    pl.position.set(x, y - 1.0, z);
    group.add(pl);
  }

  parent.add(group);
  return group;
}

// --- Lush High-Detail Botanical Hedges & Shrubs (replaces flat 20-tri icosahedrons & 6x4 spheres) ---
let sharedShrubCoreGeo = null;
let sharedShrubCoreMat = null;

function buildLushFoliageCoreGeometry() {
  if (sharedShrubCoreGeo) return sharedShrubCoreGeo;
  // Subdivided smooth icosahedron (320 tris) displaced into organic multi-lobe boxwood clusters
  const geo = new T.IcosahedronGeometry(0.5, 2);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;

    // Multi-frequency organic foliage lobes (eliminates spherical/faceted silhouette)
    const lobe =
      1.0 +
      0.13 * Math.sin(nx * 5.2 + ny * 3.1) * Math.cos(nz * 4.8) +
      0.08 * Math.sin(ny * 7.4 - nz * 6.3) +
      0.05 * Math.cos(nx * 9.5 + nz * 8.1);
    x *= lobe;
    y *= lobe;
    z *= lobe;

    // Slightly flatten bottom so shrub cushions nestle naturally on soil
    if (y < -0.34) y = -0.34 + (y + 0.34) * 0.32;
    pos.setXYZ(i, x, y, z);

    // Subtle vertex AO: darker interior/underside, sunlit crown tips
    const ao = Math.max(0.42, Math.min(1.16, 0.78 + ny * 0.24 + (lobe - 1.0) * 0.9));
    cols[i * 3] = ao;
    cols[i * 3 + 1] = ao * 1.03;
    cols[i * 3 + 2] = ao * 0.92;
  }

  geo.setAttribute("color", new T.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  geo.userData.shared = true;
  sharedShrubCoreGeo = geo;
  return geo;
}

function getLushFoliageMaterial() {
  if (sharedShrubCoreMat) return sharedShrubCoreMat;
  let map = null;
  let normalMap = null;

  if (hasDOM) {
    const size = 256;
    const cv = document.createElement("canvas");
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext("2d");

    // Deep leafy under-canopy backdrop
    ctx.fillStyle = "#243518";
    ctx.fillRect(0, 0, size, size);

    // Paint ~650 layered botanical oval boxwood/privet leaves with sunlit tips & dark crevices
    let seed = 42071;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 650; i++) {
      const lx = rnd() * size;
      const ly = rnd() * size;
      const ang = rnd() * Math.PI * 2;
      const len = 5 + rnd() * 9;
      const wid = len * (0.42 + rnd() * 0.22);
      const depth = i / 650; // back-to-front brightness layering
      const gVal = Math.round(78 + depth * 92 + (rnd() - 0.5) * 28);
      const rVal = Math.round(gVal * (0.64 + rnd() * 0.16));
      const bVal = Math.round(gVal * (0.38 + rnd() * 0.12));

      // Wrap across tile edges for seamless UV tiling
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          if (lx + ox < -14 || lx + ox > size + 14 || ly + oy < -14 || ly + oy > size + 14) continue;
          ctx.save();
          ctx.translate(lx + ox, ly + oy);
          ctx.rotate(ang);
          ctx.fillStyle = `rgb(${rVal},${gVal},${bVal})`;
          ctx.beginPath();
          ctx.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2);
          ctx.fill();
          // Central leaf vein highlight on top leaves
          if (depth > 0.55 && rnd() < 0.45) {
            ctx.strokeStyle = "rgba(220,242,155,0.28)";
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(-len * 0.65, 0);
            ctx.lineTo(len * 0.65, 0);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }

    map = new T.CanvasTexture(cv);
    map.wrapS = T.RepeatWrapping;
    map.wrapT = T.RepeatWrapping;
    map.repeat.set(2.5, 2.5);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;

    const derived = derivePBRMaps(map, false);
    normalMap = derived.normalMap || null;
  }

  sharedShrubCoreMat = new T.MeshStandardMaterial({
    color: 0xffffff,
    map,
    normalMap,
    normalScale: new T.Vector2(1.15, 1.15),
    roughness: 0.76,
    metalness: 0.02,
    envMapIntensity: 0.5,
    vertexColors: true,
  });
  sharedShrubCoreMat.userData.shared = true;
  return sharedShrubCoreMat;
}

const HEDGE_TINTS = [0x6f8d4e, 0x5d7c42, 0x7a9654, 0x55703c, 0x678249, 0x728f57];
const hedgeUp = new T.Vector3(0, 1, 0);
const hedgeCache = new WeakMap();

function getHedgeRuns(ancillaries) {
  if (!ancillaries) return [];
  if (hedgeCache.has(ancillaries)) return hedgeCache.get(ancillaries);
  const runs = [];
  for (const [id, kind, width, path] of [...(ancillaries.walls || []), ...(ancillaries.fences || [])]) {
    if (kind !== "HEDGE" || !path || path.length < 4) continue;
    let left = Infinity,
      right = -Infinity,
      bottom = Infinity,
      top = -Infinity;
    for (let i = 0; i < path.length; i += 2) {
      const px = path[i] * 0.1;
      const py = path[i + 1] * 0.1;
      if (px < left) left = px;
      if (px > right) right = px;
      if (py < bottom) bottom = py;
      if (py > top) top = py;
    }
    runs.push({ left, right, bottom, top, id, path });
  }
  hedgeCache.set(ancillaries, runs);
  return runs;
}

// Renders mapped Cambridge HEDGE runs as lush, layered botanical hedges:
//  1) Dense overlapping alpha-tested painted leaf-bough cards via `flora.shrub` (backlit sun scatter!)
//  2) Organic sculpted normal-mapped boxwood inner cores so there are zero flat planes or gaps close up!
export function addMappedHedges(flora, targetGroup, ancillaries, cx, cy, radius = 355) {
  const runs = getHedgeRuns(ancillaries);
  if (!runs.length) return 0;

  const coreInstances = [];
  const tmpPos = new T.Vector3();
  const tmpQuat = new T.Quaternion();
  const tmpScale = new T.Vector3();
  let shrubCount = 0;

  for (let r = 0; r < runs.length; r++) {
    const { left, right, bottom, top, id, path } = runs[r];
    if (left > cx + radius || right < cx - radius || bottom > cy + radius || top < cy - radius) continue;

    const hBase = 3.0 + 0.22 * (id % 5);
    const depthBase = 2.25 + 0.22 * (id % 4);

    for (let k = 2; k < path.length; k += 2) {
      const ax = path[k - 2] * 0.1;
      const ay = path[k - 1] * 0.1;
      const dx = path[k] * 0.1 - ax;
      const dy = path[k + 1] * 0.1 - ay;
      const len = Math.hypot(dx, dy);
      if (len < 0.25) continue;
      const u = dx / len;
      const v = dy / len;
      const angle = Math.atan2(dy, dx);

      const along = (cx - ax) * u + (cy - ay) * v;
      const clamped = Math.max(0, Math.min(len, along));
      if (Math.hypot(cx - ax - u * clamped, cy - ay - v * clamped) > radius) continue;

      const start = Math.max(0, along - radius);
      const end = Math.min(len, along + radius);
      const spacing = 2.55;
      const count = Math.max(1, Math.ceil(len / spacing));
      const step = len / count;
      const begin = Math.floor(start / step);
      const stop = Math.min(count, Math.ceil(end / step));

      for (let i = begin; i < stop; i++) {
        const t = (i + 0.5) * step;
        const px = ax + t * u;
        const py = ay + t * v;
        const n = (id * 11 + i * 37 + k * 7) % 89;
        const h = hBase * (0.94 + 0.14 * Math.sin(n * 0.7));
        const w = Math.max(2.9, step * 1.45);

        // High-detail alpha-tested botanical shrub foliage cards + soft ground shade
        if (flora && shrubCount < 420) {
          flora.shrub(px, -py, Math.max(w, depthBase * 1.35), h);
          shrubCount++;
        }

        // Dense organic sculpted inner volume cushion so hedge is thick from every angle
        const m = new T.Matrix4();
        tmpQuat.setFromAxisAngle(hedgeUp, angle + ((n % 7) - 3) * 0.08);
        tmpPos.set(px, h * 0.44, -py);
        tmpScale.set(step * 1.32 + 0.45, h * 0.88, depthBase * 1.05);
        m.compose(tmpPos, tmpQuat, tmpScale);
        coreInstances.push([m, HEDGE_TINTS[n % HEDGE_TINTS.length]]);
      }
    }
  }

  if (coreInstances.length > 0 && targetGroup) {
    const mesh = new T.InstancedMesh(buildLushFoliageCoreGeometry(), getLushFoliageMaterial(), coreInstances.length);
    mesh.name = "LushHedgeCores";
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const col = new T.Color();
    for (let i = 0; i < coreInstances.length; i++) {
      mesh.setMatrixAt(i, coreInstances[i][0]);
      mesh.setColorAt(i, col.setHex(coreInstances[i][1]));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    targetGroup.add(mesh);
  }
  return coreInstances.length;
}

// Also upgrade any low-poly landmark shrubs/bushes (e.g. Harvard Yard / Widener 6x4 SphereGeometry bushes)
export function upgradeLowPolyShrubs(group) {
  if (!group) return;
  const lushGeo = buildLushFoliageCoreGeometry();
  const lushMat = getLushFoliageMaterial();
  const tmpCol = new T.Color();

  group.traverse((obj) => {
    if (!obj.isInstancedMesh || !obj.geometry) return;
    const geoType = obj.geometry.type;
    const vCount = obj.geometry.attributes?.position?.count || 0;
    const isLowPolyBlob =
      obj.name === "Hedge foliage" ||
      ((geoType === "SphereGeometry" || geoType === "IcosahedronGeometry") && vCount <= 120);
    if (!isLowPolyBlob) return;

    // Check if the instanced mesh represents green foliage (average instance color is greenish)
    let isGreen = obj.name === "Hedge foliage";
    if (!isGreen && obj.instanceColor && obj.count > 0) {
      let gDom = 0;
      const sampleN = Math.min(obj.count, 16);
      for (let i = 0; i < sampleN; i++) {
        obj.getColorAt(i, tmpCol);
        if (tmpCol.g > tmpCol.r * 1.06 && tmpCol.g > tmpCol.b * 1.1) gDom++;
      }
      isGreen = gDom >= sampleN * 0.5;
    }
    if (!isGreen) return;

    // Scale normalization: SphereGeometry(1,...) has radius 1 while our lush core has radius 0.5
    const scaleFactor = geoType === "SphereGeometry" ? 2.0 : 1.0;
    if (scaleFactor !== 1.0) {
      const mat4 = new T.Matrix4();
      const sMat = new T.Matrix4().makeScale(scaleFactor, scaleFactor, scaleFactor);
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, mat4);
        mat4.multiply(sMat);
        obj.setMatrixAt(i, mat4);
      }
      obj.instanceMatrix.needsUpdate = true;
    }
    obj.geometry = lushGeo;
    obj.material = lushMat;
    obj.castShadow = true;
    obj.receiveShadow = true;
  });
}
