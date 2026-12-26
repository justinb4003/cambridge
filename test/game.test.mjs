import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import * as T from "three";
import { VEHICLES, getVehicleSpec } from "../src/vehicles/specs.js";
import { createWheeledPhysics, createDronePhysics } from "../src/vehicles/physics.js";
import { createVehicleVisual } from "../src/vehicles/models.js";
import { createCameraRig } from "../src/camera.js";
import { createCityCollision } from "../src/collision.js";
import { applyDeadzone } from "../src/input.js";
import { createNavigator } from "../open-cambridge/viewer/navigation.mjs";
import { places, streetEntry } from "../open-cambridge/viewer/places.mjs";
import { createTerrain } from "../open-cambridge/viewer/terrain.js";
import { districtSites } from "../open-cambridge/viewer/districts.mjs";
import { onAvenue } from "../open-cambridge/viewer/avenue.mjs";
import { nearMemorial } from "../open-cambridge/viewer/memorial-layer.mjs";
import { nearHarvard } from "../open-cambridge/viewer/harvard-square-data.mjs";
import { estimateCambridgeTraffic } from "../src/traffic/demand.js";
import { createTrafficManager } from "../src/traffic/manager.js";
import {
  addMappedHedges,
  upgradeLowPolyShrubs,
  upgradeCityGroupToPBR,
  createReflectiveWater,
  updateWaterAnimation,
  createStreetlamps,
  enrichRoadMaterials,
} from "../src/realism.js";
import { createParticleSystem } from "../src/particles.js";
import { createRoadRouter, createRouteVisuals } from "../src/missions/router.js";
import { CAMBRIDGE_LANDMARKS, getLandmarkById } from "../src/landmarks/labels.js";
import { CAMBRIDGE_MISSIONS, createMissionManager } from "../src/missions/missions.js";

function makeTestBuilding(x0, y0, x1, y1, heightFt = 30) {
  const ring = [x0 * 10, y0 * 10, x1 * 10, y0 * 10, x1 * 10, y1 * 10, x0 * 10, y1 * 10];
  const b = ["TEST-1", heightFt, "BLDG", [[ring]], 1, []];
  b.box = [x0, y0, x1, y1];
  return b;
}

test("vehicle catalog includes quadcopter and all 6 wheeled vehicles without arcade boost", () => {
  const ids = VEHICLES.map((v) => v.id);
  for (const required of ["drone", "sedan", "suv", "van", "truck", "ambulance", "firetruck"]) {
    assert.ok(ids.includes(required), `Missing vehicle: ${required}`);
  }
  const sedan = getVehicleSpec("sedan");
  assert.equal(sedan.boostSpeedMph, undefined, "Arcade boost should be removed");
  assert.ok(Array.isArray(sedan.gearRatios) && sedan.gearRatios.length >= 6);
  assert.equal(getVehicleSpec("ambulance").hasSiren, true);
  assert.equal(getVehicleSpec("firetruck").hasSiren, true);
});

test("gamepad deadzone filters stick drift and preserves polarity", () => {
  assert.equal(applyDeadzone(0.05), 0);
  assert.equal(applyDeadzone(-0.11), 0);
  assert.ok(applyDeadzone(0.8) > 0.6 && applyDeadzone(0.8) < 0.9);
  assert.equal(applyDeadzone(1), 1);
  assert.equal(applyDeadzone(-1), -1);
});

test("RWD sports fastback peels out off the line, shifts gears, and has real suspension pitch & roll", () => {
  const spec = getVehicleSpec("sedan");
  const phys = createWheeledPhysics(spec, { x: 0, y: 0, yaw: 0 });

  let maxPeelOut = 0;
  let maxGear = 1;
  let minPitch = 0; // squat under acceleration
  let peelOutInHigherGear = 0;
  for (let i = 0; i < 300; i++) {
    phys.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, null, 1.0);
    if (phys.state.peelOut > maxPeelOut) maxPeelOut = phys.state.peelOut;
    if (phys.state.gear > maxGear) maxGear = phys.state.gear;
    if (phys.state.gear >= 2 && phys.state.peelOut > peelOutInHigherGear) {
      peelOutInHigherGear = phys.state.peelOut;
    }
    if (phys.state.pitchLean < minPitch) minPitch = phys.state.pitchLean;
  }
  assert.ok(maxPeelOut > 0.15, `Full throttle 1st-gear launch should peel out rear tires (got ${maxPeelOut})`);
  assert.ok(maxGear >= 2, `Automatic gearbox should upshift under acceleration (got gear ${maxGear})`);
  assert.ok(
    peelOutInHigherGear < 0.15,
    `Car should hook up cleanly in 2nd+ gear instead of burning out constantly (got ${peelOutInHigherGear})`,
  );
  assert.ok(minPitch < -0.008, `Acceleration should squat rear suspension (got pitchLean ${minPitch})`);

  // Normal high-speed cornering should roll the suspension smoothly while staying planted
  let maxRoll = 0;
  for (let i = 0; i < 60; i++) {
    phys.step(1 / 60, { throttle: 0.4, brake: 0, steer: 1, handbrake: false }, null, 1.0);
    if (Math.abs(phys.state.rollLean) > maxRoll) maxRoll = Math.abs(phys.state.rollLean);
  }
  assert.ok(maxRoll > 0.015, `Cornering should lean suspension (got roll ${maxRoll})`);

  // Intentional handbrake turn should cleanly break rear traction for a controlled drift
  let maxDriftSlip = 0;
  for (let i = 0; i < 40; i++) {
    phys.step(1 / 60, { throttle: 0.2, brake: 0, steer: 1, handbrake: true }, null, 1.0);
    if (phys.state.lateralSlip > maxDriftSlip) maxDriftSlip = phys.state.lateralSlip;
  }
  assert.ok(maxDriftSlip > 0.15, `Handbrake turn should initiate lateral slide (got ${maxDriftSlip})`);

  // Hard ABS service braking should dive nose cleanly, decelerate strongly, and NEVER lock wheels!
  let maxDive = -1;
  let absLocked = false;
  for (let i = 0; i < 45; i++) {
    phys.step(1 / 60, { throttle: 0, brake: 1, steer: 0, handbrake: false }, null, 1.0);
    if (phys.state.pitchLean > maxDive) maxDive = phys.state.pitchLean;
    if (phys.state.wheelLock) absLocked = true;
  }
  assert.ok(maxDive > 0.008, `Hard braking should pitch nose down (got pitchLean ${maxDive})`);
  assert.equal(absLocked, false, "Electronic ABS service braking should never lock wheels into a skid");
});

test("wheeled physics collides cleanly with buildings, street trees, and fences", () => {
  const bldg = makeTestBuilding(80, 100, 120, 140, 35);
  const perimeters = {
    walls: [],
    fences: [[1, "FENCE", 0, [-100 * 10, 60 * 10, 100 * 10, 60 * 10]]], // East-West fence at y=60
  };
  const collision = createCityCollision([bldg], perimeters);
  collision.setActiveTrees([[0, 35 * 10, 14]]); // Tree at (0, 35)

  // 1. Tree trunk collision (glancing left-fender clip should block & deflect yaw)
  const car = createWheeledPhysics(getVehicleSpec("sedan"), { x: 2.6, y: 0, yaw: 0 });
  for (let i = 0; i < 180; i++) {
    car.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, collision, 1.0);
  }
  assert.equal(car.state.lastHitKind, "tree", `Should register tree hit (got ${car.state.lastHitKind}, y=${car.state.y})`);
  assert.ok(Math.abs(car.state.yaw) > 0.05, `Off-center tree impact should rotate vehicle (yaw=${car.state.yaw})`);

  // 2. Fence segment collision at y=60
  const van = createWheeledPhysics(getVehicleSpec("van"), { x: 35, y: 20, yaw: 0 });
  for (let i = 0; i < 160; i++) {
    van.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, collision, 1.0);
  }
  assert.ok(van.state.y < 60, `Van should not pass through fence at y=60 (y=${van.state.y})`);
  assert.equal(van.state.lastHitKind, "fence", `Should register fence hit (got ${van.state.lastHitKind})`);

  // 3. Fire truck building collision at y=100
  const truck = createWheeledPhysics(getVehicleSpec("firetruck"), { x: 100, y: 72, yaw: 0 });
  for (let i = 0; i < 150; i++) {
    truck.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, collision, 1.0);
  }
  assert.ok(truck.state.y < 100, `Fire truck should not penetrate building south wall (y=${truck.state.y})`);
});

test("drone climbs, flies in stabilized & acro modes, and lands on rooftops", () => {
  const bldg = makeTestBuilding(80, 80, 120, 120, 30);
  const collision = createCityCollision([bldg]);
  const spec = getVehicleSpec("drone");
  const drone = createDronePhysics(spec, { x: 100, y: 100, yaw: 0 });
  drone.state.alt = 45;

  for (let i = 0; i < 120; i++) {
    drone.step(1 / 60, { throttle: -1, yaw: 0, pitch: 0, roll: 0 }, collision);
  }
  assert.ok(drone.state.onRoof, "Drone should land on building rooftop");
  assert.ok(Math.abs(drone.state.alt - (30 + spec.radius)) < 0.2);

  for (let i = 0; i < 60; i++) {
    drone.step(1 / 60, { throttle: 1, yaw: 0, pitch: 0, roll: 0 }, collision);
  }
  assert.ok(drone.state.alt > 45);

  assert.equal(drone.toggleFlightMode(), "acro");
  for (let i = 0; i < 30; i++) {
    drone.step(1 / 60, { throttle: 0.4, yaw: 0, pitch: 1, roll: 0.5 }, collision);
  }
  assert.ok(Math.abs(drone.state.pitch) > 0.2 || Math.abs(drone.state.roll) > 0.2);
  assert.equal(drone.toggleFlightMode(), "stabilized");
});

test("real Open Cambridge city data (buildings, fences, walls & trees): all 7 vehicles simulate cleanly", () => {
  const sites = JSON.parse(zlib.gunzipSync(fs.readFileSync("open-cambridge/walk/sites.dat")));
  const streets = JSON.parse(zlib.gunzipSync(fs.readFileSync("open-cambridge/walk/streets.json.gz")));
  const perimeters = JSON.parse(zlib.gunzipSync(fs.readFileSync("open-cambridge/walk/ancillaries.json.gz")));

  for (const b of sites.B) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const poly of b[3]) {
      const r = poly[0];
      for (let i = 0; i < r.length; i += 2) {
        x0 = Math.min(x0, r[i] * 0.1);
        y0 = Math.min(y0, r[i + 1] * 0.1);
        x1 = Math.max(x1, r[i] * 0.1);
        y1 = Math.max(y1, r[i + 1] * 0.1);
      }
    }
    b.box = [x0, y0, x1, y1];
  }

  const nav = createNavigator(streets.paths);
  const collision = createCityCollision(sites.B, perimeters);
  const camera = new T.PerspectiveCamera(65, 16 / 9, 0.3, 2800);
  const rig = createCameraRig(camera);

  const central = nav.sample(streetEntry(nav, places.find((p) => p.id === "central")));
  const nearbyTrees = streets.trees.filter(
    (p) => Math.abs(p[0] * 0.1 - central.x) < 420 && Math.abs(p[1] * 0.1 - central.y) < 420,
  );
  collision.setActiveTrees(nearbyTrees.slice(0, 145));

  const spawn = { x: central.x, y: central.y, yaw: Math.atan2(central.dx, central.dy) };

  for (const spec of VEHICLES) {
    const visual = createVehicleVisual(spec);
    const phys =
      spec.category === "drone" ? createDronePhysics(spec, spawn) : createWheeledPhysics(spec, spawn);

    for (let i = 0; i < 90; i++) {
      const ctrl =
        spec.category === "drone"
          ? { throttle: 0.4, yaw: 0.2, pitch: 0.8, roll: 0.1 }
          : { throttle: 1, brake: 0, steer: 0.12, handbrake: false };
      phys.step(1 / 60, ctrl, collision, 1.0);
      phys.applyToObject(visual.root);
      phys.state.sirenOn = Boolean(spec.hasSiren);
      visual.updateVisuals(1 / 60, phys.state);

      for (const mode of ["third", "first"]) {
        rig.setMode(mode);
        visual.setFirstPerson(mode === "first");
        rig.update(
          1 / 60,
          spec,
          phys.state,
          visual.root,
          { dx: 0, dy: 0, wheel: 0, padX: 0, padY: 0, dragging: false },
          false,
          collision,
        );
        assert.ok(
          Number.isFinite(camera.position.x) &&
            Number.isFinite(camera.position.y) &&
            Number.isFinite(camera.position.z),
          `Camera valid for ${spec.id} in ${mode} person`,
        );
      }
    }
    assert.ok(phys.state.speedMph > 5, `${spec.id} should accelerate cleanly on Mass Ave (speed=${phys.state.speedMph})`);
  }

  // Test Cambridge date/time traffic & pedestrian demand model + live AI manager
  const wedPmRush = estimateCambridgeTraffic(2187, -4507, new Date(2026, 9, 14, 17, 30), "day");
  const lateNight = estimateCambridgeTraffic(2187, -4507, new Date(2026, 9, 14, 3, 0), "day");
  const xmasNight = estimateCambridgeTraffic(2187, -4507, new Date(2026, 11, 25, 20, 30), "day");
  const harvardSat = estimateCambridgeTraffic(-1872, -1612, new Date(2026, 4, 16, 14, 0), "day");
  const kendallSat = estimateCambridgeTraffic(5950, -5650, new Date(2026, 4, 16, 14, 0), "day");

  assert.ok(wedPmRush.targetVehicles > lateNight.targetVehicles * 2, "PM rush should have much higher traffic than 3 AM");
  assert.ok(wedPmRush.targetVehicles > xmasNight.targetVehicles * 1.5, "Christmas night should be quieter than weekday PM rush");
  assert.ok(harvardSat.targetPeds > kendallSat.targetPeds, "Harvard Sq Saturday should be busier with pedestrians than Kendall Sq weekend");

  const scene = new T.Scene();
  const mockWorld = { streets, nav, collision };
  const tm = createTrafficManager(scene, mockWorld, false);
  tm.setDateTime(new Date(2026, 9, 14, 17, 30));
  const sedanSpec = getVehicleSpec("sedan");
  const fakePlayer = { x: central.x, y: central.y, vx: 0, vy: 0, yaw: 0, pitchVel: 0 };
  for (let i = 0; i < 45; i++) {
    tm.update(1 / 60, i * 2000, sedanSpec, fakePlayer, "day");
  }
  const counts = tm.getCounts();
  assert.ok(counts.vehicles > 0, `AI traffic should spawn vehicles on Mass Ave (got ${counts.vehicles})`);
  assert.ok(counts.peds > 0, `Sidewalk pedestrians should spawn in Central Sq (got ${counts.peds})`);

  tm.setEnabled(false);
  assert.equal(tm.getCounts().vehicles, 0, "Disabling traffic should clear active vehicles");
  assert.equal(tm.getCounts().peds, 0, "Disabling traffic should clear active pedestrians");
});

test("all 6 wheeled vehicles have bespoke 1st-person dashboards with steering & camera seating", () => {
  const wheeled = VEHICLES.filter((v) => v.category === "wheeled");
  assert.equal(wheeled.length, 6);
  const styles = new Set();

  for (const spec of wheeled) {
    const visual = createVehicleVisual(spec);
    assert.ok(visual.cockpit?.dashGroup, `${spec.id} should have cockpit dashGroup`);
    assert.ok(visual.cockpit?.steeringWheel, `${spec.id} should have 3D steering wheel`);
    assert.equal(visual.cockpit.dashGroup.visible, false, `${spec.id} cockpit should start hidden in 3rd-person`);
    styles.add(visual.cockpit.theme.style);

    visual.setFirstPerson(true);
    assert.equal(visual.cockpit.dashGroup.visible, true, `${spec.id} cockpit should appear in 1st-person`);

    const state = {
      speedMph: 48,
      rpm: spec.peakTorqueRpm,
      rpmNorm: 0.72,
      gear: 3,
      gearLabel: "3",
      steerAngle: 0.35,
      pitchLean: 0.02,
      rollLean: -0.03,
      heave: 0.05,
      headlightsOn: true,
      braking: true,
      sirenOn: Boolean(spec.hasSiren),
      isDark: true,
      isRaining: true,
      roadMu: 0.72,
      streetName: "Massachusetts Ave",
      simDate: new Date(2026, 9, 14, 17, 30),
      yaw: 0.8,
      x: 100,
      y: 200,
    };
    visual.updateVisuals(0.05, state);
    assert.ok(
      visual.cockpit.steeringWheel.rotation.z < -0.5,
      `${spec.id} steering wheel should rotate with steerAngle`,
    );

    // Steering wheel must sit comfortably forward of camera near plane (0.3 ft)
    const wheelDistZ = spec.fpvOffset[2] - visual.cockpit.steeringWheel.position.z;
    assert.ok(wheelDistZ > 0.8 && wheelDistZ < 2.0, `${spec.id} wheel distance should be well framed (${wheelDistZ})`);

    visual.setFirstPerson(false);
    assert.equal(visual.cockpit.dashGroup.visible, false, `${spec.id} cockpit should hide in 3rd-person`);
  }

  assert.equal(styles.size, 6, "Each of the 6 wheeled vehicles should have its own distinct dashboard style");
});

test("pedestrians stay strictly on real Cambridge GIS sidewalks and crosswalks, and hedges use lush geometry", () => {
  const sites = JSON.parse(zlib.gunzipSync(fs.readFileSync("open-cambridge/walk/sites.dat")).toString("utf8"));
  const streets = JSON.parse(zlib.gunzipSync(fs.readFileSync("open-cambridge/walk/streets.json.gz")));
  const perimeters = JSON.parse(zlib.gunzipSync(fs.readFileSync("open-cambridge/walk/ancillaries.json.gz")));
  const nav = createNavigator(streets.paths);
  const collision = createCityCollision(sites.B, perimeters);

  const scene = new T.Scene();
  const mockWorld = { streets, nav, collision };
  const tm = createTrafficManager(scene, mockWorld, false);
  tm.setDateTime(new Date(2026, 4, 16, 14, 0)); // Busy Saturday afternoon

  const central = nav.sample(streetEntry(nav, places.find((p) => p.id === "central")));
  const sedanSpec = getVehicleSpec("sedan");
  const fakePlayer = { x: central.x, y: central.y, vx: 0, vy: 0, yaw: 0, pitchVel: 0 };

  let sidewalkChecks = 0;
  let roadViolations = 0;
  let crosswalkChecks = 0;

  for (let frame = 0; frame < 360; frame++) {
    tm.update(1 / 30, frame * 1500, sedanSpec, fakePlayer, "day");
    for (const p of tm.getPedestrians()) {
      if (p.mode === "crosswalk") {
        assert.ok(p.cross, "Crosswalk pedestrian must have active crosswalk target");
        assert.ok(tm.pedSpace.isOnSidewalk(p.cross.endX, p.cross.endY), "Crosswalk destination must be a real sidewalk");
        crosswalkChecks++;
      } else {
        sidewalkChecks++;
        if (!tm.pedSpace.isOnSidewalk(p.x, p.y) || tm.pedSpace.isOnRoad(p.x, p.y)) {
          roadViolations++;
        }
      }
    }
  }

  assert.ok(tm.getCounts().peds >= 6, `Should spawn pedestrians in Central Sq (got ${tm.getCounts().peds})`);
  assert.ok(sidewalkChecks > 500, `Should validate many pedestrian frames (got ${sidewalkChecks})`);
  assert.equal(roadViolations, 0, `Zero non-crosswalk pedestrians should ever step onto asphalt (got ${roadViolations})`);

  // Verify lush botanical hedge cores on Hampshire St mapped hedges + low-poly shrub upgrader
  const hedgeGroup = new T.Group();
  let shrubCards = 0;
  const mockFlora = { shrub: () => shrubCards++ };
  const coreCount = addMappedHedges(mockFlora, hedgeGroup, perimeters, 3532, -2085, 355);
  assert.ok(coreCount > 20, `Should build lush hedge cores along Hampshire St hedges (got ${coreCount})`);
  assert.ok(shrubCards > 20, `Should emit botanical shrub foliage cards along hedges (got ${shrubCards})`);
  const coreMesh = hedgeGroup.children.find((c) => c.name === "LushHedgeCores");
  assert.ok(coreMesh && coreMesh.geometry.attributes.position.count > 120, "Hedge core should be high-detail smooth foliage");
  assert.equal(coreMesh.geometry.userData.shared, true, "Shared foliage geometry should be protected from chunk disposal");

  // Test low-poly landmark sphere bush upgrader (Harvard Yard / Widener)
  const bushGroup = new T.Group();
  const lowPolyBush = new T.InstancedMesh(new T.SphereGeometry(1, 6, 4), new T.MeshLambertMaterial(), 3);
  const m = new T.Matrix4();
  for (let i = 0; i < 3; i++) {
    lowPolyBush.setMatrixAt(i, m.makeTranslation(i * 4, 2, 0));
    lowPolyBush.setColorAt(i, new T.Color(0x4f6d34));
  }
  bushGroup.add(lowPolyBush);
  upgradeLowPolyShrubs(bushGroup);
  assert.ok(
    lowPolyBush.geometry.attributes.position.count > 120,
    "Low-poly 6x4 landmark green spheres should be upgraded to lush foliage",
  );
});

test("vehicles and drone collide with light poles, street furniture, water banks, and climb 5-inch granite curbs", () => {
  // Synthetic light pole at (0, 30), fire hydrant at (40, 30), flush grate at (80, 30),
  // Charles River bank at y >= 100, and raised concrete sidewalk (0.39 ft) at x >= 120 with road (0.00 ft) at x < 120
  const roadPoly = [[[1000, -500, 1200, -500, 1200, 500, 1000, 500]]];
  const walkPoly = [[[1200, -500, 2200, -500, 2200, 500, 1200, 500]]];
  const curbLine = [[1200, -500, 1200, 500]];
  const waterPoly = [[[-500, 1000, 500, 1000, 500, 1600, -500, 1600]]];

  const collision = createCityCollision([], null, {
    lights: [[0, 300]], // (0, 30)
    furniture: [
      ["hydrant", 400, 300, 0, 1], // (40, 30)
      ["grate", 800, 300, 0, 2], // (80, 30) - flush, should NOT block!
    ],
    water: waterPoly,
    curbs: curbLine,
    streets: { roads: roadPoly, walks: walkPoly },
  });

  // 1. Wheeled vehicle hits streetlamp pole at (0, 30)
  const carPole = createWheeledPhysics(getVehicleSpec("sedan"), { x: 0.4, y: 0, yaw: 0 });
  for (let i = 0; i < 120; i++) {
    carPole.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, collision, 1.0);
  }
  assert.equal(carPole.state.lastHitKind, "lightpole", `Should hit light pole (got ${carPole.state.lastHitKind})`);

  // 2. Drone at 16 ft altitude collides with the 23.5 ft light pole, but flies freely over water!
  const drone = createDronePhysics(getVehicleSpec("drone"), { x: 0, y: 12, yaw: 0 });
  drone.state.alt = 16;
  const poleHit = collision.resolveDrone(0, 28, 16, 0, 29.8, 16, 0, 20, 0, 1.5);
  assert.equal(poleHit.hit, true, "Drone at 16 ft should collide with 23.5 ft streetlamp pole");
  const overWater = collision.resolveDrone(0, 110, 16, 0, 120, 16, 0, 20, 0, 1.5);
  assert.equal(overWater.hit, false, "Drone should fly freely over the Charles River");

  // 3. Fire hydrant blocks car; flush street grate lets car pass cleanly
  const carHydrant = createWheeledPhysics(getVehicleSpec("sedan"), { x: 40, y: 0, yaw: 0 });
  for (let i = 0; i < 120; i++) {
    carHydrant.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, collision, 1.0);
  }
  assert.equal(carHydrant.state.lastHitKind, "hydrant", `Should hit fire hydrant (got ${carHydrant.state.lastHitKind})`);

  const carGrate = createWheeledPhysics(getVehicleSpec("sedan"), { x: 80, y: 0, yaw: 0 });
  for (let i = 0; i < 160; i++) {
    carGrate.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, collision, 1.0);
  }
  assert.ok(carGrate.state.y > 45, `Car should roll cleanly over flush grate (y=${carGrate.state.y})`);
  assert.equal(carGrate.state.lastHitKind, null, "Flush grate should not trigger solid collision");

  // 4. Water seawall prevents driving into Charles River
  const carWater = createWheeledPhysics(getVehicleSpec("suv"), { x: 0, y: 78, yaw: 0 });
  for (let i = 0; i < 120; i++) {
    carWater.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, collision, 1.0);
  }
  assert.ok(carWater.state.y < 100, `SUV should stop at riverbank (y=${carWater.state.y})`);
  assert.equal(carWater.state.lastHitKind, "water", `Should register water bank stop (got ${carWater.state.lastHitKind})`);

  // 5. Climbing the 5-inch granite curb from road (x=110) onto raised sidewalk (x=135)
  assert.equal(collision.getGroundHeight(110, 0), 0);
  assert.equal(collision.getGroundHeight(135, 0), 0.39);
  const carCurb = createWheeledPhysics(getVehicleSpec("suv"), { x: 108, y: 0, yaw: Math.PI / 2 });
  let maxHeaveVel = 0;
  let sawCurb = false;
  for (let i = 0; i < 160; i++) {
    carCurb.step(1 / 60, { throttle: 0.65, brake: 0, steer: 0, handbrake: false }, collision, 1.0);
    if (carCurb.state.heaveVel > maxHeaveVel) maxHeaveVel = carCurb.state.heaveVel;
    if (carCurb.state.lastHitKind === "curb") sawCurb = true;
  }
  assert.ok(sawCurb, "Climbing onto raised sidewalk should register curb bump");
  assert.ok(maxHeaveVel > 0.3, `Climbing 5-inch curb should kick suspension heave (got ${maxHeaveVel})`);
  assert.ok(carCurb.state.alt > 0.32, `Vehicle on sidewalk should ride up at ~0.39 ft (got ${carCurb.state.alt})`);
});

test("OBB glancing wall slide glides smoothly without pinball bouncing, and GPS router + campus missions work on real streets", () => {
  // 1. Glancing scrape along a building wall should preserve forward glide & avoid wild bounce
  const wallBldg = makeTestBuilding(12, -20, 40, 220, 35);
  const col = createCityCollision([wallBldg]);
  const car = createWheeledPhysics(getVehicleSpec("sedan"), { x: 6, y: 0, yaw: 0.25 }); // angled 14 deg into wall
  car.state.vx = Math.sin(0.25) * 45;
  car.state.vy = Math.cos(0.25) * 45;
  for (let i = 0; i < 60; i++) {
    car.step(1 / 60, { throttle: 0.5, brake: 0, steer: 0, handbrake: false }, col, 1.0);
  }
  assert.ok(car.state.y > 28, `Glancing scrape should slide forward cleanly along building (y=${car.state.y})`);
  assert.ok(Math.abs(car.state.yawRate) < 2.2, `Wall slide should not spin wildly (yawRate=${car.state.yawRate})`);

  // 2. Real Open Cambridge road-graph A* GPS routing + 6 university missions + 24 landmarks
  const streets = JSON.parse(zlib.gunzipSync(fs.readFileSync("open-cambridge/walk/streets.json.gz")));
  const router = createRoadRouter(streets.paths);
  assert.ok(router.nodeCount > 500, `Router should index Cambridge street nodes (got ${router.nodeCount})`);

  const central = getLandmarkById("central_sq");
  const widener = getLandmarkById("widener");
  const stata = getLandmarkById("mit_stata");
  assert.ok(central && widener && stata && CAMBRIDGE_LANDMARKS.length >= 20);

  const route = router.computeRoute(central.x, central.y, widener.x, widener.y, false);
  assert.ok(route.points.length >= 8, `Central Sq -> Widener should follow street graph (pts=${route.points.length})`);
  assert.ok(route.distanceFt > 3000 && route.distanceFt < 9000, `Realistic Mass Ave distance (got ${Math.round(route.distanceFt)} ft)`);

  // Verify all 6 education missions resolve valid landmarks, compute routes, and complete cleanly
  const scene = new T.Scene();
  const routeVisuals = createRouteVisuals(scene);
  let completedResult = null;
  let checkpointHits = 0;
  const mm = createMissionManager(router, routeVisuals, {
    onCheckpoint: () => checkpointHits++,
    onComplete: (res) => {
      completedResult = res;
    },
  });
  assert.equal(CAMBRIDGE_MISSIONS.length, 8);
  assert.ok(CAMBRIDGE_MISSIONS.some((m) => m.role === "undergrad"), "Should include Undergrad missions");
  assert.ok(CAMBRIDGE_MISSIONS.some((m) => m.role === "parent"), "Should include Visiting Parent missions");
  for (const m of CAMBRIDGE_MISSIONS) {
    assert.ok(m.roleLabel, `Mission ${m.id} should have a roleLabel`);
    for (const stop of m.stops) {
      assert.ok(getLandmarkById(stop.landmarkId), `Mission ${m.id} stop ${stop.landmarkId} must exist`);
    }
  }

  // Play through Cross-Registration Dash mission checkpoints
  const active = mm.startMission("undergrad_crossreg", central.x, central.y, false);
  assert.ok(active && active.route.points.length >= 2);
  const spec = getVehicleSpec("sedan");
  const s1 = active.stops[0];
  mm.update(1, 2000, spec, { x: s1.x, y: s1.y, alt: 0 }, 0);
  assert.equal(checkpointHits, 1, "Reaching stop 1 should advance checkpoint");
  const s2 = active.stops[1];
  mm.update(1, 4000, spec, { x: s2.x, y: s2.y, alt: 0 }, 0);
  assert.ok(completedResult && completedResult.grade === "S", `Clean fast run should earn Dean's List S (got ${completedResult?.grade})`);

  // Custom free-roam GPS waypoint from clicking a floating label
  mm.setCustomWaypoint(stata, central.x, central.y, false);
  assert.equal(mm.getActiveTarget().landmarkId, "mit_stata");
  mm.cancel();
  assert.equal(mm.getActiveTarget(), null);

  // 3. Verify right-hand lane GPS placement, zero redraws while on-route, forward trimming & off-track reroute!
  const laneRouter = createRoadRouter(streets.paths, streets.roads);
  const laneRoute = laneRouter.computeRoute(central.x, central.y, widener.x, widener.y, false);
  let onRoadCount = 0;
  for (let i = 2; i < laneRoute.points.length - 2; i++) {
    if (laneRouter.isOnRoad(laneRoute.points[i][0], laneRoute.points[i][1])) onRoadCount++;
  }
  const onRoadFrac = onRoadCount / Math.max(1, laneRoute.points.length - 4);
  assert.ok(onRoadFrac > 0.85, `Right-lane GPS route should stay cleanly inside paved Cambridge asphalt (${(onRoadFrac * 100).toFixed(1)}%)`);

  const mm2 = createMissionManager(laneRouter, createRouteVisuals(scene));
  mm2.setCustomWaypoint(widener, central.x, central.y, false);
  const startPts = mm2.getStatus(central.x, central.y).remainingPoints.length;

  // Drive cleanly along the first 12 route vertices: route MUST NOT rebuild & MUST trim forward!
  let status = null;
  for (let i = 1; i <= 12; i++) {
    const pt = laneRoute.points[i];
    status = mm2.update(0.2, i * 200, spec, { x: pt[0], y: pt[1], alt: 0, yaw: 0 }, 0);
  }
  assert.equal(status.routeRebuilds, 1, `Route must NOT redraw while driving on-route (rebuilds=${status.routeRebuilds})`);
  assert.ok(
    status.remainingPoints.length < startPts - 5,
    `Passed route behind car must trim smoothly (${status.remainingPoints.length} < ${startPts})`,
  );

  // Drive 200 ft off-track for 1.5 seconds -> SHOULD trigger a clean single reroute!
  const offPt = laneRoute.points[12];
  for (let f = 0; f < 10; f++) {
    status = mm2.update(0.2, 5000 + f * 200, spec, { x: offPt[0] + 220, y: offPt[1] + 220, alt: 0, yaw: 0 }, 0);
  }
  assert.equal(status.routeRebuilds, 2, `Driving way off-track should trigger a reroute (rebuilds=${status.routeRebuilds})`);

  // 4. Regression test: upgrading Widener/Stata DataTexture MeshLambertMaterials to PBR must never throw!
  const dtGroup = new T.Group();
  const dataTex = new T.DataTexture(new Uint8Array(16 * 16 * 4).fill(180), 16, 16);
  const dtMesh = new T.Mesh(new T.BoxGeometry(10, 10, 10), new T.MeshLambertMaterial({ map: dataTex }));
  dtGroup.add(dtMesh);
  upgradeCityGroupToPBR(dtGroup, false);
  assert.equal(dtMesh.material.isMeshStandardMaterial, true, "DataTexture landmark material should upgrade cleanly to PBR");
});

test("ABS braking stops smoothly without skidding, particles stamp skids/sparks cleanly, and reflective water + streetlamps work", () => {
  // 1. Electronic ABS braking vs Space handbrake lockup
  const spec = getVehicleSpec("sedan");
  const phys = createWheeledPhysics(spec, { x: 0, y: 0, yaw: 0 });
  for (let i = 0; i < 240; i++) {
    phys.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, null, 1.0);
  }
  const cruiseMph = phys.state.speedMph;
  assert.ok(cruiseMph > 40, `Sedan should reach > 40 mph (got ${cruiseMph.toFixed(1)})`);

  let absLockedDuringStop = false;
  for (let i = 0; i < 180; i++) {
    phys.step(1 / 60, { throttle: 0, brake: 1, steer: 0.3, handbrake: false }, null, 1.0);
    if (phys.state.wheelLock) absLockedDuringStop = true;
    if (phys.state.speedMph < 3) break;
  }
  assert.equal(absLockedDuringStop, false, "ABS service braking must never lock wheels into a skid");
  assert.ok(phys.state.speedMph < 5, `ABS should bring car smoothly to a near-stop (got ${phys.state.speedMph.toFixed(1)} mph)`);

  // Handbrake from speed SHOULD still lock rear wheels for intentional drifts
  for (let i = 0; i < 120; i++) {
    phys.step(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false }, null, 1.0);
  }
  phys.step(1 / 60, { throttle: 0, brake: 0, steer: 0.6, handbrake: true }, null, 1.0);
  assert.equal(phys.state.wheelLock, true, "Space handbrake should still lock rear wheels for drifts");

  // 2. Particle system stamps skid marks, emits smoke wisps, and emits collision sparks without throwing!
  const pScene = new T.Scene();
  const particles = createParticleSystem(pScene);
  for (let i = 0; i < 10; i++) {
    particles.update(
      1 / 60,
      spec,
      {
        x: i * 1.5,
        y: i * 1.5,
        alt: 0,
        vx: 35,
        vy: 35,
        yaw: 0.7,
        peelOut: 0.7,
        lateralSlip: 0.5,
        wheelLock: true,
        sparkIntensity: i === 5 ? 0.6 : 0,
        sparkX: 8,
        sparkY: 8,
      },
      true,
    );
  }

  // 3. Reflective Charles River water overlay from real Open Cambridge sites.dat + UV animation
  const sites = JSON.parse(zlib.gunzipSync(fs.readFileSync("open-cambridge/walk/sites.dat")).toString("utf8"));
  const waterGroup = new T.Group();
  const waterMesh = createReflectiveWater(waterGroup, sites.water, 5520, -7260, 1200);
  assert.ok(waterMesh, "Charles River near MIT Great Dome should build reflective water mesh");
  assert.equal(waterMesh.material.userData.shared, true, "Shared water material should be protected from disposal");
  assert.ok(waterMesh.material.normalMap, "Water material should include procedural normalMap in Node");
  const prevOffsetX = waterMesh.material.normalMap.offset.x;
  updateWaterAnimation(1.0);
  assert.ok(waterMesh.material.normalMap.offset.x > prevOffsetX, "Water animation should smoothly scroll normal UVs");

  // 4. Night streetlamp fixture glow attaches to Open Cambridge lampHeads and skips daytime
  const lampParent = new T.Group();
  const mockHeads = [new T.Vector3(10, 22.82, -10), new T.Vector3(45, 22.82, -12)];
  assert.equal(createStreetlamps(lampParent, [], 0, 0, false, mockHeads), null, "Daytime should not add night lamp glows");
  const nightLamps = createStreetlamps(lampParent, [], 0, 0, true, mockHeads);
  assert.ok(nightLamps && nightLamps.children.length >= 2, "Night streetlamps should mount bulbs, halos & PointLights");

  // 5. Road PBR material enrichment toggles dry <-> rain cleanly
  const mockSurfaces = {
    mats: {
      pave: { mat: new T.MeshStandardMaterial() },
      walk: { mat: new T.MeshStandardMaterial() },
      grass: { mat: new T.MeshLambertMaterial() },
    },
  };
  enrichRoadMaterials(mockSurfaces, "day");
  enrichRoadMaterials(mockSurfaces, "rain");
  assert.ok(mockSurfaces.mats.pave.mat.envMapIntensity > 1.5, "Rain should boost wet asphalt sky reflections");
});

test("updated Open Cambridge 1:1 USGS terrain, district architecture, Mass Ave, Harvard Sq & Memorial Drive integrate cleanly", () => {
  const terrainJson = JSON.parse(fs.readFileSync("open-cambridge/data/terrain.json", "utf8"));
  const sites = JSON.parse(zlib.gunzipSync(fs.readFileSync("open-cambridge/walk/sites.dat")).toString("utf8"));
  const streets = JSON.parse(zlib.gunzipSync(fs.readFileSync("open-cambridge/walk/streets.json.gz")).toString("utf8"));

  const terrain = createTerrain(terrainJson, sites.water);
  assert.equal(terrain.enabled, true);

  // Real Cambridge elevation: Charles River / MIT low (~6-20 ft), Observatory / Avon Hill higher (~50-80 ft)
  const mitElev = terrain.elevationAt(5520, -7260);
  const hillElev = terrain.elevationAt(-4500, 1200);
  assert.ok(Number.isFinite(mitElev) && Number.isFinite(hillElev), "Terrain elevation must be finite");
  assert.ok(hillElev > mitElev + 15, `West Cambridge hills (${hillElev.toFixed(1)} ft) should sit above MIT/river (${mitElev.toFixed(1)} ft)`);

  // Collision + 4-wheel physics + drone landings should stay cleanly elevated on hills
  const col = createCityCollision(sites.B, null, { streets, terrain });
  const roadH = col.getGroundHeight(2188, -4507);
  assert.ok(roadH > 5, `Central Square road should sit on real NAVD88 elevation (got ${roadH.toFixed(1)} ft)`);
  const car = createWheeledPhysics(getVehicleSpec("sedan"), { x: 2188, y: -4507, alt: roadH, yaw: 0 });
  for (let i = 0; i < 30; i++) {
    car.step(1 / 60, { throttle: 0.5, brake: 0, steer: 0, handbrake: false }, col, 1.0);
  }
  assert.ok(Math.abs(car.state.alt - col.getGroundHeight(car.state.x, car.state.y)) < 1.0, "Car should ride cleanly on 1:1 hills");

  // Verify upstream Open Cambridge district, Mass Ave, Harvard Square & Memorial Drive corridor detectors
  for (const b of sites.B) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const poly of b[3]) {
      const r = poly[0];
      for (let i = 0; i < r.length; i += 2) {
        x0 = Math.min(x0, r[i] * 0.1);
        y0 = Math.min(y0, r[i + 1] * 0.1);
        x1 = Math.max(x1, r[i] * 0.1);
        y1 = Math.max(y1, r[i + 1] * 0.1);
      }
    }
    b.box = [x0, y0, x1, y1];
  }
  const nearHarvardBldgs = sites.B.filter(
    (b) => Math.abs((b.box[0] + b.box[2]) * 0.5 + 1873) < 820 && Math.abs((b.box[1] + b.box[3]) * 0.5 + 1612) < 820,
  );
  const harvardDistrict = districtSites(nearHarvardBldgs, -1873, -1612, false, () => true);
  assert.ok(harvardDistrict.size > 5, `Harvard Sq should activate illustrated district buildings (got ${harvardDistrict.size})`);
  assert.equal(onAvenue(streets, 2188, -4507), true, "Central Square should activate Mass Ave illustrated corridor");
  assert.equal(nearHarvard(-1873, -1612), true, "Harvard Square should activate Harvard Sq plaza layer");
  assert.equal(nearMemorial(5520, -7260), true, "MIT Great Dome should activate Memorial Drive waterfront layer");
});
