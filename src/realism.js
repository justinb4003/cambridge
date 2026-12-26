// Photorealism Material Upgrader & Mapped Cambridge Streetlamps.
// Upgrades Open Cambridge's flat MeshLambertMaterial buildings, roofs, facades, and roads
// into full PBR MeshStandardMaterials with:
// - Generated Sobel normal maps (gives brick mortar, clapboards, stone & shingles real 3D relief!)
// - Smart glass-detecting roughness maps (glossy sky-reflecting windows vs matte masonry!)
// - Warm night-time emissive apartment/shop windows at dusk & night
// - Richer weathered asphalt & deeper natural New England contrast
// - Glowing streetlamps placed at Open Cambridge's real mapped `streets.lights` locations
import * as T from "three";
import { createLightHaloSprite } from "./vehicles/textures.js";

const hasDOM = typeof document !== "undefined";
const pbrCache = new WeakMap();
const nightEmissiveMats = new Set();

// Derive a tangent-space normal map, smart roughness map (glossy glass vs matte wall),
// and optional warm night-window emissive map from any CanvasTexture / Image.
function derivePBRMaps(sourceTex, isFacade = false) {
  if (!hasDOM || !sourceTex?.image) return {};
  const img = sourceTex.image;
  const w = Math.min(256, img.width || 0);
  const h = Math.min(256, img.height || 0);
  if (w < 8 || h < 8) return {};

  const work = document.createElement("canvas");
  work.width = w;
  work.height = h;
  const ctx = work.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const src = ctx.getImageData(0, 0, w, h).data;

  // Height field from perceptual luminance
  const lum = new Float32Array(w * h);
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    lum[i] = (0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2]) / 255;
  }

  // Sobel normal map + roughness map + night window emissive map
  const normCanvas = document.createElement("canvas");
  normCanvas.width = w;
  normCanvas.height = h;
  const nCtx = normCanvas.getContext("2d");
  const nData = nCtx.createImageData(w, h);

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext("2d");
  const rData = rCtx.createImageData(w, h);

  let emCanvas = null;
  let eCtx = null;
  let eData = null;
  if (isFacade) {
    emCanvas = document.createElement("canvas");
    emCanvas.width = w;
    emCanvas.height = h;
    eCtx = emCanvas.getContext("2d");
    eData = eCtx.createImageData(w, h);
  }

  const strength = isFacade ? 2.4 : 2.8;
  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const idx = y * w + x;
      const p4 = idx * 4;

      // Sobel gradients
      const tl = lum[ym * w + xm], tc = lum[ym * w + x], tr = lum[ym * w + xp];
      const ml = lum[y * w + xm], mr = lum[y * w + xp];
      const bl = lum[yp * w + xm], bc = lum[yp * w + x], br = lum[yp * w + xp];
      const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);

      // Detect glass window panes in facade textures (dark cool blue-grey interior pixels)
      const r = src[p4], g = src[p4 + 1], b = src[p4 + 2];
      const l = lum[idx];
      const isGlass = isFacade && l < 0.34 && b >= r - 6 && Math.abs(r - g) < 28;

      const s = isGlass ? 0.25 : strength;
      let nx = -gx * s;
      let ny = -gy * s;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;

      nData.data[p4] = Math.round((nx * 0.5 + 0.5) * 255);
      nData.data[p4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nData.data[p4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nData.data[p4 + 3] = 255;

      // Roughness: glass is glossy (~0.10), walls/roofs are tactile matte (~0.76-0.94)
      const roughVal = isGlass ? 26 : Math.round(192 + (1 - l) * 48);
      rData.data[p4] = roughVal;
      rData.data[p4 + 1] = roughVal;
      rData.data[p4 + 2] = roughVal;
      rData.data[p4 + 3] = 255;

      // Warm lit interior windows for night/dusk
      if (eData) {
        if (isGlass) {
          // Deterministic per-pane warm glow (upper/lower window variation)
          const cellHash = ((Math.floor(x / 24) * 37 + Math.floor(y / 32) * 73) >>> 0) % 10;
          const lit = cellHash < 4;
          const warmth = cellHash === 0 ? 1.0 : cellHash === 1 ? 0.72 : 0.48;
          eData.data[p4] = lit ? Math.round(255 * warmth) : 0;
          eData.data[p4 + 1] = lit ? Math.round(202 * warmth) : 0;
          eData.data[p4 + 2] = lit ? Math.round(126 * warmth) : 0;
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
  let emissiveMap = null;
  if (emCanvas && eCtx && eData) {
    eCtx.putImageData(eData, 0, 0);
    emissiveMap = cfgTex(emCanvas, true);
  }
  return { normalMap, roughnessMap, emissiveMap };
}

function toPBRMaterial(mat, isNight) {
  if (!mat || !mat.isMeshLambertMaterial) return mat;
  if (pbrCache.has(mat)) {
    const cached = pbrCache.get(mat);
    if (cached.userData.isFacadeNight) {
      cached.emissiveIntensity = isNight ? 1.15 : 0.0;
    }
    return cached;
  }

  // Detect facade textures (384x512 repeating building wall/window sheets)
  const img = mat.map?.image;
  const isFacade = Boolean(img && img.width === 384 && img.height === 512);
  const derived = mat.map ? derivePBRMaps(mat.map, isFacade) : {};

  // Slightly deepen chalky/pastel albedos so buildings feel solid & photographic under ACES
  const baseColor = mat.color ? mat.color.clone().multiplyScalar(isFacade ? 0.86 : 0.84) : new T.Color(0xd8d8d8);

  const pbr = new T.MeshStandardMaterial({
    color: baseColor,
    map: mat.map || null,
    normalMap: derived.normalMap || null,
    normalScale: new T.Vector2(isFacade ? 0.85 : 0.7, isFacade ? 0.85 : 0.7),
    roughnessMap: derived.roughnessMap || null,
    roughness: derived.roughnessMap ? 1.0 : 0.86,
    metalness: isFacade ? 0.08 : 0.03,
    envMapIntensity: isFacade ? 1.15 : 0.55,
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
    pbr.emissiveIntensity = isNight ? 1.15 : 0.0;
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

// Deepen Open Cambridge's washed-out pale grey asphalt into realistic weathered New England asphalt
export function enrichRoadMaterials(surfaces, lightId) {
  const isRain = lightId === "rain";
  const isDusk = lightId === "blueHourEmber" || isRain;
  const isWet = isRain || lightId === "springAfterRain" || lightId === "blueHourEmber";

  if (surfaces?.mats?.pave?.mat) {
    const m = surfaces.mats.pave.mat;
    m.color.setHex(isWet ? 0x5c626c : 0x767c85);
    m.roughness = isRain ? 0.18 : isDusk ? 0.36 : isWet ? 0.44 : 0.78;
    m.metalness = isRain ? 0.22 : isDusk ? 0.12 : 0.03;
    m.envMapIntensity = isRain ? 1.85 : isDusk ? 1.25 : 0.65;
    m.needsUpdate = true;
  }
  if (surfaces?.mats?.walk?.mat) {
    const m = surfaces.mats.walk.mat;
    m.color.setHex(isWet ? 0xb8b2a7 : 0xd4cfc4);
    m.roughness = isRain ? 0.3 : isWet ? 0.54 : 0.86;
    m.envMapIntensity = isRain ? 1.3 : 0.55;
    m.needsUpdate = true;
  }
  if (surfaces?.mats?.grass?.mat) {
    const m = surfaces.mats.grass.mat;
    m.color.setHex(0xb8c4a6);
  }
}

// Build real Cambridge streetlamps at Open Cambridge's mapped `streets.lights` locations
// with warm glowing lamp heads and atmospheric night halos!
export function createStreetlamps(parent, lightPoints, cx, cy, isNight, maxLamps = 64) {
  if (!lightPoints || !lightPoints.length) return null;

  const nearby = [];
  for (let i = 0; i < lightPoints.length; i++) {
    const pt = lightPoints[i];
    const x = pt[0] * 0.1;
    const y = pt[1] * 0.1;
    const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
    if (d2 < 460 * 460) nearby.push({ x, y, d2 });
  }
  if (!nearby.length) return null;
  nearby.sort((a, b) => a.d2 - b.d2);
  const chosen = nearby.slice(0, maxLamps);

  const group = new T.Group();
  group.name = "CambridgeStreetlamps";

  const poleMat = new T.MeshStandardMaterial({
    color: 0x1e252c,
    roughness: 0.45,
    metalness: 0.78,
  });
  const bulbMat = new T.MeshBasicMaterial({
    color: isNight ? new T.Color(3.2, 2.35, 1.35) : new T.Color(0xcbd5e1),
  });

  const poleGeo = new T.CylinderGeometry(0.18, 0.28, 17.5, 8);
  const armGeo = new T.BoxGeometry(0.18, 0.18, 3.2);
  const headGeo = new T.SphereGeometry(0.42, 8, 6);

  const poles = new T.InstancedMesh(poleGeo, poleMat, chosen.length);
  const arms = new T.InstancedMesh(armGeo, poleMat, chosen.length);
  const heads = new T.InstancedMesh(headGeo, bulbMat, chosen.length);
  poles.castShadow = true;
  poles.receiveShadow = true;

  const m = new T.Matrix4();
  for (let i = 0; i < chosen.length; i++) {
    const { x, y } = chosen[i];
    m.makeTranslation(x, 8.75, -y);
    poles.setMatrixAt(i, m);
    m.makeTranslation(x, 17.3, -y - 1.2);
    arms.setMatrixAt(i, m);
    m.makeTranslation(x, 17.0, -y - 2.6);
    heads.setMatrixAt(i, m);

    if (isNight && i < 28) {
      const halo = createLightHaloSprite(0xffcb78, 9.5, 9.5);
      halo.sprite.position.set(x, 16.9, -y - 2.6);
      halo.mat.opacity = 0.62;
      group.add(halo.sprite);
    }
  }
  poles.instanceMatrix.needsUpdate = true;
  arms.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  group.add(poles, arms, heads);

  // Add a few real dynamic warm streetlamp PointLights right around the player at night
  if (isNight) {
    for (let i = 0; i < Math.min(4, chosen.length); i++) {
      const { x, y } = chosen[i];
      const pl = new T.PointLight(0xffbe6b, 48, 85, 1.45);
      pl.position.set(x, 16.5, -y - 2.6);
      group.add(pl);
    }
  }

  parent.add(group);
  return group;
}
