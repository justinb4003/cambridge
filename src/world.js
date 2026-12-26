// Open Cambridge 3D World Loader & Block Streamer.
// Integrates the full upstream Open Cambridge 3D model:
// - Real 1:1 USGS 3DEP Cambridge terrain elevation (data/terrain.json + terrain.js)
// - 230+ illustrated District & Neighborhood buildings (Harvard, MIT, Kendall, Central, Porter, Inman, East, West)
// - Hand-illustrated Massachusetts Ave corridor storefronts, signage, transit & autumn verge
// - Harvard Square plaza paving, twin-globe lamps & storefronts
// - Charles River Memorial Drive waterfront park, boathouses, paths & Killian Court
// - ADA tactile crossing domes, curb ramps, STOP signs & neighborhood paving/markings
// - Species-accurate City of Cambridge street tree inventory & backlit canopies
// - 3D parallax illuminated building room interiors (architecture.js)
// Coordinates: Three.js X = east (ft), Y = up (ft), Z = -north (ft).
import * as T from "three";
import { dataFile, readCity } from "../open-cambridge/viewer/context.js";
import { createNavigator } from "../open-cambridge/viewer/navigation.mjs";
import { places, streetEntry } from "../open-cambridge/viewer/places.mjs";
import furnitureObjects from "../open-cambridge/walk/furniture.json";
import { drawGround } from "../open-cambridge/viewer/ground.js";
import { streetMaterials } from "../open-cambridge/viewer/surfaces.js";
import { blockFinish, neighborhoodMaterials } from "../open-cambridge/viewer/walk-paving.mjs";
import { drawTactile } from "../open-cambridge/viewer/tactile.mjs";
import { rampGrades } from "../open-cambridge/viewer/ramp-grades.mjs";
import { drawApproachSigns } from "../open-cambridge/viewer/approach-signs.mjs";
import { streetscape } from "../open-cambridge/viewer/intersection.js";
import { houses, ensureTiles, hasModel, setFacadeSharpness } from "../open-cambridge/viewer/houses.js";
import { art } from "../open-cambridge/viewer/architecture.js";
import { greenery, generateTrees } from "../open-cambridge/viewer/green.js";
import { treeIndex } from "../open-cambridge/viewer/tree-records.mjs";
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
import {
  districtSites,
  districtLayer,
  districtHeight,
  stationWork,
} from "../open-cambridge/viewer/districts.mjs";
import { gateOpenings, gates } from "../open-cambridge/viewer/neighborhood-gates.mjs";
import { courtPlantings } from "../open-cambridge/viewer/neighborhood-gardens.mjs";
import { addDecks } from "../open-cambridge/viewer/neighborhoods/decks.mjs";
import { useHouseShell, studyRoofs } from "../open-cambridge/viewer/residential-studies.mjs";
import { onAvenue, avenueLayer, isAvenueStudy } from "../open-cambridge/viewer/avenue.mjs";
import { studyFor } from "../open-cambridge/viewer/avenue-catalog.mjs";
import { campusCanopy } from "../open-cambridge/viewer/avenue-campus.mjs";
import { canopyLight, autumnVerge } from "../open-cambridge/viewer/avenue-verge.mjs";
import {
  addHarvardSquare,
  drawnHere,
  oldPlaza,
  paveSquare,
  squareLamps,
  twinGlobe,
} from "../open-cambridge/viewer/harvard-square.js";
import { nearHarvard } from "../open-cambridge/viewer/harvard-square-data.mjs";
import {
  riverPark,
  nearMemorial,
  memorialRecords,
  illustrateBank,
  localStreets,
} from "../open-cambridge/viewer/memorial-layer.mjs";
import {
  buildingSite,
  createTerrain,
  drapeGeometry,
  drapeGround,
  drapeDetails,
  drapeSquareDetails,
  drapeProps,
  drapeTrees,
  seatBuildings,
} from "../open-cambridge/viewer/terrain.js";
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
  { id: "autumn", label: "New England Autumn" },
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
    if (m.map && !m.userData?.sharedMap && !m.map.userData?.shared) m.map.dispose();
    m.dispose();
  }
}

export async function createCambridgeWorld(scene, renderer, onProgress = () => {}) {
  const isMobile = typeof window !== "undefined" && window.innerWidth < 700;
  onProgress("Loading Cambridge streets, 1:1 terrain & footprints…");

  const supplement = (url) =>
    dataFile(url).catch((e) => {
      console.warn("Optional Open Cambridge layer unavailable:", url, e);
      return null;
    });

  const [cityData, measuredTerrain, sidewalkData, treeInventory, paintData] = await Promise.all([
    readCity(),
    fetch("data/terrain.json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    supplement("walk/sidewalks.json.gz"),
    supplement("walk/tree-inventory.json.gz"),
    supplement("walk/neighborhood-paint.json.gz"),
  ]);

  const { P, B, water, streets } = cityData;
  const treeRecords = treeIndex(streets.trees, treeInventory);

  let terrain = { enabled: false, elevationAt: () => 0, slopeAt: () => [0, 0] };
  if (measuredTerrain) {
    try {
      terrain = createTerrain(measuredTerrain, water);
    } catch (e) {
      console.warn("Invalid Cambridge terrain grid, using flat ground:", e);
    }
  }

  const byId = new Map();
  for (const b of B) byId.set(b[0], byId.has(b[0]) ? null : b);
  const byRow = new Map(B.map((b) => [b[4], b]));
  const terrainSites = new Map();

  const nav = createNavigator(streets.paths);
  const collision = createCityCollision(B, streets.perimeters, {
    lights: streets.lights,
    furniture: furnitureObjects,
    water,
    curbs: streets.curbs,
    streets,
    terrain,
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
  sun.shadow.mapSize.setScalar(isMobile ? 1024 : 2048);
  Object.assign(sun.shadow.camera, {
    left: -155,
    right: 155,
    bottom: -155,
    top: 155,
    near: 1,
    far: 860,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.08;
  sun.shadow.bias = -0.00038;

  const sharpness = Math.min(8, renderer.capabilities?.getMaxAnisotropy?.() || 4);
  setFacadeSharpness(sharpness);

  const baseMats = materials();
  for (const v of Object.values(baseMats)) {
    if (v.mat.map) v.mat.map.anisotropy = sharpness;
    v.mat.userData.shared = true;
  }
  const surfaces = streetMaterials(baseMats, isMobile ? 512 : 1024, sharpness);
  // Enable Open Cambridge's architectural contact shade & 3D parallax illuminated building interiors!
  art.on.value = 1;

  let currentLight = "day";
  let ground = null;
  let solids = null;
  let trees = null;
  let lamps = null;
  let river = null;
  let riverStreets = null;
  let district = null;
  let avenue = null;
  let anchor = [Infinity, Infinity];
  let shadowAnchor = [Infinity, Infinity];
  let loading = false;
  let stamp = 0;

  let mapRoads = [];
  let mapShapes = [];
  let mapLots = [];

  function aimSun(x, y) {
    lighting.aim(x, y);
    const elev = terrain.elevationAt(x, y);
    sun.position.y += elev;
    sun.target.position.y += elev;
  }

  function setLighting(id) {
    currentLight = lightName(id);
    lighting.set(currentLight, false, false);
    const isDusk = currentLight === "blueHourEmber" || currentLight === "rain";

    // Photographic sun-to-fill contrast (replaces washed-out pastel fill while keeping vivid Autumn/Golden skies!)
    fill.intensity *= isDusk ? 0.52 : 0.56;
    sun.intensity *= isDusk ? 0.95 : 1.16;
    scene.fog.density = isDusk ? 0.00085 : 0.00052;

    enrichRoadMaterials(surfaces, currentLight);
    setNightWindowsIntensity(isDusk);

    if (trees) lighting.tintTrees(trees);
    if (avenue?.brookTrees) lighting.tintTrees(avenue.brookTrees);
    if (Number.isFinite(anchor[0])) {
      disposeGroup(scene, lamps);
      lamps = createStreetlamps(scene, streets.lights, anchor[0], anchor[1], isDusk, ground?.userData?.lampHeads);
      aimSun(anchor[0], anchor[1]);
      renderer.shadowMap.needsUpdate = true;
    }
    return currentLight;
  }

  setLighting("day");

  async function streamAt(x, y, force = false) {
    if (!force && (loading || Math.hypot(x - anchor[0], y - anchor[1]) < 210)) {
      // Still move shadow frustum smoothly as vehicle drives
      if (Math.hypot(x - shadowAnchor[0], y - shadowAnchor[1]) > 35) {
        aimSun(x, y);
        renderer.shadowMap.needsUpdate = true;
        shadowAnchor = [x, y];
      }
      return false;
    }

    const seq = ++stamp;
    loading = true;
    try {
      const bank = nearMemorial(x, y);
      const [, records] = await Promise.all([
        ensureTiles(x, y).catch(() => 0),
        bank ? memorialRecords() : Promise.resolve(null),
      ]);
      if (seq !== stamp) return false;

      const g = new T.Group();
      const h = new T.Group();
      const t = new T.Group();

      const blockRadius = 820;
      const group = B.filter((b) => near(b.box, x, y, blockRadius));

      const along = onAvenue(streets, x, y);
      const harvard = nearHarvard(x, y);
      const finish = blockFinish(streets, sidewalkData, paintData, x, y, along);
      const nextMats =
        bank && !along
          ? surfaces.waterfront
          : finish && !along
            ? (surfaces.neighborhood ??= neighborhoodMaterials(surfaces.mats))
            : surfaces.mats;
      const fixtures = finish ? Object.assign(Object.create(nextMats), nextMats, { fittedStreet: true }) : nextMats;

      if (bank) riverStreets ??= localStreets(streets);
      const local = bank ? riverStreets : streets;

      const frontages = districtSites(group, x, y, isMobile, hasModel, drawnHere);
      const studies = along ? group.filter(studyFor) : [];
      const omitPilot = along ? new Set(studies.filter((b) => byId.get(b[0]) === b).map((b) => b[0])) : null;

      // Ground, sidewalks, paving, crosswalk markings, tactile domes, curb ramps & STOP signs!
      const fittings = drawGround(
        g,
        local,
        water,
        x,
        y,
        nextMats,
        null,
        along,
        bank,
        false,
        harvard ? twinGlobe : undefined,
        finish,
      );
      if (finish) {
        drawTactile(g, x, y);
        rampGrades(g, x, y);
      }
      drawApproachSigns(g, x, y);
      if (harvard) {
        paveSquare(g, x, y, false);
        squareLamps(g, streets.lights);
      }

      // Add reflective water overlay for Fresh Pond / ponds (Memorial Drive draws its own animated Charles River!)
      let waterMesh = null;
      if (!bank) {
        waterMesh = createReflectiveWater(g, water, x, y, 740);
      }

      const pavement = { children: g.children.slice(), userData: g.userData };
      if (fittings) g.add(fittings);
      const surfaceCount = g.children.length;

      const foundry = hasModel(foundryRow) && group.find(isFoundry);
      const study = foundry ? { building: foundry, omitVertex: oldVestibule } : null;
      // Skip perimeters.js low-poly icosahedron hedges (we render lush botanical hedges) + obsolete fences!
      const omitPerimeter = (id, kind, path) =>
        kind === "HEDGE" ||
        (foundry && oldFence(id, kind, path)) ||
        oldPlaza(id, kind, path) ||
        stationWork(frontages, id, kind, path);
      streetscape(g, streets, x, y, fixtures, omitPerimeter, gateOpenings(frontages, gates));
      if (foundry) h.add(createFoundryFront());

      if (!surfaces.mats.glass.mat.userData.reflective) {
        const glass = baseMats.glass.mat.clone();
        glass.userData.shared = glass.userData.reflective = true;
        reflectSky(glass, lighting.windowSky);
        surfaces.mats.glass = { ...baseMats.glass, mat: glass };
      }

      // Pilot architecture, Campus landmarks, Memorial Drive riverfront buildings, Mass Ave & District layers!
      const pilot = addPilot(h, x, y, 500, (mat) => reflectSky(mat, lighting.windowSky), omitPilot);
      // Omit ground-extruded OVHD-WALKWAY skybridges unless illustrated by a district study (e.g. Kendall links!)
      const solidBuildings = group.filter((b) => b[2] !== "OVHD-WALKWAY" || frontages?.has(b[4]));
      const ordinary = addLandmarks(h, solidBuildings, false);

      const reserved = new Set(studies.map((b) => b[4]));
      if (records) {
        for (const b of ordinary) {
          if (b.business?.peak || (near(b.box, x, y, 250) && useHouseShell(b, records.get(b[4]), hasModel(b[4])))) {
            reserved.add(b[4]);
          }
        }
      }
      if (frontages) for (const row of frontages.keys()) reserved.add(row);
      const nextBankRows = records ? illustrateBank(h, ordinary, byRow, records, pilot, reserved) : null;

      const loaded = along && nextBankRows ? new Set(group) : null;
      if (loaded) for (const row of nextBankRows) loaded.add(byRow.get(row));
      const street = along
        ? avenueLayer({
            all: B,
            near: loaded ? [...loaded] : group,
            streets,
            x,
            y,
            ground: g,
            group: h,
            mats: fixtures,
            sky: lighting.windowSky,
            mobile: isMobile,
            textured: true,
            square: harvard,
            displayHeight: (b) => districtHeight(b, frontages),
          })
        : null;

      // Drape ground, water, street props, fittings & Mass Ave street life onto real 1:1 Cambridge hills!
      drapeGround(pavement, terrain, x, y);
      drapeProps(g, terrain, surfaceCount);
      if (fittings) drapeDetails(fittings, terrain);
      if (street) drapeDetails(street.life, terrain);
      surfaces.bake(pavement, group, x, y);

      const remaining = nextBankRows ? ordinary.filter((b) => !nextBankRows.has(b[4])) : ordinary;
      const squareStart = h.children.length;
      const mine = harvard
        ? addHarvardSquare(h, remaining, x, y, nextMats, false, along ? isAvenueStudy : null)
        : remaining;
      if (harvard) drapeSquareDetails(h, squareStart, terrain);

      const nextDistrict = districtLayer({
        sites: frontages,
        group: h,
        near: group,
        streets,
        x,
        y,
        ground: g,
        walk: nextMats.walk,
        terrain,
        sky: lighting.windowSky,
        mobile: isMobile,
        field: street?.field,
        riseAt: terrain.enabled
          ? (b, east, north) => {
              if (!terrainSites.has(b)) terrainSites.set(b, buildingSite(b, terrain, streets));
              return terrain.elevationAt(east, north) - terrainSites.get(b).base;
            }
          : undefined,
      });

      houses(h, mine, pilot, nextMats, false, streets, x, y, study, street, null, nextDistrict);
      if (nextBankRows || pilot.size) studyRoofs(h, byId, byRow, nextBankRows, records, x, y);

      const aprons = nextDistrict?.finish();
      if (aprons && terrain.enabled) aprons.geometry = drapeGeometry(aprons.geometry, terrain, [x, y]);
      street?.finish();

      // Seat every building, landmark, storefront, foundation & trim cleanly onto the measured hill elevation!
      seatBuildings(h, terrain, {
        find: (row) => byRow.get(row),
        byId: (id) => byId.get(id),
        streets,
        mats: nextMats,
        plain: false,
        sites: terrainSites,
      });
      addDecks(h, ordinary, terrain, streets, x, y);

      // Species-accurate City of Cambridge street trees, courtyard plantings & lush botanical hedges!
      const orderedTrees = [];
      const points = local.trees.filter(
        (p) => Math.abs(p[0] - 10 * x) < 3800 && Math.abs(p[1] - 10 * y) < 3800,
      );
      const dist2 = (a) => (a[0] * 0.1 - x) ** 2 + (a[1] * 0.1 - y) ** 2;
      points.sort((a, b) => dist2(a) - dist2(b));
      const renderedTrees = points.slice(0, isMobile ? 75 : 125);
      for (const p of renderedTrees) {
        orderedTrees.push([p[0] * 0.1, -p[1] * 0.1, p[2] || 11, false, ...(treeRecords.get(p) || [])]);
      }
      if (along) {
        campusCanopy({ tree: (...pt) => orderedTrees.push(pt) }, x, y, isMobile);
      }
      courtPlantings(
        frontages,
        {
          tree: (...pt) => orderedTrees.push(pt),
          shrub: (...pt) => orderedTrees.push(["shrub", ...pt]),
        },
        x,
        y,
        isMobile,
      );

      const flora = greenery(T, t, 0, { castShadows: true });
      const hedgeGroup = new T.Group();
      hedgeGroup.name = "CambridgeLushHedges";
      // Feed lush mapped Cambridge hedge foliage cards directly into `orderedTrees` + sculpted cores into `hedgeGroup`
      addMappedHedges(
        { shrub: (...pt) => orderedTrees.push(["shrub", ...pt]) },
        hedgeGroup,
        streets.perimeters,
        x,
        y,
        355,
      );
      flora.finish(generateTrees(T, orderedTrees, 0, true));
      drapeTrees(t, terrain);
      if (hedgeGroup.children.length > 0) {
        drapeDetails(hedgeGroup, terrain);
        t.add(hedgeGroup);
      }
      if (along) {
        canopyLight(t);
        const leaves = autumnVerge(g.userData.localCurbs, x, y, isMobile);
        if (leaves) {
          drapeDetails(leaves, terrain);
          g.add(leaves);
        }
      }
      lighting.tintTrees(t);
      if (street?.brookTrees) lighting.tintTrees(street.brookTrees);
      collision.setActiveTrees(renderedTrees);

      // Upgrade remaining plain Lambert materials to PBR (preserving custom GLSL shaders!) + low-poly bushes!
      const isDusk = currentLight === "blueHourEmber" || currentLight === "rain";
      upgradeCityGroupToPBR(g, isDusk);
      upgradeCityGroupToPBR(h, isDusk);
      upgradeLowPolyShrubs(h);

      // Mount / toggle Memorial Drive Charles River waterfront park
      if (bank && !river) {
        river = riverPark(scene, true);
        drapeDetails(river, terrain);
      }
      if (river) river.visible = bank;
      lighting.corridor(bank || along || Boolean(nextDistrict));

      // Swap cleanly and dispose old block & GPU resources
      district?.dispose();
      district = nextDistrict;
      avenue?.field?.texture?.dispose();
      avenue = street;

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
      aimSun(x, y);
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
    skybox.position.set(x, terrain.elevationAt(x, y), -y);
    updateWaterAnimation(dt);
    // Keep shadow frustum smoothly centered on the player so car & building shadows stay sharp on hills
    if (Math.hypot(x - shadowAnchor[0], y - shadowAnchor[1]) > 8) {
      aimSun(x, y);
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
      alt: collision.getGroundHeight(sample.x, sample.y),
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
      alt: collision.getGroundHeight(s.x, s.y),
      yaw: Math.atan2(s.dx, s.dy),
      streetName: s.name || "Cambridge",
    };
  }

  // Real City of Cambridge, MA statutory speed limits (MGL Ch. 90 §17C):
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
    terrain,
    getElevationAt: (x, y) => terrain.elevationAt(x, y),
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
