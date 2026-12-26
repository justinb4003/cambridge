// Open Cambridge 3D World Loader & Block Streamer.
// Coordinates: Three.js X = east (ft), Y = up (ft), Z = -north (ft).
import * as T from "three";
import { readCity } from "../open-cambridge/viewer/context.js";
import { createNavigator } from "../open-cambridge/viewer/navigation.mjs";
import { places, streetEntry } from "../open-cambridge/viewer/places.mjs";
import furnitureObjects from "../open-cambridge/walk/furniture.json";
import { drawGround } from "../open-cambridge/viewer/ground.js";
import { streetMaterials } from "../open-cambridge/viewer/surfaces.js";
import { streetscape } from "../open-cambridge/viewer/intersection.js";
import { houses, ensureTiles, hasModel } from "../open-cambridge/viewer/houses.js";
import { greenery } from "../open-cambridge/viewer/green.js";
import { materials, sky } from "../open-cambridge/viewer/finishes.js";
import { createLighting, lightName } from "../open-cambridge/viewer/lighting.js";
import { addPilot } from "../open-cambridge/viewer/pilot.js";
import { addLandmarks } from "../open-cambridge/viewer/campus/landmarks.mjs";
import { reflectSky } from "../open-cambridge/viewer/window-sky.js";
import {
  createFoundryFront,
  foundryRow,
  isFoundry,
  oldFence,
  oldVestibule,
} from "../open-cambridge/viewer/foundry.mjs";
import { createCityCollision } from "./collision.js";
import {
  upgradeCityGroupToPBR,
  setNightWindowsIntensity,
  enrichRoadMaterials,
  createStreetlamps,
  createReflectiveWater,
  updateWaterAnimation,
  addMappedHedges,
  upgradeLowPolyShrubs,
} from "./realism.js";

const near = (b, x, y, r) => x + r >= b[0] && x - r <= b[2] && y + r >= b[1] && y - r <= b[3];

export const LIGHTING_MODES = [
  { id: "day", label: "Bright Day" },
  { id: "golden", label: "Golden Hour" },
  { id: "morning", label: "Morning" },
  { id: "springAfterRain", label: "Spring Sky" },
  { id: "blueHourEmber", label: "Blue Hour" },
  { id: "rain", label: "Overcast / Dusk" },
];

export const SPAWN_SPOTS = [
  { id: "central", label: "Central Square", hint: "Mass Ave & Prospect St", placeId: "central" },
  { id: "harvard", label: "Harvard Square", hint: "Mass Ave & JFK St", placeId: "harvard" },
  { id: "mit", label: "MIT / Stata Center", hint: "Vassar St", placeId: "mit" },
  { id: "kendall", label: "Kendall Square", hint: "Main St & Broadway", coords: [6480, -5400] },
  { id: "hampshire", label: "Hampshire Street", hint: "Inman / Mid-Cambridge", placeId: "hampshire" },
  { id: "porter", label: "Porter Square", hint: "Mass Ave & Somerville Ave", coords: [-3100, 3200] },
  { id: "alewife", label: "Alewife", hint: "Fawcett St & Quad", placeId: "alewife" },
];

function disposeGroup(scene, group) {
  if (!group) return;
  scene.remove(group);
  const matsToFree = new Set();
  group.traverse((o) => {
    if (o.isInstancedMesh) o.dispose();
    if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
    if (o.material && !o.material.userData?.shared) {
      if (Array.isArray(o.material)) o.material.forEach((m) => matsToFree.add(m));
      else matsToFree.add(o.material);
    }
  });
  for (const m of matsToFree) {
    if (m.map && !m.map.userData?.shared) m.map.dispose();
    m.dispose();
  }
}

export async function createCambridgeWorld(scene, renderer, onProgress = () => {}) {
  onProgress("Loading Cambridge streets, parcels & footprints…");
  const { P, B, water, streets } = await readCity();
  const nav = createNavigator(streets.paths);
  const collision = createCityCollision(B, streets.perimeters, {
    lights: streets.lights,
    furniture: furnitureObjects,
    water,
    curbs: streets.curbs,
    streets,
  });

  scene.background = new T.Color("#cfe6ee");
  scene.fog = new T.FogExp2("#e7e8dc", 0.0014);

  const skybox = sky(scene);
  skybox.scale.setScalar(1.65);

  const sun = new T.DirectionalLight();
  const fill = new T.HemisphereLight();
  scene.add(sun, sun.target, fill);

  const lighting = createLighting(sun, fill, skybox, scene.fog, scene.background);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  Object.assign(sun.shadow.camera, {
    left: -150,
    right: 150,
    bottom: -150,
    top: 150,
    near: 1,
    far: 820,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.08;
  sun.shadow.bias = -0.00035;

  const baseMats = materials();
  for (const v of Object.values(baseMats)) v.mat.userData.shared = true;
  const surfaces = streetMaterials(baseMats, 1024);

  let currentLight = "day";
  let ground = null;
  let solids = null;
  let trees = null;
  let lamps = null;
  let anchor = [Infinity, Infinity];
  let shadowAnchor = [Infinity, Infinity];
  let loading = false;
  let stamp = 0;

  let mapRoads = [];
  let mapShapes = [];
  let mapLots = [];

  function setLighting(id) {
    currentLight = lightName(id);
    lighting.set(currentLight, false, false);
    const isDusk = currentLight === "blueHourEmber" || currentLight === "rain";

    // Photographic sun-to-fill contrast (replaces Open Cambridge's washed-out pastel fill!)
    fill.intensity *= isDusk ? 0.52 : 0.56;
    sun.intensity *= isDusk ? 0.95 : 1.18;
    scene.fog.density = isDusk ? 0.00085 : 0.00052;

    enrichRoadMaterials(surfaces, currentLight);
    setNightWindowsIntensity(isDusk);

    if (trees) lighting.tintTrees(trees);
    if (Number.isFinite(anchor[0])) {
      disposeGroup(scene, lamps);
      lamps = createStreetlamps(scene, streets.lights, anchor[0], anchor[1], isDusk, ground?.userData?.lampHeads);
      lighting.aim(anchor[0], anchor[1]);
      renderer.shadowMap.needsUpdate = true;
    }
    return currentLight;
  }

  setLighting("day");

  async function streamAt(x, y, force = false) {
    if (!force && (loading || Math.hypot(x - anchor[0], y - anchor[1]) < 210)) {
      // Still move shadow frustum smoothly as vehicle drives
      if (Math.hypot(x - shadowAnchor[0], y - shadowAnchor[1]) > 35) {
        lighting.aim(x, y);
        renderer.shadowMap.needsUpdate = true;
        shadowAnchor = [x, y];
      }
      return false;
    }

    const seq = ++stamp;
    loading = true;
    try {
      try {
        await ensureTiles(x, y);
      } catch {
        // Fallback volumes still render cleanly
      }
      if (seq !== stamp) return false;

      const g = new T.Group();
      const h = new T.Group();
      const t = new T.Group();

      const blockRadius = 860;
      const group = B.filter((b) => near(b.box, x, y, blockRadius));

      drawGround(g, streets, water, x, y, surfaces.mats);
      createReflectiveWater(g, water, x, y, 740);
      surfaces.bake(g, group, x, y);

      const foundry = hasModel(foundryRow) && group.find(isFoundry);
      const study = foundry ? { building: foundry, omitVertex: oldVestibule } : null;
      // Skip perimeters.js low-poly icosahedron hedges — we render lush botanical hedges below!
      const omitPerimeter = (id, kind, path) => kind === "HEDGE" || (foundry && oldFence(id, kind, path));
      streetscape(g, streets, x, y, baseMats, omitPerimeter);
      if (foundry) h.add(createFoundryFront());

      if (!surfaces.mats.glass.mat.userData.reflective) {
        const glass = baseMats.glass.mat.clone();
        glass.userData.shared = glass.userData.reflective = true;
        reflectSky(glass, lighting.windowSky);
        surfaces.mats.glass = { ...baseMats.glass, mat: glass };
      }

      const pilot = addPilot(h, x, y, 520, (mat) => reflectSky(mat, lighting.windowSky));
      // Omit ground-extruded OVHD-WALKWAY skybridges (houses.js draws them from y=0 as giant untextured white blocks over roads!)
      const solidBuildings = group.filter((b) => b[2] !== "OVHD-WALKWAY");
      houses(h, addLandmarks(h, solidBuildings, false), pilot, surfaces.mats, false, streets, x, y, study);

      // Street trees (sync exact rendered set to collision engine so every visible tree is solid!)
      const flora = greenery(T, t, 0, { castShadows: true });
      const points = streets.trees.filter(
        (p) => Math.abs(p[0] - 10 * x) < 4200 && Math.abs(p[1] - 10 * y) < 4200,
      );
      const dist2 = (a) => (a[0] * 0.1 - x) ** 2 + (a[1] * 0.1 - y) ** 2;
      points.sort((a, b) => dist2(a) - dist2(b));
      const renderedTrees = points.slice(0, 145);
      for (const p of renderedTrees) flora.tree(p[0] * 0.1, -p[1] * 0.1, p[2] || 11);
      // Lush layered botanical hedges along real mapped City of Cambridge hedge runs
      addMappedHedges(flora, t, streets.perimeters, x, y, 355);
      flora.finish();
      lighting.tintTrees(t);
      collision.setActiveTrees(renderedTrees);

      // Upgrade all streamed Open Cambridge Lambert buildings, roofs, porches & streetscapes to PBR
      // plus upgrade any low-poly landmark bushes (e.g. Harvard Yard / Widener) to organic foliage!
      const isDusk = currentLight === "blueHourEmber" || currentLight === "rain";
      upgradeCityGroupToPBR(g, isDusk);
      upgradeCityGroupToPBR(h, isDusk);
      upgradeLowPolyShrubs(h);

      disposeGroup(scene, ground);
      disposeGroup(scene, solids);
      disposeGroup(scene, trees);
      disposeGroup(scene, lamps);
      ground = g;
      solids = h;
      trees = t;
      scene.add(g, h, t);
      lamps = createStreetlamps(scene, streets.lights, x, y, isDusk, g.userData.lampHeads);

      anchor = [x, y];
      shadowAnchor = [x, y];
      lighting.aim(x, y);
      renderer.shadowMap.needsUpdate = true;

      mapRoads = streets.paths.filter((r) => near(r.box, x, y, 750));
      mapShapes = group.filter((b) => near(b.box, x, y, 750));
      mapLots = P.filter((p) => near(p.box, x, y, 750));

      return true;
    } finally {
      if (seq === stamp) loading = false;
    }
  }

  function updateSky(x, y, dt = 0.016) {
    skybox.position.set(x, 0, -y);
    updateWaterAnimation(dt);
    // Keep shadow frustum smoothly centered on the player so car & building shadows stay sharp
    if (Math.hypot(x - shadowAnchor[0], y - shadowAnchor[1]) > 8) {
      lighting.aim(x, y);
      renderer.shadowMap.needsUpdate = true;
      shadowAnchor = [x, y];
    }
  }

  function getSpawnTransform(spotId) {
    const spot = SPAWN_SPOTS.find((s) => s.id === spotId) || SPAWN_SPOTS[0];
    let sample;
    if (spot.placeId) {
      const place = places.find((p) => p.id === spot.placeId);
      if (place) {
        const pos = streetEntry(nav, place);
        sample = nav.sample(pos);
      }
    }
    if (!sample) {
      const [sx, sy] = spot.coords || [2230, -4541];
      const pos = nav.nearest(sx, sy);
      sample = nav.sample(pos);
    }
    const yaw = Math.atan2(sample.dx, sample.dy);
    return {
      x: sample.x,
      y: sample.y,
      yaw,
      streetName: sample.name || spot.label,
      spot,
    };
  }

  function snapToNearestStreet(x, y, preferredYaw = null) {
    const opts =
      preferredYaw != null ? { dx: Math.sin(preferredYaw), dy: Math.cos(preferredYaw) } : undefined;
    const pos = nav.nearest(x, y, opts);
    const s = nav.sample(pos);
    return {
      x: s.x,
      y: s.y,
      yaw: Math.atan2(s.dx, s.dy),
      streetName: s.name || "Cambridge",
    };
  }

  // Real City of Cambridge, MA statutory speed limits (MGL Ch. 90 §17C):
  // - 20 MPH Safety Zones: dense campus/square pedestrian cores & CRLS school zone
  // - 35 MPH DCR Parkways: Memorial Dr, Alewife Brook Pkwy
  // - 30 MPH Parkways & Bridges: Fresh Pond Pkwy, Monsignor O'Brien Hwy, Cambridge Pkwy, Bridges
  // - 25 MPH Citywide Statutory Default: Mass Ave, Broadway, Hampshire, Cambridge St & local streets
  const SAFETY_ZONES_20 = [
    [-1873, -1612, 460], // Harvard Square
    [-1080, -1350, 480], // Harvard Yard / Science Center
    [2188, -4507, 420], // Central Square
    [450, -1780, 420], // Cambridge Public Library / CRLS School Zone
    [5790, -5935, 420], // MIT Stata / Vassar Campus Core
    [5400, -7200, 420], // MIT Mass Ave / Kresge Campus Crossing
    [7669, -5679, 380], // Kendall Square
    [-2094, 3998, 360], // Porter Square
    [3026, -1531, 320], // Inman Square
  ];

  function getSpeedLimitMph(streetName, x, y) {
    const n = String(streetName || "");
    if (/memorial\s+dr|alewife\s+brook\s+pkwy/i.test(n)) return 35;
    if (/fresh\s+pond\s+pkwy|o.?brien\s+hwy|cambridge\s+pkwy|bridge/i.test(n)) return 30;
    for (let i = 0; i < SAFETY_ZONES_20.length; i++) {
      const [zx, zy, r] = SAFETY_ZONES_20[i];
      if ((x - zx) * (x - zx) + (y - zy) * (y - zy) <= r * r) return 20;
    }
    return 25;
  }

  function getStreetName(x, y) {
    try {
      const pos = nav.nearest(x, y);
      const s = nav.sample(pos);
      if (Math.hypot(s.x - x, s.y - y) < 120 && s.name) return s.name;
    } catch {
      // Ignore outside bounds
    }
    return "Cambridge, MA";
  }

  function getStreetInfo(x, y) {
    const name = getStreetName(x, y);
    const speedLimitMph = getSpeedLimitMph(name, x, y);
    return { name, speedLimitMph };
  }

  function getMapData() {
    return { roads: mapRoads, buildings: mapShapes, lots: mapLots, places };
  }

  return {
    P,
    B,
    streets,
    nav,
    collision,
    streamAt,
    updateSky,
    setLighting,
    getLighting: () => currentLight,
    isDark: () => currentLight === "blueHourEmber" || currentLight === "rain",
    isRain: () => currentLight === "rain",
    getRoadMu: () => (currentLight === "rain" ? 0.72 : currentLight === "springAfterRain" ? 0.88 : 1.0),
    getSpawnTransform,
    snapToNearestStreet,
    getStreetName,
    getStreetInfo,
    getSpeedLimitMph,
    getMapData,
    sun,
  };
}
