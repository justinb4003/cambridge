// Live Date/Time-Driven Cambridge AI Traffic, Cyclists & Animated Sidewalk Pedestrians.
// - AI Vehicles follow Open Cambridge's real road graph (`nav`) on right-hand lanes with
//   realistic turning, headway spacing, headlights at dusk/night, and collision with the player.
// - Cyclists pedal along right-hand bike lanes using Open Cambridge's MIT articulated cyclist actor.
// - Pedestrians walk along mapped sidewalks using Open Cambridge's MIT articulated walking human actors.
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { createActor, poseActor, disposeActor } from "../../open-cambridge/viewer/vehicles.js";
import { FT_PER_M } from "../vehicles/specs.js";
import { createContactShadow, createLightHaloSprite } from "../vehicles/textures.js";
import { upgradeCityGroupToPBR } from "../realism.js";
import { corridorDailyMotor, estimateCambridgeTraffic } from "./demand.js";
import { createPedestrianSpace } from "./sidewalk.js";

const SPAWN_MIN_FT = 140;
const SPAWN_MAX_FT = 680;
const DESPAWN_FT = 800;

const CAR_PAINTS = [
  0xd8dde2, 0x2a3542, 0x1e40af, 0x7f1d1d, 0x374151,
  0x065f46, 0x9ca3af, 0x111827, 0x92400e, 0x3b607a,
];

// All 100% CC0 1.0 Public Domain vehicle templates
const TRAFFIC_TEMPLATES = {
  ev: { url: "tour/traffic/evsedan24.glb", mode: "oc", length: 14.2, width: 6.1, recolor: true },
  fastback: { url: "tour/traffic/fastback24.glb", mode: "oc", length: 14.3, width: 6.1, recolor: true },
  suv: { url: "tour/traffic/suv90.glb", mode: "oc", length: 15.5, width: 6.5, recolor: true },
  hatchback: { url: "assets/traffic/hatchback.glb", mode: "mint", yaw: Math.PI, length: 14.4, width: 6.0 },
  pickup: { url: "assets/traffic/pickup.glb", mode: "mint", yaw: Math.PI, length: 18.2, width: 6.8 },
  taxi: { url: "assets/traffic/taxi.glb", mode: "mint", yaw: Math.PI, length: 15.0, width: 6.1 },
  bus: { url: "assets/traffic/bus.glb", mode: "mint", yaw: Math.PI, length: 38.0, width: 8.4 },
  police: { url: "assets/traffic/police.glb", mode: "mint", yaw: Math.PI, length: 16.4, width: 6.7 },
  van: { url: "assets/vehicles/van.glb", mode: "mint", yaw: Math.PI, length: 18.8, width: 6.9 },
  truck: { url: "assets/vehicles/truck.glb", mode: "mint", yaw: 0, length: 24.5, width: 8.1 },
  ambulance: { url: "assets/vehicles/ambulance.glb", mode: "mint", yaw: Math.PI, length: 21.0, width: 7.5 },
};

function pickWeighted(mix) {
  let r = Math.random();
  const entries = [
    ["car", mix.car],
    ["suv", mix.suv],
    ["taxi", mix.taxi],
    ["van", mix.van],
    ["truck", mix.truck],
    ["bus", mix.bus],
    ["police", mix.police],
    ["ambulance", mix.ambulance],
  ];
  for (const [k, w] of entries) {
    r -= w;
    if (r <= 0) {
      if (k === "car") {
        const pick = Math.random();
        return pick < 0.36 ? "ev" : pick < 0.68 ? "fastback" : "hatchback";
      }
      if (k === "suv") return Math.random() < 0.68 ? "suv" : "pickup";
      return k;
    }
  }
  return "ev";
}

export function createTrafficManager(scene, world, isMobile = false) {
  const root = new T.Group();
  root.name = "CambridgeTraffic";
  scene.add(root);

  let enabled = true;
  const initDate = new Date();
  initDate.setHours(11, 0, 0, 0);
  let simDate = initDate; // Default to today at 11:00 AM (bright daytime!)
  let currentDemand = estimateCambridgeTraffic(2187, -4507, simDate, "day");
  let lastDemandUpdate = 0;

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const templateCache = new Map();
  const templatePending = new Set();

  const vehicles = [];
  const bikes = [];
  const peds = [];
  let nextSeed = 100;

  // Real City of Cambridge GIS sidewalk/footpath/roadway spatial index for tidy pedestrians
  const pedSpace = createPedestrianSpace(world.streets || {}, world.collision);

  const groundY = (x, y) =>
    world.collision && typeof world.collision.getGroundHeight === "function"
      ? world.collision.getGroundHeight(x, y)
      : 0;

  function posePed(actor, x, y, heading, phase) {
    poseActor(actor, x, y, heading, phase);
    actor.position.y = groundY(x, y);
  }

  // Precompute road segments with bounding boxes, lengths & empirical daily weights
  const roadList = (world.streets?.paths || [])
    .map((p, i) => {
      const coords = p[1] || [];
      let len = 0;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < coords.length; k += 2) {
        const x = coords[k] * 0.1;
        const y = coords[k + 1] * 0.1;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (k >= 2) {
          len += Math.hypot(x - coords[k - 2] * 0.1, y - coords[k - 1] * 0.1);
        }
      }
      return {
        i,
        name: p[0] || "",
        major: p[2] || 0,
        len,
        box: p.box || [x0, y0, x1, y1],
        weight: Math.sqrt(corridorDailyMotor(p[0], p[2])),
      };
    })
    .filter((r) => r.len > 45 && Number.isFinite(r.box[0]));

  function loadTemplate(key) {
    if (templateCache.has(key) || templatePending.has(key) || typeof window === "undefined") return;
    const cfg = TRAFFIC_TEMPLATES[key];
    if (!cfg) return;
    templatePending.add(key);
    loader
      .loadAsync(cfg.url)
      .then(({ scene: gltf }) => {
        if (cfg.mode === "oc") {
          gltf.scale.setScalar(FT_PER_M);
          gltf.position.y = 0.04;
          const glassMat = new T.MeshPhysicalMaterial({
            color: 0x10202b,
            roughness: 0.08,
            metalness: 0.3,
            clearcoat: 0.9,
            transparent: true,
            opacity: 0.65,
          });
          const lampMat = new T.MeshBasicMaterial({ color: new T.Color(2.2, 2.3, 2.6) });
          const tailMat = new T.MeshStandardMaterial({
            color: 0x880a0a,
            emissive: 0xff1605,
            emissiveIntensity: 0.95,
          });
          gltf.traverse((o) => {
            if (!o.isMesh) return;
            o.castShadow = !isMobile;
            o.receiveShadow = true;
            const m = o.material;
            if (!m) return;
            if (m.name === "glass") o.material = glassMat;
            else if (m.name === "headlamp") o.material = lampMat;
            else if (m.name === "tail") o.material = tailMat;
            else if (m.name === "paint") {
              const p = new T.MeshPhysicalMaterial({
                color: 0xd8dde2,
                roughness: 0.2,
                metalness: 0.55,
                clearcoat: 0.9,
                clearcoatRoughness: 0.08,
              });
              p.name = "paint";
              o.material = p;
            }
          });
        } else {
          gltf.rotation.y = cfg.yaw || 0;
          gltf.updateMatrixWorld(true);
          const box = new T.Box3().setFromObject(gltf);
          const size = box.getSize(new T.Vector3());
          const center = box.getCenter(new T.Vector3());
          const scale = cfg.length / Math.max(size.z, 0.01);
          gltf.scale.setScalar(scale);
          gltf.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
          gltf.traverse((o) => {
            if (!o.isMesh) return;
            o.castShadow = !isMobile;
            o.receiveShadow = true;
            if (o.material && o.material.isMeshStandardMaterial && !o.material.isMeshPhysicalMaterial) {
              const m = o.material;
              o.material = new T.MeshPhysicalMaterial({
                color: m.color ? m.color.clone() : new T.Color(0xffffff),
                map: m.map || null,
                normalMap: m.normalMap || null,
                roughnessMap: m.roughnessMap || null,
                metalnessMap: m.metalnessMap || null,
                roughness: Math.min(m.roughness ?? 0.45, 0.52),
                metalness: m.metalness ?? 0.22,
                clearcoat: 0.78,
                clearcoatRoughness: 0.1,
                envMapIntensity: 1.35,
                side: m.side,
              });
            } else if (o.material) {
              o.material.envMapIntensity = 1.25;
            }
          });
        }
        templateCache.set(key, gltf);
        templatePending.delete(key);
      })
      .catch(() => {
        templatePending.delete(key);
      });
  }

  // Kick off background loading of core variety templates immediately
  function warmupTemplates() {
    for (const key of Object.keys(TRAFFIC_TEMPLATES)) {
      loadTemplate(key);
    }
  }

  function nearbyRoads(px, py) {
    const out = [];
    let totalW = 0;
    for (let k = 0; k < roadList.length; k++) {
      const r = roadList[k];
      const b = r.box;
      if (px + SPAWN_MAX_FT < b[0] || px - SPAWN_MAX_FT > b[2] || py + SPAWN_MAX_FT < b[1] || py - SPAWN_MAX_FT > b[3]) {
        continue;
      }
      out.push(r);
      totalW += r.weight;
    }
    return { list: out, totalW };
  }

  function pickRoad(pool) {
    if (!pool.list.length) return null;
    let r = Math.random() * pool.totalW;
    for (let i = 0; i < pool.list.length; i++) {
      r -= pool.list[i].weight;
      if (r <= 0) return pool.list[i];
    }
    return pool.list[pool.list.length - 1];
  }

  function makeVehicleMesh(typeKey) {
    const cfg = TRAFFIC_TEMPLATES[typeKey] || TRAFFIC_TEMPLATES.ev;
    const holder = new T.Group();
    const tpl = templateCache.get(typeKey);
    const wheels = [];

    if (tpl) {
      const clone = tpl.clone(true);
      const paintColor = CAR_PAINTS[Math.floor(Math.random() * CAR_PAINTS.length)];
      clone.traverse((o) => {
        if (/wheel(front|rear)(left|right)$/i.test(o.name)) wheels.push(o);
        if (cfg.recolor && o.isMesh && o.material?.name === "paint") {
          o.material = o.material.clone();
          o.material.color.setHex(paintColor);
        }
      });
      holder.add(clone);
    } else {
      // Lightweight fallback while template finishes downloading
      loadTemplate(typeKey);
      const fallback = createActor(typeKey === "bus" ? "bus" : typeKey === "truck" ? "truck" : "car", nextSeed++);
      holder.add(fallback);
    }

    holder.add(createContactShadow(cfg.width, cfg.length));

    // Compact headlight halos shown at night / dusk / rain
    const halos = [];
    for (const s of [-1, 1]) {
      const h = createLightHaloSprite(0xfff1cf, 2.4, 1.6);
      h.sprite.position.set(s * (cfg.width * 0.36), 2.4, -cfg.length * 0.49);
      h.sprite.visible = false;
      holder.add(h.sprite);
      halos.push(h.sprite);
    }

    return { holder, cfg, wheels, halos };
  }

  function trySpawnVehicle(px, py, pool) {
    const road = pickRoad(pool);
    if (!road || road.len < 45) return false;

    const dir = Math.random() < 0.5 ? 1 : -1;
    const d = Math.random() * road.len;
    const pos = { i: road.i, d, dir };
    const s = world.nav.sample(pos);
    const heading = Math.atan2(s.dx, s.dy);
    const laneOffset = road.major === 0 ? 4.8 : 6.4;
    const wx = s.x + Math.cos(heading) * laneOffset;
    const wy = s.y - Math.sin(heading) * laneOffset;

    const distToPlayer = Math.hypot(wx - px, wy - py);
    if (distToPlayer < SPAWN_MIN_FT || distToPlayer > SPAWN_MAX_FT) return false;

    // Ensure clear spacing from existing AI vehicles
    for (const v of vehicles) {
      if (Math.hypot(v.x - wx, v.y - wy) < 38) return false;
    }

    const typeKey = pickWeighted(currentDemand.vehicleMix);
    const built = makeVehicleMesh(typeKey);
    const baseSpeedFps =
      road.major === 1 ? 36 + Math.random() * 11 : road.major === 2 ? 28 + Math.random() * 8 : 20 + Math.random() * 6;
    const cruiseFps = typeKey === "bus" || typeKey === "truck" ? baseSpeedFps * 0.82 : baseSpeedFps;

    const agent = {
      typeKey,
      pos,
      x: wx,
      y: wy,
      heading,
      laneOffset,
      speed: cruiseFps * 0.7,
      cruiseSpeed: cruiseFps,
      stoppedTimer: 0,
      length: built.cfg.length,
      width: built.cfg.width,
      mesh: built.holder,
      wheels: built.wheels,
      halos: built.halos,
    };
    agent.mesh.position.set(wx, groundY(wx, wy), -wy);
    agent.mesh.rotation.y = -heading;
    root.add(agent.mesh);
    vehicles.push(agent);
    return true;
  }

  function trySpawnBike(px, py, pool) {
    const road = pickRoad(pool);
    if (!road || road.len < 45) return false;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const d = Math.random() * road.len;
    const pos = { i: road.i, d, dir };
    const s = world.nav.sample(pos);
    const heading = Math.atan2(s.dx, s.dy);
    const laneOffset = road.major === 0 ? 8.5 : 11.5;
    const wx = s.x + Math.cos(heading) * laneOffset;
    const wy = s.y - Math.sin(heading) * laneOffset;

    const dist = Math.hypot(wx - px, wy - py);
    if (dist < 110 || dist > SPAWN_MAX_FT - 80) return false;
    if (world.collision.inside(wx, wy, 0)) return false;

    const actor = createActor("bike", nextSeed++);
    upgradeCityGroupToPBR(actor, false);
    root.add(actor);
    const speed = 15 + Math.random() * 6; // ~10-14 mph
    const agent = {
      pos,
      x: wx,
      y: wy,
      heading,
      laneOffset,
      speed,
      cruiseSpeed: speed,
      phase: Math.random(),
      actor,
    };
    poseActor(actor, wx, wy, heading, agent.phase);
    actor.position.y = groundY(wx, wy);
    bikes.push(agent);
    return true;
  }

  function trySpawnPed(px, py, pool) {
    const road = pickRoad(pool);
    if (!road || road.len < 40) return false;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const d = Math.random() * road.len;
    const pos = { i: road.i, d, dir };
    const s = world.nav.sample(pos);
    const heading = Math.atan2(s.dx, s.dy);

    // Locate the EXACT concrete sidewalk polygon beside this road (never in traffic lanes!)
    let side = Math.random() < 0.5 ? 1 : -1;
    let sw = pedSpace.findSidewalkOffset(s.x, s.y, heading, side);
    if (!sw) {
      side = -side;
      sw = pedSpace.findSidewalkOffset(s.x, s.y, heading, side);
    }
    if (!sw) return false;

    const wx = sw.x;
    const wy = sw.y;
    const dist = Math.hypot(wx - px, wy - py);
    if (dist < 60 || dist > 520) return false;

    const actor = createActor("ped", nextSeed++);
    upgradeCityGroupToPBR(actor, false);
    root.add(actor);
    const speed = 3.6 + Math.random() * 1.7; // ~2.5-3.6 mph walking speed
    const agent = {
      mode: "sidewalk", // "sidewalk" | "waiting_crosswalk" | "crosswalk"
      pos,
      side,
      absOffset: sw.absOffset,
      x: wx,
      y: wy,
      heading,
      speed,
      cruiseSpeed: speed,
      phase: Math.random(),
      actor,
      cross: null,
      waitTimer: 0,
    };
    posePed(actor, wx, wy, heading, agent.phase);
    peds.push(agent);
    return true;
  }

  function isCrosswalkClear(cross, playerSpec, playerState) {
    const midX = (cross.startX + cross.endX) * 0.5;
    const midY = (cross.startY + cross.endY) * 0.5;

    // Yield to player's moving vehicle if approaching the crosswalk
    if (playerSpec.category === "wheeled") {
      const dxP = midX - playerState.x;
      const dyP = midY - playerState.y;
      const distP = Math.hypot(dxP, dyP);
      const pSpd = Math.hypot(playerState.vx || 0, playerState.vy || 0);
      if (distP < 24) return false;
      if (distP < 64 && pSpd > 3) {
        const approach = (dxP * (playerState.vx || 0) + dyP * (playerState.vy || 0)) / (distP * pSpd);
        if (approach > 0.35) return false;
      }
    }

    // Yield to oncoming AI vehicles approaching the crosswalk
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const dx = midX - v.x;
      const dy = midY - v.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 22) return false;
      if (dist < 56 && v.speed > 3) {
        const vx = Math.sin(v.heading);
        const vy = Math.cos(v.heading);
        if ((dx * vx + dy * vy) / dist > 0.4) return false;
      }
    }
    return true;
  }

  function advanceAlongNav(agent, distFt) {
    const prev = agent.pos;
    const next = world.nav.advance(prev, distFt);
    // If clamped at a dead end, flip direction cleanly
    if (next.i === prev.i && Math.abs(next.d - prev.d) < 0.01 && distFt > 0.05) {
      agent.pos = { i: next.i, d: next.d, dir: -next.dir };
    } else {
      agent.pos = next;
    }
    return world.nav.sample(agent.pos);
  }

  function clearAll() {
    for (const v of vehicles) root.remove(v.mesh);
    vehicles.length = 0;
    for (const b of bikes) disposeActor(b.actor);
    bikes.length = 0;
    for (const p of peds) disposeActor(p.actor);
    peds.length = 0;
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    root.visible = enabled;
    if (!enabled) clearAll();
    else warmupTemplates();
    return enabled;
  }

  function setDateTime(nextDate) {
    if (nextDate instanceof Date && !Number.isNaN(nextDate.getTime())) {
      simDate = new Date(nextDate.getTime());
      lastDemandUpdate = 0;
    }
    return simDate;
  }

  // Exact 2D Oriented Bounding Box (OBB) SAT collision between player & AI vehicles
  // with realistic mass-weighted momentum transfer, zero invisible circle bloat, and impact sparks!
  const AI_MASS_LBS = {
    ev: 3900, fastback: 3500, hatchback: 3100, suv: 4900, pickup: 5400,
    taxi: 3600, police: 4600, van: 6400, ambulance: 11200, truck: 16500, bus: 29000,
  };

  function testOBB(ax, ay, aSin, aCos, aHL, aHW, bx, by, bSin, bCos, bHL, bHW) {
    const dx = ax - bx;
    const dy = ay - by;
    // 4 separating axes: A-fwd, A-right, B-fwd, B-right
    const axes = [
      [aSin, aCos],
      [aCos, -aSin],
      [bSin, bCos],
      [bCos, -bSin],
    ];
    let minOverlap = Infinity;
    let bestNx = 0;
    let bestNy = 0;
    for (let k = 0; k < 4; k++) {
      const [ux, uy] = axes[k];
      const projA = Math.abs(aSin * ux + aCos * uy) * aHL + Math.abs(aCos * ux - aSin * uy) * aHW;
      const projB = Math.abs(bSin * ux + bCos * uy) * bHL + Math.abs(bCos * ux - bSin * uy) * bHW;
      const dist = dx * ux + dy * uy;
      const overlap = projA + projB - Math.abs(dist);
      if (overlap <= 0) return null;
      if (overlap < minOverlap) {
        minOverlap = overlap;
        const sgn = dist >= 0 ? 1 : -1;
        bestNx = ux * sgn;
        bestNy = uy * sgn;
      }
    }
    return { overlap: minOverlap, nx: bestNx, ny: bestNy };
  }

  function resolvePlayerCollisions(playerSpec, playerState) {
    if (!enabled || playerSpec.category !== "wheeled") return 0;
    const pHL = playerSpec.length * 0.48;
    const pHW = playerSpec.width * 0.48;
    const pSin = Math.sin(playerState.yaw);
    const pCos = Math.cos(playerState.yaw);
    const pRad = Math.hypot(pHL, pHW);
    const pMass = playerSpec.massLbs || 4000;
    let maxImpact = 0;

    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const vHL = v.length * 0.48;
      const vHW = v.width * 0.48;
      const broad = pRad + Math.hypot(vHL, vHW);
      if (Math.abs(playerState.x - v.x) > broad || Math.abs(playerState.y - v.y) > broad) continue;

      const vSin = Math.sin(v.heading);
      const vCos = Math.cos(v.heading);
      const hit = testOBB(playerState.x, playerState.y, pSin, pCos, pHL, pHW, v.x, v.y, vSin, vCos, vHL, vHW);
      if (!hit) continue;

      const vMass = AI_MASS_LBS[v.typeKey] || 4000;
      const totalMass = pMass + vMass;
      const pShare = vMass / totalMass; // heavier player pushes lighter AI car cleanly!
      const vShare = pMass / totalMass;

      playerState.x += hit.nx * hit.overlap * pShare;
      playerState.y += hit.ny * hit.overlap * pShare;
      v.x -= hit.nx * hit.overlap * vShare;
      v.y -= hit.ny * hit.overlap * vShare;
      v.mesh.position.set(v.x, 0, -v.y);

      const vVx = vSin * v.speed;
      const vVy = vCos * v.speed;
      const relVx = playerState.vx - vVx;
      const relVy = playerState.vy - vVy;
      const vn = relVx * hit.nx + relVy * hit.ny;
      if (vn < 0) {
        const impact = -vn;
        if (impact > maxImpact) maxImpact = impact;
        const impulse = -(1.12 * vn); // low realistic restitution (0.12)
        playerState.vx += impulse * pShare * hit.nx;
        playerState.vy += impulse * pShare * hit.ny;
        playerState.pitchVel += Math.min(1.0, impact * 0.025 * pShare);
        if (impact > 8) {
          playerState.sparkIntensity = Math.max(playerState.sparkIntensity || 0, Math.min(1, impact * 0.045));
          playerState.sparkX = (playerState.x + v.x) * 0.5;
          playerState.sparkY = (playerState.y + v.y) * 0.5;
          playerState.shakeIntensity = Math.max(playerState.shakeIntensity || 0, Math.min(0.85, impact * 0.024));
        }
        v.speed = Math.max(0, v.speed * 0.25);
        v.stoppedTimer = 2.4;
      }
    }

    // Gentle cyclist collision & swerve-away so cyclists don't ghost through the player's car
    for (let i = 0; i < bikes.length; i++) {
      const b = bikes[i];
      const broad = pRad + 2.5;
      if (Math.abs(b.x - playerState.x) > broad || Math.abs(b.y - playerState.y) > broad) continue;
      const hit = testOBB(b.x, b.y, 0, 1, 1.8, 1.4, playerState.x, playerState.y, pSin, pCos, pHL, pHW);
      if (!hit) continue;
      b.x += hit.nx * (hit.overlap + 0.5);
      b.y += hit.ny * (hit.overlap + 0.5);
      b.speed = 0;
      poseActor(b.actor, b.x, b.y, b.heading, b.phase);
      const relSpd = Math.hypot(playerState.vx, playerState.vy);
      if (relSpd > maxImpact) maxImpact = Math.min(14, relSpd * 0.45);
    }
    return maxImpact;
  }

  function update(dt, nowMs, playerSpec, playerState, weatherId) {
    if (!enabled) return currentDemand;
    warmupTemplates();

    const px = playerState.x;
    const py = playerState.y;

    // Refresh Cambridge empirical demand estimate periodically
    if (nowMs - lastDemandUpdate > 1200) {
      lastDemandUpdate = nowMs;
      currentDemand = estimateCambridgeTraffic(px, py, simDate, weatherId);
    }

    const mobileScale = isMobile ? 0.55 : 1.0;
    const maxV = Math.round(currentDemand.targetVehicles * mobileScale);
    const maxB = Math.round(currentDemand.targetBikes * mobileScale);
    const maxP = Math.round(currentDemand.targetPeds * mobileScale);
    const showLights = currentDemand.isNight || weatherId === "blueHourEmber" || weatherId === "rain";

    // Despawn out-of-range or excess agents when user switches to a quieter time of day
    for (let i = vehicles.length - 1; i >= 0; i--) {
      const v = vehicles[i];
      if (Math.hypot(v.x - px, v.y - py) > DESPAWN_FT || vehicles.length > maxV + 4) {
        root.remove(v.mesh);
        vehicles.splice(i, 1);
      }
    }
    for (let i = bikes.length - 1; i >= 0; i--) {
      const b = bikes[i];
      if (Math.hypot(b.x - px, b.y - py) > DESPAWN_FT - 80 || bikes.length > maxB + 2) {
        disposeActor(b.actor);
        bikes.splice(i, 1);
      }
    }
    for (let i = peds.length - 1; i >= 0; i--) {
      const p = peds[i];
      if (Math.hypot(p.x - px, p.y - py) > 580 || peds.length > maxP + 4) {
        disposeActor(p.actor);
        peds.splice(i, 1);
      }
    }

    // Spawn incrementally (at most a few per frame so framerate stays locked at 60 FPS)
    if (vehicles.length < maxV || bikes.length < maxB || peds.length < maxP) {
      const pool = nearbyRoads(px, py);
      if (pool.list.length) {
        for (let tries = 0; tries < 4 && vehicles.length < maxV; tries++) trySpawnVehicle(px, py, pool);
        for (let tries = 0; tries < 2 && bikes.length < maxB; tries++) trySpawnBike(px, py, pool);
        for (let tries = 0; tries < 4 && peds.length < maxP; tries++) trySpawnPed(px, py, pool);
      }
    }

    // Update AI Vehicles with forward headway spacing & player yielding
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const sinH = Math.sin(v.heading);
      const cosH = Math.cos(v.heading);

      let targetSpeed = v.cruiseSpeed;
      if (v.stoppedTimer > 0) {
        v.stoppedTimer -= dt;
        targetSpeed = 0;
      } else {
        // Check player ahead in same lane
        if (playerSpec.category === "wheeled") {
          const dxP = px - v.x;
          const dyP = py - v.y;
          const aheadP = dxP * sinH + dyP * cosH;
          const sideP = Math.abs(dxP * cosH - dyP * sinH);
          const safeGap = v.length * 0.5 + playerSpec.length * 0.5 + 14;
          if (aheadP > 0 && aheadP < safeGap + 24 && sideP < (v.width + playerSpec.width) * 0.55) {
            targetSpeed = aheadP < safeGap ? 0 : Math.min(targetSpeed, v.cruiseSpeed * 0.35);
          }
        }
        // Check other AI cars ahead in same direction
        for (let j = 0; j < vehicles.length; j++) {
          if (i === j) continue;
          const o = vehicles[j];
          const dx = o.x - v.x;
          const dy = o.y - v.y;
          if (Math.abs(dx) > 60 || Math.abs(dy) > 60) continue;
          const ahead = dx * sinH + dy * cosH;
          const side = Math.abs(dx * cosH - dy * sinH);
          const gap = (v.length + o.length) * 0.5 + 14;
          if (ahead > 0 && ahead < gap + 22 && side < 6.5) {
            const dot = sinH * Math.sin(o.heading) + cosH * Math.cos(o.heading);
            if (dot > 0.5) {
              targetSpeed = ahead < gap ? 0 : Math.min(targetSpeed, o.speed);
            }
          }
        }
        // Yield politely to pedestrians currently crossing in a crosswalk ahead!
        for (let j = 0; j < peds.length; j++) {
          const p = peds[j];
          if (p.mode !== "crosswalk") continue;
          const dx = p.x - v.x;
          const dy = p.y - v.y;
          if (Math.abs(dx) > 50 || Math.abs(dy) > 50) continue;
          const ahead = dx * sinH + dy * cosH;
          const side = Math.abs(dx * cosH - dy * sinH);
          const stopDist = v.length * 0.5 + 14;
          if (ahead > 0 && ahead < stopDist + 24 && side < 12) {
            targetSpeed = ahead < stopDist ? 0 : Math.min(targetSpeed, v.cruiseSpeed * 0.25);
          }
        }
      }

      const accelRate = targetSpeed < v.speed ? 26 : 12;
      v.speed += Math.sign(targetSpeed - v.speed) * Math.min(Math.abs(targetSpeed - v.speed), accelRate * dt);

      if (v.speed > 0.05) {
        const s = advanceAlongNav(v, v.speed * dt);
        const nextHeading = Math.atan2(s.dx, s.dy);
        const hDiff = Math.atan2(Math.sin(nextHeading - v.heading), Math.cos(nextHeading - v.heading));
        v.heading += hDiff * Math.min(1, dt * 8);
        v.x = s.x + Math.cos(v.heading) * v.laneOffset;
        v.y = s.y - Math.sin(v.heading) * v.laneOffset;
        v.mesh.position.set(v.x, groundY(v.x, v.y), -v.y);
        v.mesh.rotation.y = -v.heading;
        for (const w of v.wheels) w.rotation.x -= (v.speed * dt) / 1.3;
      }

      for (const h of v.halos) h.visible = showLights;
    }

    // Update Cyclists
    for (let i = 0; i < bikes.length; i++) {
      const b = bikes[i];
      if (b.speed < b.cruiseSpeed) b.speed = Math.min(b.cruiseSpeed, b.speed + 6 * dt);
      const s = advanceAlongNav(b, b.speed * dt);
      b.heading = Math.atan2(s.dx, s.dy);
      b.x = s.x + Math.cos(b.heading) * b.laneOffset;
      b.y = s.y - Math.sin(b.heading) * b.laneOffset;
      b.phase += (b.speed * dt) / 16;
      poseActor(b.actor, b.x, b.y, b.heading, b.phase);
      b.actor.position.y = groundY(b.x, b.y);
    }

    // Update Animated Pedestrians (strictly on real GIS sidewalks & clean crosswalks!)
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];

      if (p.mode === "waiting_crosswalk" && p.cross) {
        p.waitTimer += dt;
        p.heading = Math.atan2(p.cross.endX - p.x, p.cross.endY - p.y);
        // Stand neatly at the curb looking across; start crossing once traffic clears
        if (p.waitTimer >= 0.35 && (isCrosswalkClear(p.cross, playerSpec, playerState) || p.waitTimer > 7.5)) {
          p.mode = "crosswalk";
        }
        posePed(p.actor, p.x, p.y, p.heading, 0);
        continue;
      }

      if (p.mode === "crosswalk" && p.cross) {
        const dx = p.cross.endX - p.x;
        const dy = p.cross.endY - p.y;
        const rem = Math.hypot(dx, dy);
        if (rem < 1.5) {
          // Arrived cleanly on the opposite concrete sidewalk! Re-attach to nearest road
          p.x = p.cross.endX;
          p.y = p.cross.endY;
          p.mode = "sidewalk";
          p.cross = null;
          const nearPos = world.nav.nearest(p.x, p.y, {
            dx: Math.sin(p.heading),
            dy: Math.cos(p.heading),
          });
          const ns = world.nav.sample(nearPos);
          const roadH = Math.atan2(ns.dx, ns.dy);
          const dotDir = Math.sin(roadH) * Math.sin(p.heading) + Math.cos(roadH) * Math.cos(p.heading);
          p.pos = { i: nearPos.i, d: nearPos.d, dir: dotDir >= 0 ? nearPos.dir : -nearPos.dir };
          const s2 = world.nav.sample(p.pos);
          const h2 = Math.atan2(s2.dx, s2.dy);
          const rx = Math.cos(h2);
          const ry = -Math.sin(h2);
          const signedLat = (p.x - s2.x) * rx + (p.y - s2.y) * ry;
          p.side = signedLat >= 0 ? 1 : -1;
          p.absOffset = Math.max(9, Math.min(48, Math.abs(signedLat)));
          p.heading = h2;
          posePed(p.actor, p.x, p.y, p.heading, p.phase);
          continue;
        }

        // Walk straight & briskly across the crosswalk; pause briefly if player car blocks directly ahead
        const ux = dx / rem;
        const uy = dy / rem;
        p.heading = Math.atan2(ux, uy);
        let blocked = false;
        if (playerSpec.category === "wheeled") {
          const dpx = px - p.x;
          const dpy = py - p.y;
          const aheadP = dpx * ux + dpy * uy;
          const sideP = Math.abs(dpx * uy - dpy * ux);
          if (aheadP > 0 && aheadP < 14 && sideP < 6.5) blocked = true;
        }
        if (!blocked) {
          const step = Math.min(rem, p.speed * 1.25 * dt);
          p.x += ux * step;
          p.y += uy * step;
          p.phase += step / 5.1;
        }
        posePed(p.actor, p.x, p.y, p.heading, blocked ? 0 : p.phase);
        continue;
      }

      // Mode: "sidewalk" — stay strictly inside concrete sidewalk / footpath polygons!
      const distP = Math.hypot(p.x - px, p.y - py);
      const stepSpeed = playerSpec.category === "wheeled" && distP < 12 ? 0 : p.speed;
      if (stepSpeed > 0.1) {
        const distFt = stepSpeed * dt;
        const prevPos = p.pos;
        let nextPos = world.nav.advance(prevPos, distFt);
        const hitEnd = nextPos.i === prevPos.i && Math.abs(nextPos.d - prevPos.d) < 0.01 && distFt > 0.05;

        let moved = false;
        if (!hitEnd && nextPos.i === prevPos.i) {
          const s = world.nav.sample(nextPos);
          const nextH = Math.atan2(s.dx, s.dy);
          const sw = pedSpace.findSidewalkOffset(s.x, s.y, nextH, p.side, p.absOffset, 8);
          if (sw) {
            const jump = Math.hypot(sw.x - p.x, sw.y - p.y);
            const midX = (p.x + sw.x) * 0.5;
            const midY = (p.y + sw.y) * 0.5;
            if (jump < 8.5 && !pedSpace.isOnRoad(midX, midY)) {
              p.pos = nextPos;
              p.absOffset += (sw.absOffset - p.absOffset) * Math.min(1, dt * 6);
              const rx = Math.cos(nextH) * p.side;
              const ry = -Math.sin(nextH) * p.side;
              const cx = s.x + rx * p.absOffset;
              const cy = s.y + ry * p.absOffset;
              if (pedSpace.isOnSidewalk(cx, cy)) {
                p.x = cx;
                p.y = cy;
              } else {
                p.x = sw.x;
                p.y = sw.y;
                p.absOffset = sw.absOffset;
              }
              p.heading = nextH;
              p.phase += distFt / 5.3;
              moved = true;
            }
          }
        }

        if (!moved) {
          // Reached a street corner or curb! Look straight ahead for a valid crosswalk to the opposite sidewalk
          const cw = pedSpace.findCrosswalk(p.x, p.y, p.heading);
          if (cw) {
            p.mode = "waiting_crosswalk";
            p.cross = cw;
            p.waitTimer = 0;
          } else {
            // No crosswalk straight across — stay neatly on the sidewalk by turning back
            p.pos = { i: prevPos.i, d: prevPos.d, dir: -prevPos.dir };
            p.side = -p.side;
            const revS = world.nav.sample(p.pos);
            p.heading = Math.atan2(revS.dx, revS.dy);
          }
        }
      }
      posePed(p.actor, p.x, p.y, p.heading, stepSpeed > 0.1 ? p.phase : 0);
    }

    return currentDemand;
  }

  return {
    update,
    resolvePlayerCollisions,
    setEnabled,
    isEnabled: () => enabled,
    setDateTime,
    getDateTime: () => simDate,
    getDemand: () => currentDemand,
    getCounts: () => ({ vehicles: vehicles.length, bikes: bikes.length, peds: peds.length }),
    getPedestrians: () => peds,
    pedSpace,
  };
}
