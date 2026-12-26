// Cambridge Drive & Fly — Main Game Entrypoint.
// Open Cambridge 3D city + 7 vehicles (FPV Quadcopter + 6 wheeled vehicles) + Keyboard / Gamepad / Mobile Touch.
import * as T from "three";
import { createCambridgeWorld, LIGHTING_MODES, SPAWN_SPOTS } from "./world.js";
import { createInputManager } from "./input.js";
import { VEHICLES } from "./vehicles/specs.js";
import { createVehicleVisual } from "./vehicles/models.js";
import { createWheeledPhysics, createDronePhysics } from "./vehicles/physics.js";
import { createCameraRig } from "./camera.js";
import { createAudioEngine } from "./audio.js";
import { createTouchControls } from "./touch.js";
import { createHUD } from "./hud.js";
import { createPostFX } from "./postfx.js";
import { createParticleSystem } from "./particles.js";
import { createTrafficManager } from "./traffic/manager.js";
import { createRoadRouter, createRouteVisuals } from "./missions/router.js";
import { createLandmarkLabels } from "./landmarks/labels.js";
import { createMissionManager } from "./missions/missions.js";

const canvas = document.getElementById("gameCanvas");
const titleScreen = document.getElementById("titleScreen");
const titleLoadWrap = document.getElementById("titleLoadWrap");
const titleMenuBtns = document.getElementById("titleMenuBtns");
const loadingMsg = document.getElementById("loadingMsg");
let titleActive = true;
let worldReady = false;

function dismissTitleScreen(mode = "drive") {
  if (!worldReady) return;
  audio.unlock();
  titleActive = false;
  if (titleScreen) {
    titleScreen.classList.add("leaving");
    setTimeout(() => {
      titleScreen.hidden = true;
      titleScreen.classList.remove("leaving");
    }, 440);
  }
  if (mode === "drone") {
    switchVehicle(0, true);
    hud.showToast("FPV Quadcopter ready! Space to ascend, F for Acro FPV", 2800);
  } else if (mode === "missions") {
    switchVehicle(1, true);
    hud.toggleMissionsPanel(true);
  } else {
    hud.showToast("Welcome to Cambridge Driving School! Press C for 1st-Person Dash", 2800);
  }
}

function showTitleScreen() {
  if (!titleScreen) return;
  titleActive = true;
  titleScreen.hidden = false;
  titleScreen.classList.remove("leaving");
}

document.getElementById("btnStartDrive")?.addEventListener("click", () => dismissTitleScreen("drive"));
document.getElementById("btnStartMissions")?.addEventListener("click", () => dismissTitleScreen("missions"));
document.getElementById("btnStartDrone")?.addEventListener("click", () => dismissTitleScreen("drone"));
document.getElementById("btnTitle")?.addEventListener("click", () => showTitleScreen());
window.addEventListener("keydown", (e) => {
  if (titleActive && worldReady && (e.code === "Enter" || e.code === "Space")) {
    e.preventDefault();
    dismissTitleScreen("drive");
  }
});

const scene = new T.Scene();
const camera = new T.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.3, 2800);

const isMobile = window.innerWidth < 768 || navigator.maxTouchPoints > 0;
const renderer = new T.WebGLRenderer({
  canvas,
  antialias: !isMobile,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.4 : 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
// Live dynamic shadows on desktop (car/traffic shadows move smoothly!), throttled on mobile for 60 FPS
renderer.shadowMap.autoUpdate = !isMobile;

const postfx = createPostFX(renderer, scene, camera, isMobile);
const particles = createParticleSystem(scene);

function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  postfx.resize(window.innerWidth, window.innerHeight);
}
onResize();
window.addEventListener("resize", onResize);

const input = createInputManager(canvas);
const cameraRig = createCameraRig(camera);
const audio = createAudioEngine();

let world = null;
let traffic = null;
let missions = null;
let landmarkLabels = null;
let vehicleIndex = 0; // Start in FPV Quadcopter (index 0) or Sedan? Let's start in Sports Sedan (index 1) on Central Square so the street view pops immediately, or Quadcopter!
let spawnIndex = 0;
let activeSpec = null;
let activeVisual = null;
let activePhysics = null;
let currentStreet = "Central Square";
let currentSpeedLimit = 20;
let lastStreetQuery = 0;
let lastFrameTime = performance.now();

const visualCache = new Map();
function getVisual(spec) {
  if (!visualCache.has(spec.id)) {
    visualCache.set(spec.id, createVehicleVisual(spec));
  }
  return visualCache.get(spec.id);
}

const touch = createTouchControls(input, () => audio.unlock());

const hud = createHUD({
  onSelectVehicle: (idx) => {
    audio.unlock();
    switchVehicle(idx);
  },
  onSelectSpawn: (spotId) => {
    audio.unlock();
    teleportToSpot(spotId);
  },
  onToggleCamera: () => {
    audio.unlock();
    toggleCamera();
  },
  onSpecialAction: () => {
    audio.unlock();
    handleSpecialAction();
  },
  onCycleLight: () => {
    audio.unlock();
    cycleLighting();
  },
  onReset: () => {
    audio.unlock();
    resetCurrentVehicle();
  },
  onToggleMute: () => {
    audio.unlock();
    const muted = audio.toggleMute();
    hud.syncMute(muted);
  },
  onTogglePostFX: () => {
    const on = postfx.toggle();
    hud.syncPostFX(on);
    hud.showToast(on ? "Post-FX: Cinematic (Bloom + Grading)" : "Post-FX: Fast Mode", 1600);
  },
  onToggleTraffic: () => {
    if (!traffic) return;
    const on = traffic.setEnabled(!traffic.isEnabled());
    hud.syncTraffic(on, traffic.getDateTime(), traffic.getDemand(), traffic.getCounts());
    hud.showToast(on ? "Cambridge Traffic & Pedestrians ON" : "Traffic & Pedestrians OFF", 1800);
  },
  onChangeDateTime: (nextDate, syncSky) => {
    if (!traffic || !world) return;
    traffic.setDateTime(nextDate);
    const demand = traffic.update(0.016, performance.now() + 2000, activeSpec, activePhysics.state, world.getLighting());
    if (syncSky && demand?.suggestedLight) {
      world.setLighting(demand.suggestedLight);
      postfx.applyLightingProfile(demand.suggestedLight);
      hud.syncLighting(demand.suggestedLight);
    }
    hud.syncTraffic(traffic.isEnabled(), traffic.getDateTime(), demand, traffic.getCounts());
    hud.showToast(`${demand.trafficLevel} traffic · ${demand.periodLabel} (${demand.zone.label})`, 2400);
  },
  onToggleLabels: () => {
    if (!landmarkLabels) return;
    const on = landmarkLabels.toggle();
    hud.syncLabels(on);
    hud.showToast(on ? "3D Landmark Labels ON (click any label for GPS route)" : "3D Landmark Labels OFF", 1800);
  },
  onStartMission: async (missionId) => {
    if (!missions || !world) return;
    audio.unlock();
    const def = missions.missions.find((m) => m.id === missionId);
    if (!def) return;
    const vIdx = VEHICLES.findIndex((v) => v.id === def.vehicleId);
    if (def.startSpot) await teleportToSpot(def.startSpot);
    if (vIdx >= 0 && vIdx !== vehicleIndex) switchVehicle(vIdx, true);
    const st = activePhysics.state;
    const started = missions.startMission(missionId, st.x, st.y, activeSpec.category === "drone", st.yaw);
    if (started) {
      hud.renderMissionList(missions.missions, started.id, missions.getCompleted());
      hud.showToast(`Mission Started: ${started.title}`, 2800);
    }
  },
  onCancelMission: () => {
    if (!missions) return;
    missions.cancel();
    hud.renderMissionList(missions.missions, null, missions.getCompleted());
    hud.showToast("GPS route cleared", 1600);
  },
  onTeleportCoords: (x, y, snapRoad) => {
    audio.unlock();
    teleportToCoords(x, y, snapRoad);
  },
});

function switchVehicle(nextIdx, keepPosition = true) {
  const idx = ((nextIdx % VEHICLES.length) + VEHICLES.length) % VEHICLES.length;
  const spec = VEHICLES[idx];
  const prevState = activePhysics?.state;

  if (activeVisual) {
    scene.remove(activeVisual.root);
  }

  vehicleIndex = idx;
  activeSpec = spec;
  activeVisual = getVisual(spec);
  scene.add(activeVisual.root);

  let pose;
  if (keepPosition && prevState && world) {
    const groundAlt = world.collision.getGroundHeight(prevState.x, prevState.y);
    if (spec.category === "wheeled") {
      // Snap wheeled vehicle safely to nearest street if switching from airborne drone or roof
      const insideBuilding = world.collision.inside(prevState.x, prevState.y, 0);
      if (insideBuilding || prevState.alt - groundAlt > 22) {
        pose = world.snapToNearestStreet(prevState.x, prevState.y, prevState.yaw);
      } else {
        pose = { x: prevState.x, y: prevState.y, yaw: prevState.yaw, alt: groundAlt };
      }
    } else {
      pose = { x: prevState.x, y: prevState.y, yaw: prevState.yaw, alt: groundAlt };
    }
  } else {
    pose = world.getSpawnTransform(SPAWN_SPOTS[spawnIndex].id);
  }

  if (spec.category === "drone") {
    activePhysics = createDronePhysics(spec, pose);
    if (prevState && prevState.alt > (pose.alt || 0) + 14) {
      activePhysics.state.alt = prevState.alt;
    }
  } else {
    activePhysics = createWheeledPhysics(spec, pose);
    activePhysics.state.headlightsOn = true;
    activePhysics.state.sirenOn = Boolean(spec.hasSiren);
  }

  activePhysics.applyToObject(activeVisual.root);
  activeVisual.setFirstPerson(cameraRig.getMode() === "first");
  cameraRig.snap();
  touch.syncMode(spec.category);
  hud.syncVehicle(spec, cameraRig.getMode(), activePhysics.state);
  hud.showToast(`${spec.name} · ${spec.tagline}`, 2200);
}

function toggleCamera() {
  if (!activeSpec) return;
  const next = cameraRig.toggleMode();
  activeVisual.setFirstPerson(next === "first");
  hud.syncCamera(next, activeSpec);
  hud.showToast(
    next === "first"
      ? activeSpec.category === "drone"
        ? "First-Person FPV Camera"
        : "First-Person Cockpit View"
      : "Third-Person Chase Camera",
    1600,
  );
}

function handleSpecialAction() {
  if (!activeSpec || !activePhysics) return;
  if (activeSpec.category === "drone") {
    const next = activePhysics.toggleFlightMode();
    hud.syncSpecialButton(activeSpec, activePhysics.state);
    hud.showToast(
      next === "acro"
        ? "Acro FPV Mode — Full 6-DOF flips & rolls!"
        : "Stabilized Mode — Auto-level & altitude hold",
      2400,
    );
  } else if (activeSpec.hasSiren) {
    activePhysics.state.sirenOn = !activePhysics.state.sirenOn;
    hud.syncSpecialButton(activeSpec, activePhysics.state);
    hud.showToast(activePhysics.state.sirenOn ? "Emergency Lights & Siren ON" : "Siren OFF", 1500);
  } else {
    activePhysics.state.headlightsOn = !activePhysics.state.headlightsOn;
    hud.syncSpecialButton(activeSpec, activePhysics.state);
    hud.showToast(activePhysics.state.headlightsOn ? "Headlights ON" : "Headlights OFF", 1500);
  }
}

function cycleLighting() {
  const cur = world.getLighting();
  const idx = LIGHTING_MODES.findIndex((m) => m.id === cur);
  const next = LIGHTING_MODES[(idx + 1) % LIGHTING_MODES.length];
  world.setLighting(next.id);
  postfx.applyLightingProfile(next.id);
  hud.syncLighting(next.id);
  hud.showToast(`Lighting: ${next.label}`, 1600);
}

async function teleportToSpot(spotId) {
  const idx = SPAWN_SPOTS.findIndex((s) => s.id === spotId);
  if (idx >= 0) spawnIndex = idx;
  const pose = world.getSpawnTransform(SPAWN_SPOTS[spawnIndex].id);
  currentStreet = pose.streetName;
  hud.syncSpawn(SPAWN_SPOTS[spawnIndex].id);
  await world.streamAt(pose.x, pose.y, true);
  activePhysics.resetTo(pose);
  activePhysics.applyToObject(activeVisual.root);
  cameraRig.snap();
  hud.showToast(`Teleported to ${pose.spot.label}`, 2000);
}

async function teleportToCoords(x, y, snapRoad = false) {
  if (!world || !activePhysics || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const curYaw = activePhysics.state.yaw || 0;
  const pose = snapRoad
    ? world.snapToNearestStreet(x, y, curYaw)
    : {
        x,
        y,
        yaw: curYaw,
        alt: world.collision.getGroundHeight(x, y),
        streetName: world.getStreetName(x, y),
      };
  await world.streamAt(pose.x, pose.y, true);
  activePhysics.resetTo(pose);
  if (activeSpec.category === "wheeled" && world.collision?.getGroundHeight) {
    activePhysics.state.alt = world.collision.getGroundHeight(pose.x, pose.y);
  } else if (activeSpec.category === "drone") {
    const elev = world.collision?.getTerrainElevation?.(pose.x, pose.y) ?? 0;
    const p = world.collision?.probe?.(pose.x, pose.y, 1, 0);
    activePhysics.state.alt = elev + Math.max(16, (p?.inside ? p.roofH : 0) + 12);
  }
  const info = world.getStreetInfo(pose.x, pose.y);
  currentStreet = info.name;
  currentSpeedLimit = info.speedLimitMph;
  activePhysics.applyToObject(activeVisual.root);
  cameraRig.snap();
  hud.showToast(
    `Jumped to X=${Math.round(pose.x)}, Y=${Math.round(pose.y)} (${currentStreet})`,
    2200,
  );
}

function resetCurrentVehicle() {
  if (!world || !activePhysics) return;
  const s = activePhysics.state;
  const pose = world.snapToNearestStreet(s.x, s.y, s.yaw);
  activePhysics.resetTo(pose);
  activePhysics.applyToObject(activeVisual.root);
  cameraRig.snap();
  hud.showToast(`Reset onto ${pose.streetName}`, 1600);
}

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  if (!world || !activePhysics) return;

  const frameInput = input.poll(activeSpec.category);
  if (titleActive) {
    // Render live Cambridge world gently behind the cel-shaded title screen while paused
    world.updateSky(activePhysics.state.x, activePhysics.state.y, dt);
    postfx.render(dt);
    return;
  }
  if (frameInput.anyUserGesture) audio.unlock();

  // Handle discrete input events
  if (frameInput.vehicleSwitchIndex >= 0 && frameInput.vehicleSwitchIndex < VEHICLES.length) {
    switchVehicle(frameInput.vehicleSwitchIndex);
  } else if (frameInput.vehicleDelta !== 0) {
    switchVehicle(vehicleIndex + frameInput.vehicleDelta);
  }
  if (frameInput.toggleCamera) toggleCamera();
  if (frameInput.toggleDroneMode || frameInput.toggleSiren) handleSpecialAction();
  if (frameInput.toggleHeadlights && activeSpec.category === "wheeled") {
    activePhysics.state.headlightsOn = !activePhysics.state.headlightsOn;
    hud.syncSpecialButton(activeSpec, activePhysics.state);
  }
  if (frameInput.resetVehicle) resetCurrentVehicle();
  if (frameInput.cycleLight) cycleLighting();
  if (frameInput.spawnDelta !== 0) {
    const nextIdx = (spawnIndex + frameInput.spawnDelta + SPAWN_SPOTS.length) % SPAWN_SPOTS.length;
    teleportToSpot(SPAWN_SPOTS[nextIdx].id);
  }
  if (frameInput.toggleMute) hud.syncMute(audio.toggleMute());
  if (frameInput.toggleHelp) hud.toggleHelp();
  if (frameInput.toggleLabels && landmarkLabels) {
    const on = landmarkLabels.toggle();
    hud.syncLabels(on);
    hud.showToast(on ? "3D Landmark Labels ON" : "3D Landmark Labels OFF", 1500);
  }
  if (frameInput.toggleMissions) hud.toggleMissionsPanel();

  // Step physics & visuals
  const controlSlice = activeSpec.category === "drone" ? frameInput.drone : frameInput.drive;
  activePhysics.step(dt, controlSlice, world.collision, world.getRoadMu());
  const trafficImpact = traffic ? traffic.resolvePlayerCollisions(activeSpec, activePhysics.state) : 0;
  activePhysics.applyToObject(activeVisual.root);

  const st = activePhysics.state;
  st.isDark = world.isDark();
  st.isRaining = world.getLighting() === "rain";
  st.streetName = currentStreet;
  st.speedLimitMph = currentSpeedLimit;
  st.simDate = traffic ? traffic.getDateTime() : new Date();
  activeVisual.updateVisuals(dt, st);

  const peakHit = Math.max(st.impactSpeed || 0, trafficImpact);
  if (peakHit > 6) {
    audio.playBump(peakHit);
  }
  audio.update(dt, activeSpec, st, frameInput.horn);

  // Update date/time-driven AI traffic, cyclists & sidewalk pedestrians
  const trafficDemand = traffic ? traffic.update(dt, now, activeSpec, st, world.getLighting()) : null;

  // Update active Cambridge university mission / GPS route & 3D glowing ribbon
  const missionStatus = missions ? missions.update(dt, now, activeSpec, st, peakHit) : null;

  // Stream Cambridge city blocks & keep sky/water/shadows centered on player
  world.updateSky(st.x, st.y, dt);
  world.streamAt(st.x, st.y, false);

  // Update camera, particles & post-processed render
  particles.update(dt, activeSpec, st, world.isRain());
  cameraRig.update(
    dt,
    activeSpec,
    st,
    activeVisual.root,
    frameInput.look,
    frameInput.lookBack,
    world.collision,
  );
  postfx.render(dt);

  // Project toggleable 3D floating Cambridge landmark labels onto screen space
  if (landmarkLabels) {
    landmarkLabels.update(camera, st.x, st.y, missionStatus?.target?.landmarkId || null);
  }

  // Update street name, Cambridge speed limit & traffic stats periodically
  if (now - lastStreetQuery > 450) {
    lastStreetQuery = now;
    const info = world.getStreetInfo(st.x, st.y);
    currentStreet = info.name;
    currentSpeedLimit = info.speedLimitMph;
    if (traffic) {
      hud.syncTraffic(traffic.isEnabled(), traffic.getDateTime(), trafficDemand, traffic.getCounts());
    }
  }
  hud.updateFrame(
    now,
    activeSpec,
    st,
    cameraRig.getMode(),
    currentStreet,
    frameInput.gamepadName,
    world.getMapData(),
    missionStatus,
  );
}

async function boot() {
  try {
    world = await createCambridgeWorld(scene, renderer, (msg) => {
      loadingMsg.textContent = msg;
    });
    const startSpot = SPAWN_SPOTS[0]; // Central Square (Mass Ave & Prospect St)
    const startPose = world.getSpawnTransform(startSpot.id);
    currentStreet = startPose.streetName;
    loadingMsg.textContent = "Building Central Square 3D city blocks…";
    await world.streamAt(startPose.x, startPose.y, true);

    // Initialize live Cambridge traffic & pedestrians defaulting to today at 11:00 AM (bright daytime!)
    traffic = createTrafficManager(scene, world, isMobile);
    const defaultDate = new Date();
    defaultDate.setHours(11, 0, 0, 0);
    traffic.setDateTime(defaultDate);
    const initDemand = traffic.getDemand();

    // Initialize Cambridge road-graph GPS router (with real paved road polygons & 1:1 terrain heights!)
    const router = createRoadRouter(world.streets.paths, world.streets.roads);
    const routeVisuals = createRouteVisuals(scene, world.getElevationAt);
    missions = createMissionManager(router, routeVisuals, {
      onCheckpoint: (nextStop, idx, total) => {
        audio.playChime(false);
        hud.showToast(`Stop ${idx}/${total} reached! Next: ${nextStop.name}`, 2600);
      },
      onComplete: (res) => {
        audio.playChime(true);
        hud.renderMissionList(missions.missions, null, missions.getCompleted());
        if (res.isWaypoint) {
          hud.showToast(`Arrived at ${res.title.replace(/^GPS:\s*/, "")}!`, 2600);
        } else {
          hud.showToast(
            `Mission Complete! ${res.title} · Honor Roll Grade ${res.grade} (${Math.round(res.elapsed)}s)`,
            4200,
          );
        }
      },
    });
    landmarkLabels = createLandmarkLabels(
      document.getElementById("landmarkLayer"),
      (lm) => {
        audio.unlock();
        if (!activePhysics) return;
        missions.setCustomWaypoint(
          lm,
          activePhysics.state.x,
          activePhysics.state.y,
          activeSpec.category === "drone",
          activePhysics.state.yaw,
        );
        hud.renderMissionList(missions.missions, null, missions.getCompleted());
        hud.showToast(`GPS Route set to ${lm.name}`, 2200);
      },
      world.getElevationAt,
    );
    hud.syncLabels(landmarkLabels.isEnabled());
    hud.renderMissionList(missions.missions, null, missions.getCompleted());

    // Start in Golden Hour (or let user sync sky when changing date/time)
    const startLight = initDemand?.suggestedLight || "golden";
    world.setLighting(startLight);
    postfx.applyLightingProfile(startLight);
    hud.syncLighting(world.getLighting());
    hud.syncPostFX(postfx.isEnabled());
    hud.syncTraffic(traffic.isEnabled(), traffic.getDateTime(), initDemand, traffic.getCounts());
    hud.syncSpawn(startSpot.id);
    hud.syncMute(audio.isMuted());

    // Start in Sports Sedan (ready immediately once player clicks Start Driving on the title screen!)
    switchVehicle(1, false);
    cameraRig.update(
      0.016,
      activeSpec,
      activePhysics.state,
      activeVisual.root,
      { dx: 0, dy: 0, wheel: 0, padX: 0, padY: 0, dragging: false },
      false,
      world.collision,
    );
    worldReady = true;
    if (titleLoadWrap) titleLoadWrap.hidden = true;
    if (titleMenuBtns) titleMenuBtns.hidden = false;

    // Expose debug handle for automated browser verification
    window.__cambridgeGame = {
      VEHICLES,
      SPAWN_SPOTS,
      switchVehicle,
      toggleCamera,
      teleportToSpot,
      teleportToCoords,
      getState: () => ({
        vehicle: activeSpec?.id,
        cameraMode: cameraRig.getMode(),
        street: currentStreet,
        lighting: world.getLighting(),
        pos: [activePhysics.state.x, activePhysics.state.y, activePhysics.state.alt],
        speedMph: activePhysics.state.speedMph,
        flightMode: activePhysics.state.flightMode,
        sirenOn: activePhysics.state.sirenOn,
      }),
    };

    lastFrameTime = performance.now();
    requestAnimationFrame(animate);
  } catch (err) {
    console.error(err);
    loadingMsg.textContent = "Failed to load Open Cambridge world: " + (err?.message || err);
  }
}

boot();
