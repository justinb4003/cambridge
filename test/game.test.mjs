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
import { estimateCambridgeTraffic } from "../src/traffic/demand.js";
import { createTrafficManager } from "../src/traffic/manager.js";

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

  // Hard braking should dive the nose forward
  let maxDive = -1;
  for (let i = 0; i < 45; i++) {
    phys.step(1 / 60, { throttle: 0, brake: 1, steer: 0, handbrake: false }, null, 1.0);
    if (phys.state.pitchLean > maxDive) maxDive = phys.state.pitchLean;
  }
  assert.ok(maxDive > 0.01, `Hard braking should pitch nose down (got pitchLean ${maxDive})`);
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
