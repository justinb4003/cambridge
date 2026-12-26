// High-Craft 3D Vehicle Models (US survey feet, forward = -Z, right = +X, up = +Y).
// - Sports Fastback (sedan) & City SUV (suv): Real CC0 1.0 GLBs from Open Cambridge
//   (Mike C. Fletcher's blender-vehicles, EXT_meshopt_compression) with clearcoat PBR,
//   steering front hubs, tire treads, contact shadows & headlight halos.
// - Quadcopter, Delivery Van, Box Truck, EMS Ambulance & Fire Engine: Original MIT
//   sculpted PBR meshes using RoundedBoxGeometry, ExtrudeGeometry, clearcoat paint,
//   procedural livery textures, additive bloom flares & dynamic emergency lights.
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { FT_PER_M } from "./specs.js";
import {
  getTireTreadMaterial,
  createContactShadow,
  createHeadlightWash,
  createLightHaloSprite,
  createPlateMaterial,
  createAmbulanceSideMaterial,
  createFirePumpPanelMaterial,
  createFireBodySideMaterial,
  createCargoBoxMaterial,
} from "./textures.js";

const matCache = new Map();
function cachedMat(key, factory) {
  if (!matCache.has(key)) matCache.set(key, factory());
  return matCache.get(key);
}

function addRounded(parent, w, h, d, x, y, z, mat, opts = {}) {
  const segs = opts.segs ?? 2;
  const radius = Math.min(opts.radius ?? 0.22, w * 0.4, h * 0.4, d * 0.4);
  const geo = new RoundedBoxGeometry(w, h, d, segs, radius);
  const m = new T.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.ry) m.rotation.y = opts.ry;
  if (opts.rz) m.rotation.z = opts.rz;
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = opts.receiveShadow ?? true;
  parent.add(m);
  return m;
}

function addBox(parent, w, h, d, x, y, z, mat, opts = {}) {
  const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.ry) m.rotation.y = opts.ry;
  if (opts.rz) m.rotation.z = opts.rz;
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = opts.receiveShadow ?? true;
  parent.add(m);
  return m;
}

function createSculptedWheel(radius, width, dual = false, chromeRim = false) {
  const steerPivot = new T.Group();
  const spinGroup = new T.Group();
  steerPivot.add(spinGroup);

  const rubber = getTireTreadMaterial();
  const rimMat = cachedMat(chromeRim ? "rimChrome" : "rimAlloy", () =>
    new T.MeshStandardMaterial({
      color: chromeRim ? 0xf1f5f9 : 0xcbd5e1,
      roughness: chromeRim ? 0.16 : 0.25,
      metalness: 0.9,
    }),
  );
  const darkHub = cachedMat("rimHub", () =>
    new T.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.72 }),
  );
  const caliperMat = cachedMat("caliper", () =>
    new T.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.4 }),
  );

  const offsets = dual ? [-width * 0.56, width * 0.56] : [0];
  for (const ox of offsets) {
    const tire = new T.Mesh(new T.CylinderGeometry(radius, radius, width, 24), rubber);
    tire.rotation.z = Math.PI / 2;
    tire.position.x = ox;
    tire.castShadow = true;
    tire.receiveShadow = true;
    spinGroup.add(tire);

    // Sidewall bevel torus on outer edge
    const sidewall = new T.Mesh(new T.TorusGeometry(radius * 0.84, radius * 0.14, 8, 22), rubber);
    sidewall.rotation.y = Math.PI / 2;
    sidewall.position.x = ox;
    spinGroup.add(sidewall);

    // Recessed metallic rim barrel
    const barrel = new T.Mesh(
      new T.CylinderGeometry(radius * 0.64, radius * 0.64, width + 0.04, 18),
      rimMat,
    );
    barrel.rotation.z = Math.PI / 2;
    barrel.position.x = ox;
    spinGroup.add(barrel);

    // 5-spoke alloy star
    for (let s = 0; s < 5; s++) {
      const spoke = new T.Mesh(
        new T.BoxGeometry(width + 0.08, radius * 0.58, radius * 0.14),
        darkHub,
      );
      const a = (s * Math.PI * 2) / 5;
      spoke.position.set(ox, Math.cos(a) * radius * 0.28, Math.sin(a) * radius * 0.28);
      spoke.rotation.x = a;
      spinGroup.add(spoke);
    }

    // Center cap
    const cap = new T.Mesh(
      new T.CylinderGeometry(radius * 0.18, radius * 0.18, width + 0.11, 12),
      rimMat,
    );
    cap.rotation.z = Math.PI / 2;
    cap.position.x = ox;
    spinGroup.add(cap);
  }

  // Brake caliper mounted to non-spinning knuckle
  const cal = new T.Mesh(new T.BoxGeometry(width * 0.55, radius * 0.32, radius * 0.24), caliperMat);
  cal.position.set(0, radius * 0.15, radius * 0.32);
  steerPivot.add(cal);

  return { steerPivot, spinGroup, radius };
}

function addHeadlightsAndTail(body, width, frontZ, rearZ, headY, tailY, mountWash = true) {
  const halfW = width / 2;
  const headMat = new T.MeshBasicMaterial({ color: new T.Color(2.4, 2.25, 1.9) });
  const tailMat = new T.MeshStandardMaterial({
    color: 0x8f1010,
    emissive: 0xff1e1e,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });

  const halos = [];
  for (const s of [-1, 1]) {
    addRounded(body, 1.05, 0.44, 0.18, s * (halfW - 0.78), headY, frontZ - 0.04, headMat, {
      castShadow: false,
      radius: 0.08,
    });
    addRounded(body, 1.15, 0.4, 0.18, s * (halfW - 0.8), tailY, rearZ + 0.04, tailMat, {
      castShadow: false,
      radius: 0.08,
    });

    const hlHalo = createLightHaloSprite(0xfff1cf, 3.0, 2.0);
    hlHalo.sprite.position.set(s * (halfW - 0.78), headY, frontZ - 0.22);
    body.add(hlHalo.sprite);
    halos.push(hlHalo);
  }

  const wash = mountWash ? createHeadlightWash(width, frontZ) : null;
  if (wash) body.add(wash.mesh);

  const beam = new T.SpotLight(0xfff4d6, 0, 175, Math.PI / 4.6, 0.55, 1.1);
  beam.position.set(0, headY + 0.45, frontZ - 0.5);
  const beamTarget = new T.Object3D();
  beamTarget.position.set(0, 0.4, frontZ - 64);
  body.add(beam, beamTarget);
  beam.target = beamTarget;

  return { headMat, tailMat, beam, halos, wash };
}

function addCockpitDash(body, x, y, z, width) {
  const dashMat = cachedMat("dash", () =>
    new T.MeshStandardMaterial({ color: 0x111827, roughness: 0.78, metalness: 0.15 }),
  );
  const wheelMat = cachedMat("steerWheel", () =>
    new T.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55, metalness: 0.35 }),
  );
  const glowMat = cachedMat("gaugeGlow", () =>
    new T.MeshBasicMaterial({ color: new T.Color(0.3, 1.4, 2.1) }),
  );
  const dashGroup = new T.Group();
  dashGroup.userData.cockpit = true;

  addRounded(dashGroup, width, 0.62, 1.45, 0, y - 0.88, z - 1.38, dashMat, {
    castShadow: false,
    radius: 0.14,
  });
  addBox(dashGroup, 1.35, 0.28, 0.14, x, y - 0.52, z - 1.56, glowMat, { castShadow: false });

  const steer = new T.Group();
  steer.position.set(x, y - 0.62, z - 0.94);
  steer.rotation.x = -0.35;
  const ring = new T.Mesh(new T.TorusGeometry(0.43, 0.055, 10, 24), wheelMat);
  const bar = new T.Mesh(new T.BoxGeometry(0.76, 0.09, 0.08), wheelMat);
  const hub = new T.Mesh(new T.CylinderGeometry(0.12, 0.12, 0.1, 12), wheelMat);
  hub.rotation.x = Math.PI / 2;
  steer.add(ring, bar, hub);
  dashGroup.add(steer);

  body.add(dashGroup);
  return { dashGroup, steeringWheel: steer };
}

function addEmergencyLightbar(body, y, z, width, extraStrobes = []) {
  const baseMat = cachedMat("barBase", () =>
    new T.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.75 }),
  );
  addRounded(body, width, 0.24, 1.05, 0, y, z, baseMat, { castShadow: false, radius: 0.08 });

  const redMat = new T.MeshStandardMaterial({
    color: 0xff2222,
    emissive: 0xff1111,
    emissiveIntensity: 0.25,
    roughness: 0.1,
  });
  const blueMat = new T.MeshStandardMaterial({
    color: 0x3b82f6,
    emissive: 0x2563eb,
    emissiveIntensity: 0.25,
    roughness: 0.1,
  });
  const whiteMat = new T.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.2,
    roughness: 0.1,
  });

  const segW = width * 0.29;
  addRounded(body, segW, 0.42, 0.94, -width * 0.32, y + 0.26, z, redMat, {
    castShadow: false,
    radius: 0.1,
  });
  addRounded(body, segW * 0.82, 0.42, 0.94, 0, y + 0.26, z, whiteMat, {
    castShadow: false,
    radius: 0.1,
  });
  addRounded(body, segW, 0.42, 0.94, width * 0.32, y + 0.26, z, blueMat, {
    castShadow: false,
    radius: 0.1,
  });

  const redHalo = createLightHaloSprite(0xff3333, 5.5, 3.6);
  redHalo.sprite.position.set(-width * 0.32, y + 0.45, z);
  const blueHalo = createLightHaloSprite(0x3b82f6, 5.5, 3.6);
  blueHalo.sprite.position.set(width * 0.32, y + 0.45, z);
  body.add(redHalo.sprite, blueHalo.sprite);

  for (const [sx, sy, sz, isRed] of extraStrobes) {
    addRounded(body, 0.52, 0.3, 0.18, sx, sy, sz, isRed ? redMat : whiteMat, {
      castShadow: false,
      radius: 0.06,
    });
  }

  const redLight = new T.PointLight(0xff2222, 0, 82, 1.35);
  redLight.position.set(-width * 0.35, y + 1.0, z);
  const blueLight = new T.PointLight(0x3b82f6, 0, 82, 1.35);
  blueLight.position.set(width * 0.35, y + 1.0, z);
  body.add(redLight, blueLight);

  return { redMat, blueMat, whiteMat, redLight, blueLight, redHalo, blueHalo };
}

function buildQuadcopter(spec) {
  const root = new T.Group();
  const body = new T.Group();
  root.add(body);

  // Aviation-standard navigation lights: Port (left, -X) = RED, Starboard (right, +X) = GREEN, Nose/Tail = WHITE
  const portRedMat = new T.MeshBasicMaterial({ color: new T.Color(3.4, 0.35, 0.35) });
  const starboardGreenMat = new T.MeshBasicMaterial({ color: new T.Color(0.35, 3.2, 0.9) });
  const whiteStrobeMat = new T.MeshBasicMaterial({ color: new T.Color(3.0, 3.0, 3.2) });
  const discMat = new T.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.22,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const propBladeMat = cachedMat("dronePropBlur", () =>
    new T.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.25,
      metalness: 0.3,
      transparent: true,
      opacity: 0.55,
    }),
  );

  // Fallback carbon frame shown while CC0 drone.glb loads (and in headless Node tests)
  const fallbackGroup = new T.Group();
  const carbon = cachedMat("droneCarbon", () =>
    new T.MeshPhysicalMaterial({ color: 0x171c24, roughness: 0.32, metalness: 0.52, clearcoat: 0.65 }),
  );
  addRounded(fallbackGroup, 1.1, 0.28, 1.9, 0, 0, 0, carbon, { radius: 0.08 });
  body.add(fallbackGroup);

  // Spinning rotor blur discs + aviation-standard nav lights (Port=Red, Starboard=Green, Nose/Tail=White)
  const rotors = [];
  const armTips = [
    [-1.42, -1.14, 1, portRedMat, 0xef4444],
    [1.42, -1.14, -1, starboardGreenMat, 0x22c55e],
    [-1.42, 1.14, -1, portRedMat, 0xef4444],
    [1.42, 1.14, 1, starboardGreenMat, 0x22c55e],
  ];
  for (const [mx, mz, dir, ledMat, haloCol] of armTips) {
    const led = new T.Mesh(new T.SphereGeometry(0.09, 8, 8), ledMat);
    led.position.set(mx * 0.92, -0.06, mz * 0.92);
    body.add(led);
    const halo = createLightHaloSprite(haloCol, 1.5, 1.5);
    halo.sprite.position.set(mx * 0.92, -0.06, mz * 0.92);
    body.add(halo.sprite);

    const rotorGroup = new T.Group();
    rotorGroup.position.set(mx, 0.42, mz);
    for (let b = 0; b < 2; b++) {
      const blade = new T.Mesh(new T.BoxGeometry(0.11, 0.02, 1.35), propBladeMat);
      blade.rotation.y = (b * Math.PI) / 2;
      rotorGroup.add(blade);
    }
    const disc = new T.Mesh(new T.CircleGeometry(0.76, 24), discMat);
    disc.rotation.x = -Math.PI / 2;
    rotorGroup.add(disc);
    body.add(rotorGroup);
    rotors.push({ group: rotorGroup, dir });
  }

  // White nose position LED & white tail strobe
  const noseLed = new T.Mesh(new T.SphereGeometry(0.08, 8, 8), whiteStrobeMat);
  noseLed.position.set(0, -0.05, -1.15);
  body.add(noseLed);
  const tailLed = new T.Mesh(new T.SphereGeometry(0.09, 8, 8), whiteStrobeMat);
  tailLed.position.set(0, 0.25, 1.15);
  const tailHalo = createLightHaloSprite(0xe2f1ff, 1.5, 1.5);
  tailHalo.sprite.position.set(0, 0.25, 1.15);
  body.add(tailLed, tailHalo.sprite);

  const navLight = new T.PointLight(0x38bdf8, 2.0, 30, 1.5);
  navLight.position.set(0, -0.45, -0.7);
  body.add(navLight);

  let glbRoot = null;
  if (typeof window !== "undefined" && spec?.glb) {
    getGltfLoader()
      .loadAsync(spec.glb)
      .then(({ scene: gltfScene }) => {
        gltfScene.rotation.y = spec.glbYawOffset || 0;
        gltfScene.updateMatrixWorld(true);
        const box = new T.Box3().setFromObject(gltfScene);
        const size = box.getSize(new T.Vector3());
        const center = box.getCenter(new T.Vector3());
        const span = Math.max(size.x, size.z, 0.01);
        const scale = (spec.visualSpanFt || 3.9) / span;
        gltfScene.scale.setScalar(scale);
        gltfScene.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
        gltfScene.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true;
          o.receiveShadow = true;
          if (o.material) o.material.envMapIntensity = 1.1;
        });
        body.remove(fallbackGroup);
        glbRoot = gltfScene;
        body.add(glbRoot);
      })
      .catch(() => {});
  }

  let strobeTime = 0;
  return {
    root,
    body,
    rotors,
    updateVisuals(dt, state) {
      const rpm = 22 + (state.thrustNorm ?? 0.35) * 52;
      for (const r of rotors) {
        r.group.rotation.y += dt * rpm * r.dir;
      }
      discMat.opacity = Math.min(0.32, 0.08 + (state.thrustNorm ?? 0.35) * 0.24);
      strobeTime += dt;
      const blink = strobeTime % 1.1 < 0.14;
      tailHalo.sprite.visible = blink;
    },
    setFirstPerson(isFp) {
      body.visible = !isFp;
    },
  };
}

// Loads CC0 1.0 Blender-exported GLBs (fastback24.glb / suv90.glb) with full PBR clearcoat,
// steering front knuckles, spinning wheels, Massachusetts plates, contact shadow & light halos.
let sharedGltfLoader = null;
function getGltfLoader() {
  if (!sharedGltfLoader) {
    sharedGltfLoader = new GLTFLoader();
    sharedGltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedGltfLoader;
}

function buildCC0GlbVehicle(spec) {
  const root = new T.Group();
  const body = new T.Group();
  root.add(body);

  const isSuv = spec.id === "suv";
  const halfW = spec.width / 2;
  const halfL = spec.length / 2;

  // Under-car contact shadow & road wash (immediately present on frame 0)
  root.add(createContactShadow(spec.width, spec.length));
  const wash = createHeadlightWash(spec.width, -halfL);
  body.add(wash.mesh);

  // Forward SpotLight beam & additive headlight halos
  const beam = new T.SpotLight(isSuv ? 0xffe8c2 : 0xeef6ff, 0, 180, Math.PI / 4.6, 0.55, 1.1);
  beam.position.set(0, isSuv ? 3.2 : 2.6, -halfL - 0.3);
  const beamTarget = new T.Object3D();
  beamTarget.position.set(0, 0.3, -halfL - 65);
  body.add(beam, beamTarget);
  beam.target = beamTarget;

  const halos = [];
  for (const s of [-1, 1]) {
    const h = createLightHaloSprite(isSuv ? 0xffdfb0 : 0xdceeff, 3.2, 2.2);
    h.sprite.position.set(s * (isSuv ? 1.95 : 1.82), isSuv ? 3.3 : 2.6, -halfL + 0.1);
    body.add(h.sprite);
    halos.push(h);
  }

  // Interior cockpit dashboard visible in 1st-person view
  const cockpit = addCockpitDash(
    body,
    spec.fpvOffset[0],
    spec.fpvOffset[1],
    spec.fpvOffset[2],
    spec.width - 1.1,
  );
  cockpit.dashGroup.visible = false;

  // Lightweight sculpted placeholder shown until the ~400 KB GLB finishes decoding (~60ms)
  const fallbackGroup = new T.Group();
  const paintHex = isSuv ? 0x0d6b50 : 0x1d4ed8;
  const paintMat = new T.MeshPhysicalMaterial({
    color: paintHex,
    roughness: 0.16,
    metalness: 0.58,
    clearcoat: 0.95,
    clearcoatRoughness: 0.06,
  });
  addRounded(fallbackGroup, spec.width, isSuv ? 2.1 : 1.55, spec.length, 0, spec.wheelRadius + 0.9, 0, paintMat, {
    radius: 0.38,
  });
  addRounded(
    fallbackGroup,
    spec.width - 0.8,
    isSuv ? 2.0 : 1.45,
    spec.length * (isSuv ? 0.58 : 0.45),
    0,
    spec.wheelRadius + (isSuv ? 2.75 : 2.15),
    isSuv ? 1.2 : 0.6,
    paintMat,
    { radius: 0.42 },
  );
  body.add(fallbackGroup);

  const glbWheels = [];
  let glbRoot = null;
  let glbHeadMat = null;
  let glbTailMat = null;
  let firstPersonActive = false;

  // Async load of CC0 1.0 GLB (skipped safely in headless Node test environments where fetch fails)
  if (typeof window !== "undefined" && spec.glb) {
    getGltfLoader()
      .loadAsync(spec.glb)
      .then(({ scene: gltfScene }) => {
        gltfScene.scale.setScalar(FT_PER_M);
        // Tire tread extends ~5mm below nominal origin
        gltfScene.position.y = 0.04;

        const clearcoatPaint = new T.MeshPhysicalMaterial({
          color: isSuv ? 0x0f6e52 : 0x1e40af,
          roughness: 0.16,
          metalness: 0.62,
          clearcoat: 0.96,
          clearcoatRoughness: 0.06,
        });
        const glassMat = new T.MeshPhysicalMaterial({
          color: 0x0f1c26,
          roughness: 0.06,
          metalness: 0.3,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.64,
        });
        glbHeadMat = new T.MeshBasicMaterial({
          color: isSuv ? new T.Color(2.8, 2.2, 1.4) : new T.Color(2.4, 2.75, 3.4),
        });
        glbTailMat = new T.MeshStandardMaterial({
          color: 0x850808,
          emissive: 0xff1605,
          emissiveIntensity: 1.0,
          roughness: 0.18,
        });
        const chromeMat = new T.MeshStandardMaterial({
          color: 0xe5ecf4,
          roughness: 0.16,
          metalness: 0.94,
        });
        const plateMat = createPlateMaterial(isSuv ? "CAM 90" : "BOS 24");
        const tiresMat = getTireTreadMaterial();

        const wheelNodes = [];
        gltfScene.traverse((o) => {
          if (/wheel(front|rear)(left|right)$/i.test(o.name)) {
            wheelNodes.push(o);
          }
          if (!o.isMesh) return;
          o.castShadow = true;
          o.receiveShadow = true;
          const m = o.material;
          if (!m) return;
          switch (m.name) {
            case "paint":
              o.material = clearcoatPaint;
              break;
            case "glass":
              o.material = glassMat;
              break;
            case "headlamp":
              o.material = glbHeadMat;
              break;
            case "tail":
              o.material = glbTailMat;
              break;
            case "whitewall":
              o.material = plateMat;
              break;
            case "chrome":
            case "alloy":
              o.material = chromeMat;
              break;
            case "rubber":
              o.material = tiresMat;
              break;
            case "turn":
              m.color.setHex(0xe86c0d);
              m.roughness = 0.2;
              break;
            case "lens_clear":
              m.transparent = true;
              m.opacity = 0.24;
              m.depthWrite = false;
              break;
            default:
              break;
          }
        });

        // Wrap each wheel node in a steering knuckle pivot so front wheels physically steer
        for (const wNode of wheelNodes) {
          const isFront = /front/i.test(wNode.name);
          const parent = wNode.parent;
          if (!parent) continue;
          const pivot = new T.Group();
          pivot.position.copy(wNode.position);
          parent.add(pivot);
          wNode.position.set(0, 0, 0);
          pivot.add(wNode);
          glbWheels.push({
            steerPivot: pivot,
            spinGroup: wNode,
            isFront,
            radius: isSuv ? 0.3698 : 0.4045, // wheel radius in GLB local metres
          });
        }

        body.remove(fallbackGroup);
        glbRoot = gltfScene;
        glbRoot.visible = !firstPersonActive;
        body.add(glbRoot);
      })
      .catch(() => {
        // Fallback sculpted shell remains visible if GLB cannot be loaded
      });
  }

  return {
    root,
    body,
    cockpit,
    updateVisuals(dt, state) {
      for (const w of glbWheels) {
        const omega = w.isFront ? state.frontWheelOmega : state.rearWheelOmega;
        w.spinGroup.rotation.x -= (omega ?? state.forwardSpeed / spec.wheelRadius) * dt;
        if (w.isFront) {
          w.steerPivot.rotation.y = -state.steerAngle;
        }
      }
      body.position.y = state.heave || 0;
      body.rotation.x = state.pitchLean;
      body.rotation.z = state.rollLean;
      if (cockpit?.steeringWheel) {
        cockpit.steeringWheel.rotation.z = -state.steerAngle * 2.2;
      }

      const hlOn = state.headlightsOn;
      if (glbHeadMat) {
        glbHeadMat.color.setRGB(hlOn ? 2.4 : 0.5, hlOn ? 2.55 : 0.5, hlOn ? 3.1 : 0.5);
      }
      if (glbTailMat) {
        glbTailMat.emissiveIntensity = state.braking ? 3.8 : hlOn ? 1.15 : 0.25;
      }
      beam.intensity = hlOn ? (state.isDark ? 125 : 22) : 0;
      wash.mat.opacity = hlOn ? (state.isDark ? 0.32 : 0.08) : 0;
      for (const h of halos) {
        h.sprite.visible = hlOn;
        h.mat.opacity = state.isDark ? 0.92 : 0.42;
      }
    },
    setFirstPerson(isFp) {
      firstPersonActive = isFp;
      if (cockpit?.dashGroup) cockpit.dashGroup.visible = isFp;
      if (glbRoot) glbRoot.visible = !isFp;
      fallbackGroup.visible = !isFp && !glbRoot;
    },
  };
}

// Extruded aerodynamic van profile (gives Sprinter/Transit curves instead of flat boxes!)
function createVanNoseExtrusion(width, mat) {
  const shape = new T.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(5.6, 0);
  shape.lineTo(5.6, 5.75);
  shape.lineTo(2.4, 5.75);
  shape.quadraticCurveTo(1.2, 5.65, 0.85, 3.3);
  shape.quadraticCurveTo(0.3, 2.75, 0, 1.9);
  shape.closePath();

  const geo = new T.ExtrudeGeometry(shape, {
    depth: width - 0.36,
    bevelEnabled: true,
    bevelThickness: 0.18,
    bevelSize: 0.18,
    bevelSegments: 3,
  });
  // Rotate so profile X runs from front (-Z) toward rear (+Z) and extrusion depth centers on X
  geo.translate(0, 0, -(width - 0.36) / 2);
  geo.rotateY(-Math.PI / 2);
  const mesh = new T.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildSculptedCommercialVehicle(spec) {
  const root = new T.Group();
  const body = new T.Group();
  root.add(body);

  root.add(createContactShadow(spec.width, spec.length));

  const glass = cachedMat("commGlass", () =>
    new T.MeshPhysicalMaterial({
      color: 0x0f1c28,
      roughness: 0.08,
      metalness: 0.35,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.72,
    }),
  );
  const trim = cachedMat("commTrim", () =>
    new T.MeshStandardMaterial({ color: 0x181f29, roughness: 0.68, metalness: 0.25 }),
  );
  const chrome = cachedMat("commChrome", () =>
    new T.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.14, metalness: 0.94 }),
  );
  const whiteClear = cachedMat("whiteClear", () =>
    new T.MeshPhysicalMaterial({
      color: 0xf8fafc,
      roughness: 0.22,
      metalness: 0.15,
      clearcoat: 0.88,
      clearcoatRoughness: 0.08,
    }),
  );
  const redClear = cachedMat("fireRedClear", () =>
    new T.MeshPhysicalMaterial({
      color: 0xc81e1e,
      roughness: 0.18,
      metalness: 0.26,
      clearcoat: 0.95,
      clearcoatRoughness: 0.06,
    }),
  );
  const amberLed = new T.MeshBasicMaterial({ color: new T.Color(2.8, 1.7, 0.2) });
  const plateMat = createPlateMaterial(
    spec.id === "firetruck" ? "CFD 1" : spec.id === "ambulance" ? "EMS 1" : "MA 617",
  );

  const W = spec.width;
  const L = spec.length;
  const halfW = W / 2;
  const halfL = L / 2;
  const wr = spec.wheelRadius;
  let emergency = null;
  let lights = null;
  let cockpit = null;
  const wheels = [];

  const mountWheels = (frontZ, rearZ, trackX, wheelW, rearDual = false, chromeRims = false) => {
    for (const [z, isFront] of [
      [frontZ, true],
      [rearZ, false],
    ]) {
      for (const side of [-1, 1]) {
        const w = createSculptedWheel(wr, wheelW, !isFront && rearDual, chromeRims);
        w.steerPivot.position.set(side * trackX, wr, z);
        root.add(w.steerPivot);
        wheels.push({ ...w, isFront });
      }
    }
  };

  if (spec.id === "van") {
    const accent = cachedMat("vanAccent", () =>
      new T.MeshPhysicalMaterial({ color: 0xd97706, roughness: 0.26, metalness: 0.25, clearcoat: 0.7 }),
    );
    // Aerodynamic extruded front cab + beveled high-roof cargo body
    const nose = createVanNoseExtrusion(W, whiteClear);
    nose.position.set(0, wr + 0.18, -halfL);
    body.add(nose);

    addRounded(body, W, 5.75, L - 5.2, 0, wr + 3.05, 2.6, whiteClear, { radius: 0.34 });
    // Windshield & side cab glass
    addRounded(body, W - 0.5, 2.25, 0.2, 0, wr + 4.35, -halfL + 1.55, glass, {
      rx: -0.34,
      radius: 0.06,
      castShadow: false,
    });
    addRounded(body, W + 0.06, 1.75, 3.2, 0, wr + 4.25, -halfL + 3.8, glass, {
      radius: 0.06,
      castShadow: false,
    });
    // Accent livery stripe, bumpers, grille, side mirrors, license plate & roof utility rack
    addBox(body, W + 0.08, 0.62, L - 4.4, 0, wr + 1.75, 2.2, accent);
    addRounded(body, W + 0.22, 0.68, L + 0.18, 0, wr + 0.26, 0, trim, { radius: 0.18 });
    addRounded(body, W * 0.56, 1.15, 0.22, 0, wr + 1.35, -halfL - 0.06, trim, { radius: 0.08 });
    for (let g = 0; g < 3; g++) {
      addBox(body, W * 0.5, 0.08, 0.08, 0, wr + 1.05 + g * 0.3, -halfL - 0.16, chrome);
    }
    for (const s of [-1, 1]) {
      addRounded(body, 0.22, 0.75, 0.42, s * (halfW + 0.42), wr + 3.65, -halfL + 2.8, trim, {
        radius: 0.06,
      });
    }
    addBox(body, 1.2, 0.48, 0.08, 0, wr + 0.85, halfL + 0.06, plateMat, { castShadow: false });
    for (const zOff of [-2.0, 2.0, 6.0]) {
      addRounded(body, W - 0.8, 0.16, 0.2, 0, wr + 6.08, zOff, chrome, { radius: 0.05 });
    }
    mountWheels(-spec.wheelbase * 0.48, spec.wheelbase * 0.52, halfW - 0.42, 0.84);
    lights = addHeadlightsAndTail(body, W, -halfL, halfL, wr + 1.45, wr + 1.75);
    cockpit = addCockpitDash(body, spec.fpvOffset[0], spec.fpvOffset[1], spec.fpvOffset[2], W - 0.8);
  } else if (spec.id === "truck") {
    const cabPaint = cachedMat("truckCabClear", () =>
      new T.MeshPhysicalMaterial({
        color: 0x263449,
        roughness: 0.22,
        metalness: 0.42,
        clearcoat: 0.85,
        clearcoatRoughness: 0.1,
      }),
    );
    const boxMat = createCargoBoxMaterial();
    const boxTop = cachedMat("truckBoxTop", () =>
      new T.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.4, metalness: 0.3 }),
    );
    // Steel ladder chassis + fuel tank + vertical chrome exhaust stack
    addRounded(body, W - 1.2, 0.95, L - 0.6, 0, wr + 0.65, 0, trim, { radius: 0.12 });
    const tank = new T.Mesh(new T.CylinderGeometry(0.75, 0.75, 3.8, 14), chrome);
    tank.rotation.x = Math.PI / 2;
    tank.position.set(halfW - 0.85, wr + 0.65, -2.2);
    body.add(tank);
    const stack = new T.Mesh(new T.CylinderGeometry(0.18, 0.2, 7.6, 12), chrome);
    stack.position.set(-halfW + 0.5, wr + 4.8, -halfL + 6.8);
    body.add(stack);

    // Sculpted beveled cab-over cab + aerodynamic roof fairing
    const cabZ = -halfL + 3.45;
    addRounded(body, W - 0.45, 6.2, 6.5, 0, wr + 3.85, cabZ, cabPaint, { radius: 0.44 });
    addRounded(body, W - 0.85, 2.2, 3.8, 0, wr + 7.4, cabZ + 1.1, cabPaint, {
      rx: 0.34,
      radius: 0.36,
    });
    // Panoramic windshield & side cab windows + mirrors
    addRounded(body, W - 0.48, 2.4, 0.2, 0, wr + 5.15, -halfL + 0.14, glass, {
      radius: 0.08,
      castShadow: false,
    });
    addRounded(body, W - 0.36, 1.95, 3.2, 0, wr + 5.05, cabZ - 0.4, glass, {
      radius: 0.08,
      castShadow: false,
    });
    addRounded(body, W - 1.3, 1.9, 0.24, 0, wr + 2.35, -halfL + 0.08, chrome, { radius: 0.08 });
    for (const s of [-1, 1]) {
      addRounded(body, 0.24, 1.35, 0.45, s * (halfW + 0.55), wr + 4.8, -halfL + 1.5, chrome, {
        radius: 0.06,
      });
    }
    // Freight box with canvas livery on sides
    const boxLen = L - 7.1;
    const boxGeo = new T.BoxGeometry(W, 8.3, boxLen);
    const boxMats = [boxMat, boxMat, boxTop, trim, boxTop, boxTop];
    const boxMesh = new T.Mesh(boxGeo, boxMats);
    boxMesh.position.set(0, wr + 5.3, halfL - boxLen * 0.5);
    boxMesh.castShadow = true;
    boxMesh.receiveShadow = true;
    body.add(boxMesh);

    // Blooming amber clearance lights
    for (const cx of [-2.8, 0, 2.8]) {
      addRounded(body, 0.42, 0.24, 0.26, cx, wr + 9.55, halfL - boxLen + 0.1, amberLed, {
        castShadow: false,
        radius: 0.06,
      });
    }
    addBox(body, 1.3, 0.52, 0.08, 0, wr + 0.8, halfL + 0.06, plateMat, { castShadow: false });
    mountWheels(-halfL + 4.1, halfL - 5.2, halfW - 0.55, 0.88, true, true);
    lights = addHeadlightsAndTail(body, W - 0.5, -halfL + 0.2, halfL, wr + 1.6, wr + 1.45);
    cockpit = addCockpitDash(body, spec.fpvOffset[0], spec.fpvOffset[1], spec.fpvOffset[2], W - 1.1);
  } else if (spec.id === "ambulance") {
    const emsSide = createAmbulanceSideMaterial();
    const emsRed = cachedMat("emsRedClear", () =>
      new T.MeshPhysicalMaterial({ color: 0xdc2626, roughness: 0.22, metalness: 0.2, clearcoat: 0.85 }),
    );
    // Sculpted Type III van cab
    const nose = createVanNoseExtrusion(W - 0.55, whiteClear);
    nose.position.set(0, wr + 0.2, -halfL);
    body.add(nose);
    addRounded(body, W - 0.55, 4.6, 3.2, 0, wr + 2.6, -halfL + 5.6, whiteClear, { radius: 0.28 });
    addRounded(body, W - 0.8, 2.05, 0.22, 0, wr + 4.0, -halfL + 1.7, glass, {
      rx: -0.32,
      radius: 0.06,
      castShadow: false,
    });
    addBox(body, W - 0.45, 0.55, 6.2, 0, wr + 1.85, -halfL + 3.4, emsRed);

    // Modular patient box with Cambridge EMS canvas livery on left/right sides
    const boxLen = L - 7.1;
    const boxZ = halfL - boxLen * 0.5;
    const boxMesh = new T.Mesh(
      new T.BoxGeometry(W, 6.5, boxLen),
      [emsSide, emsSide, whiteClear, trim, whiteClear, whiteClear],
    );
    boxMesh.position.set(0, wr + 4.05, boxZ);
    boxMesh.castShadow = true;
    boxMesh.receiveShadow = true;
    body.add(boxMesh);

    // Rear chevron red trim, roof AC unit, side mirrors, chrome bumpers
    addRounded(body, W - 0.2, 0.72, 0.14, 0, wr + 2.5, halfL + 0.04, emsRed, { radius: 0.05 });
    addRounded(body, 2.8, 0.72, 3.2, 0, wr + 7.6, boxZ + 1.5, whiteClear, { radius: 0.22 });
    addRounded(body, W + 0.25, 0.65, 0.85, 0, wr + 0.45, halfL + 0.28, chrome, { radius: 0.14 });
    addRounded(body, W - 0.7, 0.65, 0.5, 0, wr + 0.48, -halfL - 0.12, chrome, { radius: 0.14 });
    addRounded(body, W * 0.52, 1.15, 0.22, 0, wr + 1.45, -halfL - 0.05, chrome, { radius: 0.08 });
    addBox(body, 1.25, 0.48, 0.08, 0, wr + 1.15, halfL + 0.08, plateMat, { castShadow: false });

    emergency = addEmergencyLightbar(body, wr + 7.36, halfL - boxLen + 0.85, W - 0.9, [
      [-1.35, wr + 1.65, -halfL - 0.08, true],
      [1.35, wr + 1.65, -halfL - 0.08, false],
      [-halfW + 0.75, wr + 6.85, halfL + 0.1, true],
      [halfW - 0.75, wr + 6.85, halfL + 0.1, true],
    ]);
    mountWheels(-halfL + 4.3, halfL - 4.4, halfW - 0.52, 0.86, true, true);
    lights = addHeadlightsAndTail(body, W - 0.55, -halfL, halfL, wr + 1.5, wr + 1.9);
    cockpit = addCockpitDash(body, spec.fpvOffset[0], spec.fpvOffset[1], spec.fpvOffset[2], W - 1.1);
  } else if (spec.id === "firetruck") {
    const pumpPanel = createFirePumpPanelMaterial();
    const bodySide = createFireBodySideMaterial();
    const ladderMat = cachedMat("ladderMetal", () =>
      new T.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.2, metalness: 0.9 }),
    );
    const brass = cachedMat("fireBrass", () =>
      new T.MeshStandardMaterial({ color: 0xd97706, roughness: 0.25, metalness: 0.9 }),
    );

    // Sculpted crew cab with white roof cap & chrome visor
    addRounded(body, W, 7.15, 10.3, 0, wr + 4.2, -halfL + 5.2, redClear, { radius: 0.42 });
    addRounded(body, W + 0.04, 1.3, 10.34, 0, wr + 7.2, -halfL + 5.2, whiteClear, { radius: 0.36 });
    addRounded(body, W - 0.55, 2.55, 0.22, 0, wr + 5.4, -halfL + 0.14, glass, {
      radius: 0.08,
      castShadow: false,
    });
    addRounded(body, W + 0.08, 2.25, 6.4, 0, wr + 5.3, -halfL + 4.8, glass, {
      radius: 0.08,
      castShadow: false,
    });
    // White & gold reflective stripe on cab
    addBox(body, W + 0.12, 0.7, 10.2, 0, wr + 2.55, -halfL + 5.2, whiteClear);

    // Pump panel + equipment locker body with canvas textures
    const rearLen = L - 10.8;
    const rearZ = halfL - rearLen * 0.5;
    const rearMesh = new T.Mesh(
      new T.BoxGeometry(W, 6.3, rearLen),
      [bodySide, bodySide, redClear, trim, redClear, redClear],
    );
    rearMesh.position.set(0, wr + 3.78, rearZ);
    rearMesh.castShadow = true;
    rearMesh.receiveShadow = true;
    body.add(rearMesh);

    const pumpMesh = new T.Mesh(
      new T.BoxGeometry(W + 0.12, 4.5, 3.3),
      [pumpPanel, pumpPanel, chrome, trim, chrome, chrome],
    );
    pumpMesh.position.set(0, wr + 3.45, -halfL + 12.1);
    body.add(pumpMesh);

    // Extended chrome front bumper, tow hooks, chrome grille & diamond-plate running boards
    addRounded(body, W + 0.4, 1.12, 1.5, 0, wr + 0.78, -halfL - 0.52, chrome, { radius: 0.18 });
    addRounded(body, W * 0.64, 1.95, 0.24, 0, wr + 2.45, -halfL + 0.04, chrome, { radius: 0.1 });
    for (const s of [-1, 1]) {
      addRounded(body, 0.25, 1.4, 0.45, s * (halfW + 0.55), wr + 5.2, -halfL + 1.4, chrome, {
        radius: 0.06,
      });
      addBox(body, 0.5, 0.2, 8.8, s * (halfW + 0.16), wr + 0.5, -halfL + 5.4, chrome);
    }

    // Twin-rail extendable aluminum ladder rack + brass/chrome deck monitor turret
    const ladderLen = rearLen + 4.8;
    for (const s of [-1, 1]) {
      addRounded(body, 0.26, 0.58, ladderLen, s * 1.25, wr + 7.55, rearZ - 1.2, ladderMat, {
        radius: 0.06,
      });
    }
    for (let rz = rearZ - ladderLen * 0.45; rz <= rearZ + ladderLen * 0.45; rz += 2.0) {
      addBox(body, 2.45, 0.14, 0.16, 0, wr + 7.5, rz, ladderMat, { castShadow: false });
    }
    const turretBase = new T.Mesh(new T.CylinderGeometry(0.42, 0.52, 0.9, 12), brass);
    turretBase.position.set(0, wr + 7.35, -halfL + 12.1);
    body.add(turretBase);
    const nozzle = new T.Mesh(new T.CylinderGeometry(0.18, 0.24, 2.1, 12), chrome);
    nozzle.rotation.x = Math.PI / 2 - 0.28;
    nozzle.position.set(0, wr + 7.9, -halfL + 11.4);
    body.add(nozzle);

    addBox(body, 1.35, 0.52, 0.08, 0, wr + 1.0, halfL + 0.08, plateMat, { castShadow: false });

    emergency = addEmergencyLightbar(body, wr + 7.92, -halfL + 2.1, W - 0.6, [
      [-2.15, wr + 2.95, -halfL - 0.08, true],
      [2.15, wr + 2.95, -halfL - 0.08, false],
      [-halfW + 0.65, wr + 7.05, halfL + 0.1, true],
      [halfW - 0.65, wr + 7.05, halfL + 0.1, false],
    ]);
    mountWheels(-halfL + 5.2, halfL - 6.8, halfW - 0.55, 0.98, true, true);
    lights = addHeadlightsAndTail(body, W - 0.55, -halfL + 0.1, halfL, wr + 1.65, wr + 2.15);
    cockpit = addCockpitDash(body, spec.fpvOffset[0], spec.fpvOffset[1], spec.fpvOffset[2], W - 0.95);
  }

  let flashTimer = 0;

  return {
    root,
    body,
    wheels,
    cockpit,
    updateVisuals(dt, state) {
      for (const w of wheels) {
        const omega = w.isFront ? state.frontWheelOmega : state.rearWheelOmega;
        w.spinGroup.rotation.x -= (omega ?? state.forwardSpeed / w.radius) * dt;
        if (w.isFront) {
          w.steerPivot.rotation.y = -state.steerAngle;
        }
      }
      body.position.y = state.heave || 0;
      body.rotation.x = state.pitchLean;
      body.rotation.z = state.rollLean;
      if (cockpit?.steeringWheel) {
        cockpit.steeringWheel.rotation.z = -state.steerAngle * 2.2;
      }

      if (lights) {
        const hlOn = state.headlightsOn;
        lights.headMat.color.setRGB(hlOn ? 2.4 : 0.45, hlOn ? 2.25 : 0.45, hlOn ? 1.9 : 0.45);
        lights.beam.intensity = hlOn ? (state.isDark ? 120 : 22) : 0;
        if (lights.wash) lights.wash.mat.opacity = hlOn ? (state.isDark ? 0.3 : 0.08) : 0;
        for (const h of lights.halos || []) {
          h.sprite.visible = hlOn;
          h.mat.opacity = state.isDark ? 0.9 : 0.4;
        }
        lights.tailMat.emissiveIntensity = state.braking ? 3.8 : hlOn ? 1.15 : 0.25;
      }

      if (emergency) {
        if (state.sirenOn) {
          flashTimer += dt * 10.5;
          const phase = Math.floor(flashTimer) % 4;
          const leftOn = phase === 0 || phase === 1;
          const pulse = Math.sin(flashTimer * Math.PI * 2) > 0;
          emergency.redMat.emissiveIntensity = leftOn && pulse ? 6.5 : 0.2;
          emergency.blueMat.emissiveIntensity = !leftOn && pulse ? 6.5 : 0.2;
          emergency.whiteMat.emissiveIntensity = pulse ? 4.8 : 0.15;
          const boost = state.isDark ? 2.1 : 1.15;
          emergency.redLight.intensity = leftOn && pulse ? 65 * boost : 0;
          emergency.blueLight.intensity = !leftOn && pulse ? 65 * boost : 0;
          emergency.redHalo.sprite.visible = leftOn && pulse;
          emergency.blueHalo.sprite.visible = !leftOn && pulse;
        } else {
          emergency.redMat.emissiveIntensity = 0.2;
          emergency.blueMat.emissiveIntensity = 0.2;
          emergency.whiteMat.emissiveIntensity = 0.15;
          emergency.redLight.intensity = 0;
          emergency.blueLight.intensity = 0;
          emergency.redHalo.sprite.visible = false;
          emergency.blueHalo.sprite.visible = false;
        }
      }
    },
    setFirstPerson(isFp) {
      if (cockpit?.dashGroup) cockpit.dashGroup.visible = isFp;
    },
  };
}

// Loads Mint.gg CC0 1.0 realistic ~19k-triangle PBR GLBs (van, box truck, ambulance, aerial fire truck)
// Auto-scales to exact physical dimensions in US survey feet, aligns forward to -Z, grounds tires at y=0,
// and layers dynamic headlights, brake flares, emergency strobes, contact shadow & 1st-person cockpit!
function buildMintGlbVehicle(spec) {
  const root = new T.Group();
  const body = new T.Group();
  root.add(body);

  const halfW = spec.width / 2;
  const halfL = spec.length / 2;
  const headY = spec.id === "van" ? 2.6 : spec.id === "ambulance" ? 2.9 : 3.2;
  const tailY = spec.id === "van" ? 3.0 : 3.1;

  // Under-vehicle soft contact shadow + headlight road-wash
  root.add(createContactShadow(spec.width, spec.length));
  const wash = createHeadlightWash(spec.width, -halfL);
  body.add(wash.mesh);

  // Forward SpotLight beam
  const beam = new T.SpotLight(0xfff1d0, 0, 185, Math.PI / 4.4, 0.55, 1.1);
  beam.position.set(0, headY + 0.5, -halfL - 0.3);
  const beamTarget = new T.Object3D();
  beamTarget.position.set(0, 0.4, -halfL - 68);
  body.add(beam, beamTarget);
  beam.target = beamTarget;

  // Additive headlight & brake-light flare sprites
  const headHalos = [];
  const brakeHalos = [];
  for (const s of [-1, 1]) {
    const hl = createLightHaloSprite(0xfff1cf, 3.4, 2.3);
    hl.sprite.position.set(s * (halfW - 0.9), headY, -halfL - 0.05);
    body.add(hl.sprite);
    headHalos.push(hl);

    const bl = createLightHaloSprite(0xff2222, 2.8, 2.0);
    bl.sprite.position.set(s * (halfW - 0.85), tailY, halfL + 0.08);
    bl.sprite.visible = false;
    body.add(bl.sprite);
    brakeHalos.push(bl);
  }

  // Emergency roof strobes & dynamic red/blue PointLights for Ambulance & Fire Engine
  let strobe = null;
  if (spec.hasSiren) {
    const barY = spec.id === "firetruck" ? spec.height * 0.95 : spec.height * 0.98;
    const barZ = spec.id === "firetruck" ? -halfL + 4.5 : -halfL + 6.8;
    const redHalo = createLightHaloSprite(0xff2a2a, 6.2, 4.0);
    redHalo.sprite.position.set(-halfW * 0.52, barY, barZ);
    const blueHalo = createLightHaloSprite(0x3b82f6, 6.2, 4.0);
    blueHalo.sprite.position.set(halfW * 0.52, barY, barZ);
    const rearRedHalo = createLightHaloSprite(0xff2a2a, 4.6, 3.2);
    rearRedHalo.sprite.position.set(-halfW * 0.6, barY - 0.4, halfL + 0.1);
    const rearBlueHalo = createLightHaloSprite(0x3b82f6, 4.6, 3.2);
    rearBlueHalo.sprite.position.set(halfW * 0.6, barY - 0.4, halfL + 0.1);
    const redLight = new T.PointLight(0xff2222, 0, 90, 1.3);
    redLight.position.set(-halfW * 0.55, barY + 1.2, barZ);
    const blueLight = new T.PointLight(0x3b82f6, 0, 90, 1.3);
    blueLight.position.set(halfW * 0.55, barY + 1.2, barZ);
    body.add(redHalo.sprite, blueHalo.sprite, rearRedHalo.sprite, rearBlueHalo.sprite, redLight, blueLight);
    strobe = { redHalo, blueHalo, rearRedHalo, rearBlueHalo, redLight, blueLight };
  }

  // Cockpit dash visible in 1st-person mode
  const cockpit = addCockpitDash(
    body,
    spec.fpvOffset[0],
    spec.fpvOffset[1],
    spec.fpvOffset[2],
    spec.width - 1.1,
  );
  cockpit.dashGroup.visible = false;

  // Lightweight rounded placeholder while GLB downloads
  const fallbackGroup = new T.Group();
  const phMat = new T.MeshStandardMaterial({
    color: spec.id === "firetruck" ? 0xc81e1e : 0xf1f5f9,
    roughness: 0.35,
    metalness: 0.2,
  });
  addRounded(fallbackGroup, spec.width * 0.92, spec.height * 0.72, spec.length * 0.94, 0, spec.height * 0.45, 0, phMat, {
    radius: 0.45,
  });
  body.add(fallbackGroup);

  let glbRoot = null;
  let firstPersonActive = false;

  if (typeof window !== "undefined" && spec.glb) {
    getGltfLoader()
      .loadAsync(spec.glb)
      .then(({ scene: gltfScene }) => {
        gltfScene.rotation.y = spec.glbYawOffset || 0;
        gltfScene.updateMatrixWorld(true);
        const box = new T.Box3().setFromObject(gltfScene);
        const size = box.getSize(new T.Vector3());
        const center = box.getCenter(new T.Vector3());
        const scale = spec.length / Math.max(size.z, 0.01);
        gltfScene.scale.setScalar(scale);
        gltfScene.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);

        gltfScene.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true;
          o.receiveShadow = true;
          if (o.material) {
            o.material.envMapIntensity = 1.05;
          }
        });

        body.remove(fallbackGroup);
        glbRoot = gltfScene;
        glbRoot.visible = !firstPersonActive;
        body.add(glbRoot);
      })
      .catch(() => {});
  }

  let flashTimer = 0;

  return {
    root,
    body,
    cockpit,
    updateVisuals(dt, state) {
      body.position.y = state.heave || 0;
      body.rotation.x = state.pitchLean;
      body.rotation.z = state.rollLean;
      if (cockpit?.steeringWheel) {
        cockpit.steeringWheel.rotation.z = -state.steerAngle * 2.2;
      }

      const hlOn = state.headlightsOn;
      beam.intensity = hlOn ? (state.isDark ? 125 : 22) : 0;
      wash.mat.opacity = hlOn ? (state.isDark ? 0.32 : 0.08) : 0;
      for (const h of headHalos) {
        h.sprite.visible = hlOn;
        h.mat.opacity = state.isDark ? 0.92 : 0.4;
      }
      for (const b of brakeHalos) {
        b.sprite.visible = Boolean(state.braking || (hlOn && state.isDark));
        b.mat.opacity = state.braking ? 0.95 : 0.32;
      }

      if (strobe) {
        if (state.sirenOn) {
          flashTimer += dt * 10.5;
          const phase = Math.floor(flashTimer) % 4;
          const leftOn = phase === 0 || phase === 1;
          const pulse = Math.sin(flashTimer * Math.PI * 2) > 0;
          const boost = state.isDark ? 2.1 : 1.2;
          strobe.redLight.intensity = leftOn && pulse ? 72 * boost : 0;
          strobe.blueLight.intensity = !leftOn && pulse ? 72 * boost : 0;
          strobe.redHalo.sprite.visible = leftOn && pulse;
          strobe.blueHalo.sprite.visible = !leftOn && pulse;
          strobe.rearRedHalo.sprite.visible = !leftOn && pulse;
          strobe.rearBlueHalo.sprite.visible = leftOn && pulse;
        } else {
          strobe.redLight.intensity = 0;
          strobe.blueLight.intensity = 0;
          strobe.redHalo.sprite.visible = false;
          strobe.blueHalo.sprite.visible = false;
          strobe.rearRedHalo.sprite.visible = false;
          strobe.rearBlueHalo.sprite.visible = false;
        }
      }
    },
    setFirstPerson(isFp) {
      firstPersonActive = isFp;
      if (cockpit?.dashGroup) cockpit.dashGroup.visible = isFp;
      if (glbRoot) glbRoot.visible = !isFp;
      fallbackGroup.visible = !isFp && !glbRoot;
    },
  };
}

export function createVehicleVisual(spec) {
  if (spec.category === "drone") return buildQuadcopter(spec);
  if (spec.glb && spec.glb.startsWith("tour/")) return buildCC0GlbVehicle(spec);
  if (spec.glb) return buildMintGlbVehicle(spec);
  return buildSculptedCommercialVehicle(spec);
}
