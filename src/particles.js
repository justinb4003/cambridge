// Subtle, Realistic Tire Smoke Wisps + Persistent Asphalt Skid Marks + Rain Streaks.
// Uses soft radial-gradient sprite puffs (no chunky polygon smoke blobs!) triggered only on
// genuine heavy wheelspin, handbrake slides, or hard braking lockups.
import * as T from "three";

const MAX_PUFFS = 80;
const MAX_SKIDS = 360;
const MAX_SPARKS = 64;
const RAIN_COUNT = 520;

function createSoftSmokeTexture() {
  if (typeof document === "undefined") return null;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const c = cv.getContext("2d");
  const g = c.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0.0, "rgba(235, 240, 245, 0.52)");
  g.addColorStop(0.38, "rgba(225, 232, 240, 0.24)");
  g.addColorStop(0.75, "rgba(210, 218, 228, 0.06)");
  g.addColorStop(1.0, "rgba(210, 218, 228, 0.0)");
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

export function createParticleSystem(scene) {
  // --- Soft Translucent Tire Smoke Wisps (pooled Sprites) ---
  const smokeTex = createSoftSmokeTexture();
  const puffs = [];
  const puffGroup = new T.Group();
  scene.add(puffGroup);

  for (let i = 0; i < MAX_PUFFS; i++) {
    const mat = new T.SpriteMaterial({
      map: smokeTex,
      color: 0xe6ecf2,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sprite = new T.Sprite(mat);
    sprite.visible = false;
    puffGroup.add(sprite);
    puffs.push({
      sprite,
      mat,
      alive: false,
      age: 0,
      life: 0.7,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      scale0: 0.8,
      scale1: 2.6,
      maxOpacity: 0.24,
    });
  }
  let puffCursor = 0;

  function spawnWisp(x, y, z, vx, vy, vz, scale0, scale1, life, maxOpacity, hexColor) {
    const p = puffs[puffCursor];
    puffCursor = (puffCursor + 1) % MAX_PUFFS;
    p.alive = true;
    p.age = 0;
    p.life = life;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.scale0 = scale0;
    p.scale1 = scale1;
    p.maxOpacity = maxOpacity;
    p.mat.color.setHex(hexColor);
    p.sprite.visible = true;
  }

  // --- Persistent Asphalt Tire Skid Marks ---
  const skidGeo = new T.PlaneGeometry(1, 1);
  skidGeo.rotateX(-Math.PI / 2);
  const skidMat = new T.MeshBasicMaterial({
    color: 0x0d0f13,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const skidMesh = new T.InstancedMesh(skidGeo, skidMat, MAX_SKIDS);
  skidMesh.frustumCulled = false;
  skidMesh.renderOrder = 1;
  const hiddenMatrix = new T.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < MAX_SKIDS; i++) skidMesh.setMatrixAt(i, hiddenMatrix);
  skidMesh.instanceMatrix.needsUpdate = true;
  scene.add(skidMesh);

  let skidCursor = 0;
  const skidDummy = new T.Object3D();
  const prevTirePos = new Map();

  function stampSkid(key, wx, wy, tireWidth, active) {
    const prev = prevTirePos.get(key);
    if (!active) {
      prevTirePos.delete(key);
      return;
    }
    if (prev) {
      const dx = wx - prev.x;
      const dy = wy - prev.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= 0.8 && dist < 18) {
        const mx = (wx + prev.x) * 0.5;
        const my = (wy + prev.y) * 0.5;
        const heading = Math.atan2(dx, dy);
        skidDummy.position.set(mx, 0.08, -my);
        skidDummy.rotation.set(0, -heading, 0);
        skidDummy.scale.set(tireWidth, 1, dist + 0.3);
        skidDummy.updateMatrix();
        skidMesh.setMatrixAt(skidCursor, skidDummy.matrix);
        skidCursor = (skidCursor + 1) % MAX_SKIDS;
        skidMesh.instanceMatrix.needsUpdate = true;
        prevTirePos.set(key, { x: wx, y: wy });
      } else if (dist >= 18) {
        prevTirePos.set(key, { x: wx, y: wy });
      }
      // Emit metallic sparks on guardrail/building/pole/traffic scrapes & hard hits
      if ((state.sparkIntensity || 0) > 0.08) {
        emitSparks(
          state.sparkX ?? state.x,
          state.sparkY ?? state.y,
          state.alt || 0,
          state.vx || 0,
          state.vy || 0,
          state.sparkIntensity,
        );
      }
    } else {
      prevTirePos.set(key, { x: wx, y: wy });
    }
  }

  // --- Rain Streaks ---
  const rainPos = new Float32Array(RAIN_COUNT * 6);
  const rainDrops = Array.from({ length: RAIN_COUNT }, () => ({
    ox: (Math.random() - 0.5) * 180,
    oy: Math.random() * 95 + 2,
    oz: (Math.random() - 0.5) * 180,
    speed: 62 + Math.random() * 28,
  }));
  const rainGeo = new T.BufferGeometry();
  rainGeo.setAttribute("position", new T.BufferAttribute(rainPos, 3));
  const rainMat = new T.LineBasicMaterial({
    color: 0xc9dff5,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const rainLines = new T.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  scene.add(rainLines);

  // --- Ballistic Metallic Scrape & Impact Sparks (catches UnrealBloomPass glow!) ---
  const sparkPos = new Float32Array(MAX_SPARKS * 6);
  const sparks = Array.from({ length: MAX_SPARKS }, () => ({
    alive: false,
    age: 0,
    life: 0.35,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
  }));
  const sparkGeo = new T.BufferGeometry();
  sparkGeo.setAttribute("position", new T.BufferAttribute(sparkPos, 3));
  const sparkMat = new T.LineBasicMaterial({
    color: new T.Color(3.2, 1.9, 0.45),
    transparent: true,
    opacity: 0.92,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  const sparkLines = new T.LineSegments(sparkGeo, sparkMat);
  sparkLines.frustumCulled = false;
  scene.add(sparkLines);
  let sparkCursor = 0;

  function emitSparks(wx, wy, alt, vxCar, vyCar, intensity) {
    const count = Math.min(14, Math.max(3, Math.round(intensity * 12)));
    for (let i = 0; i < count; i++) {
      const s = sparks[sparkCursor];
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
      const a = Math.random() * Math.PI * 2;
      const spd = 8 + Math.random() * 22 * (0.6 + intensity);
      s.alive = true;
      s.age = 0;
      s.life = 0.22 + Math.random() * 0.26;
      s.x = wx + (Math.random() - 0.5) * 0.5;
      s.y = alt + 1.1 + Math.random() * 1.1;
      s.z = -wy + (Math.random() - 0.5) * 0.5;
      s.vx = vxCar * 0.35 + Math.cos(a) * spd;
      s.vy = 4 + Math.random() * 12;
      s.vz = -vyCar * 0.35 + Math.sin(a) * spd;
    }
  }

  let emitAccum = 0;

  function update(dt, spec, state, isRain) {
    emitAccum += dt;

    if (spec.category === "wheeled") {
      const sinY = Math.sin(state.yaw);
      const cosY = Math.cos(state.yaw);
      const rearDist = (spec.wheelbase || 10) * 0.5;
      const halfTrack = (spec.track || spec.width * 0.84) * 0.5;
      const tireW = Math.max(0.6, (spec.width || 6.5) * 0.1);

      const slipIntensity = Math.max(
        state.peelOut || 0,
        state.lateralSlip || 0,
        state.wheelLock ? 0.75 : 0,
      );
      const leavingMarks = slipIntensity > 0.38;

      for (const side of [-1, 1]) {
        const wx = state.x - sinY * rearDist + cosY * (side * halfTrack);
        const wy = state.y - cosY * rearDist - sinY * (side * halfTrack);
        stampSkid(side < 0 ? "rl" : "rr", wx, wy, tireW, leavingMarks);
      }

      // Subtle translucent smoke wisps ONLY on genuine heavy wheelspin / hard drift / lockup
      if (slipIntensity > 0.42 && emitAccum > Math.max(0.055, 0.12 - slipIntensity * 0.06)) {
        emitAccum = 0;
        const smokeCol = isRain ? 0xc2d5e8 : 0xe4e9ef;
        const alpha = Math.min(0.28, (slipIntensity - 0.35) * 0.42);
        for (const side of [-1, 1]) {
          const wx = state.x - sinY * rearDist + cosY * (side * halfTrack);
          const wy = state.y - cosY * rearDist - sinY * (side * halfTrack);
          spawnWisp(
            wx + (Math.random() - 0.5) * 0.35,
            0.48,
            -wy + (Math.random() - 0.5) * 0.35,
            (Math.random() - 0.5) * 2.5 - sinY * (state.peelOut * 4.5),
            0.9 + slipIntensity * 1.4,
            (Math.random() - 0.5) * 2.5 + cosY * (state.peelOut * 4.5),
            0.85,
            2.3 + slipIntensity * 1.2,
            0.55 + slipIntensity * 0.35,
            alpha,
            smokeCol,
          );
        }
      }
      // Emit metallic sparks on guardrail/building/pole/traffic scrapes & hard hits
      if ((state.sparkIntensity || 0) > 0.08) {
        emitSparks(
          state.sparkX ?? state.x,
          state.sparkY ?? state.y,
          state.alt || 0,
          state.vx || 0,
          state.vy || 0,
          state.sparkIntensity,
        );
      }
    } else {
      prevTirePos.clear();
      // Subtle low-altitude rotor dust
      if (state.alt < 9 && state.thrustNorm > 0.35 && emitAccum > 0.1) {
        emitAccum = 0;
        const angle = Math.random() * Math.PI * 2;
        spawnWisp(
          state.x + Math.cos(angle) * 1.4,
          Math.max(0.3, state.alt - 3.5),
          -state.y + Math.sin(angle) * 1.4,
          Math.cos(angle) * 6,
          0.4,
          Math.sin(angle) * 6,
          0.6,
          1.8,
          0.4,
          0.14,
          0xcbd5e1,
        );
      }
    }

    // Update smoke wisps with smooth fade-in and fade-out
    for (let i = 0; i < MAX_PUFFS; i++) {
      const p = puffs[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        p.sprite.visible = false;
        continue;
      }
      const t = p.age / p.life;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= Math.exp(-3.0 * dt);
      p.vz *= Math.exp(-3.0 * dt);

      const s = p.scale0 + (p.scale1 - p.scale0) * t;
      const env = Math.sin(Math.min(1, t * 4) * Math.PI * 0.5) * (1 - t);
      p.sprite.position.set(p.x, p.y, p.z);
      p.sprite.scale.set(s, s, 1);
      p.mat.opacity = p.maxOpacity * env;
    }

    // Update ballistic sparks
    let anySpark = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = sparks[i];
      const j = i * 6;
      if (!s.alive) {
        sparkPos[j] = sparkPos[j + 1] = sparkPos[j + 2] = 0;
        sparkPos[j + 3] = sparkPos[j + 4] = sparkPos[j + 5] = 0;
        continue;
      }
      s.age += dt;
      if (s.age >= s.life) {
        s.alive = false;
        sparkPos[j] = sparkPos[j + 1] = sparkPos[j + 2] = 0;
        sparkPos[j + 3] = sparkPos[j + 4] = sparkPos[j + 5] = 0;
        continue;
      }
      anySpark = true;
      s.vy -= 36 * dt;
      s.x += s.vx * dt;
      s.y = Math.max(0.08, s.y + s.vy * dt);
      s.z += s.vz * dt;
      const tail = 0.045;
      sparkPos[j] = s.x;
      sparkPos[j + 1] = s.y;
      sparkPos[j + 2] = s.z;
      sparkPos[j + 3] = s.x - s.vx * tail;
      sparkPos[j + 4] = s.y - s.vy * tail;
      sparkPos[j + 5] = s.z - s.vz * tail;
    }
    sparkLines.visible = anySpark;
    if (anySpark) sparkGeo.attributes.position.needsUpdate = true;

    // Rain streaks
    rainLines.visible = Boolean(isRain);
    if (isRain) {
      const cx = state.x;
      const cy = Math.max(0, state.alt || 0);
      const cz = -state.y;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const d = rainDrops[i];
        d.oy -= d.speed * dt;
        d.ox += 6 * dt;
        if (d.oy < -2) {
          d.oy = 90 + Math.random() * 20;
          d.ox = (Math.random() - 0.5) * 180;
          d.oz = (Math.random() - 0.5) * 180;
        }
        const j = i * 6;
        rainPos[j] = cx + d.ox;
        rainPos[j + 1] = cy + d.oy;
        rainPos[j + 2] = cz + d.oz;
        rainPos[j + 3] = cx + d.ox - 0.45;
        rainPos[j + 4] = cy + d.oy + 3.4;
        rainPos[j + 5] = cz + d.oz - 0.15;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }
  }

  return { update };
}
