// Dual-mode Camera Rig: Third-Person Chase (with anti-clipping & orbit) and First-Person (Cockpit / FPV Drone).
import * as T from "three";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createCameraRig(camera) {
  let mode = "third"; // "third" | "first"
  let orbitYaw = 0;
  let orbitPitch = 0.14;
  let zoomScale = 1.0;
  let orbitIdleTime = 0;

  const currentPos = new T.Vector3();
  const currentLook = new T.Vector3();
  const desiredPos = new T.Vector3();
  const desiredLook = new T.Vector3();
  const localVec = new T.Vector3();
  const camQuat = new T.Quaternion();
  const tiltQuat = new T.Quaternion();
  const lookBackQuat = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI);
  const axisX = new T.Vector3(1, 0, 0);
  const axisY = new T.Vector3(0, 1, 0);
  let initialized = false;
  let shakeTime = 0;

  function setMode(nextMode) {
    mode = nextMode === "first" ? "first" : "third";
    orbitYaw = 0;
    orbitPitch = mode === "first" ? 0 : 0.14;
    initialized = false;
    return mode;
  }

  function toggleMode() {
    return setMode(mode === "third" ? "first" : "third");
  }

  function snap() {
    initialized = false;
  }

  function update(dt, spec, state, vehicleObj, lookInput, lookBack, collision) {
    shakeTime += dt * 42;
    const shakeAmp = (state.shakeIntensity || 0) * (mode === "first" ? 0.14 : 0.38);
    const shakeX = shakeAmp > 0.002 ? Math.sin(shakeTime * 1.7) * shakeAmp : 0;
    const shakeY = shakeAmp > 0.002 ? Math.cos(shakeTime * 2.3) * shakeAmp * 0.85 : 0;

    // Handle mouse-drag & gamepad right-stick orbit
    const hasLook =
      Math.abs(lookInput.dx) > 0.01 ||
      Math.abs(lookInput.dy) > 0.01 ||
      Math.abs(lookInput.padX) > 0.01 ||
      Math.abs(lookInput.padY) > 0.01;

    if (hasLook) {
      orbitYaw -= lookInput.dx * 0.0055 + lookInput.padX * dt * 2.4;
      orbitPitch = clamp(
        orbitPitch + lookInput.dy * 0.0045 + lookInput.padY * dt * 1.6,
        mode === "first" ? -0.45 : -0.15,
        mode === "first" ? 0.55 : 1.05,
      );
      orbitIdleTime = 0;
    } else {
      orbitIdleTime += dt;
      // Gently re-center orbit when moving
      if (orbitIdleTime > 1.4 && (state.speedMph > 2.5 || mode === "first")) {
        orbitYaw *= Math.exp(-3.0 * dt);
        const targetPitch = mode === "first" ? 0 : 0.14;
        orbitPitch += (targetPitch - orbitPitch) * Math.min(1, dt * 2.5);
      }
    }

    if (Math.abs(lookInput.wheel) > 0.1 && mode === "third") {
      zoomScale = clamp(zoomScale + lookInput.wheel * 0.0008, 0.65, 1.85);
    }

    // Dynamic FOV with speed
    const baseFov =
      mode === "first" ? (spec.category === "drone" ? 86 : 74) : spec.category === "drone" ? 68 : 64;
    const speedFov = clamp((state.speedMph || 0) * 0.14, 0, 12);
    const targetFov = baseFov + speedFov;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
      camera.updateProjectionMatrix();
    }

    vehicleObj.updateMatrixWorld(true);

    if (mode === "first") {
      // --- FIRST-PERSON COCKPIT / FPV DRONE ---
      localVec.set(spec.fpvOffset[0], spec.fpvOffset[1], spec.fpvOffset[2]);
      if (spec.category === "drone") {
        // Mount directly on drone nose in local frame
        localVec.applyQuaternion(state.quaternion);
        camera.position.set(
          state.x + localVec.x,
          state.alt + localVec.y,
          -state.y + localVec.z,
        );
        if (state.flightMode === "acro") {
          // True FPV camera: locked to quadcopter body with +14 deg racing up-tilt!
          camQuat.copy(state.quaternion);
          tiltQuat.setFromAxisAngle(axisX, 0.24);
          camQuat.multiply(tiltQuat);
        } else {
          // Stabilized gimballed FPV camera: smooth horizon + slight organic bank
          const euler = new T.Euler(
            clamp(-state.pitch * 0.35 - orbitPitch, -0.85, 0.85),
            -state.yaw + orbitYaw,
            -state.roll * 0.3,
            "YXZ",
          );
          camQuat.setFromEuler(euler);
        }
        if (lookBack) camQuat.multiply(lookBackQuat);
        camera.quaternion.copy(camQuat);
      } else {
        // Wheeled vehicle cockpit: driver seat anchored to sprung cab with subtle vestibular stabilization
        const bodyObj = vehicleObj?.userData?.body;
        if (bodyObj) {
          localVec.set(spec.fpvOffset[0], spec.fpvOffset[1], spec.fpvOffset[2]);
          localVec.applyMatrix4(bodyObj.matrixWorld);
          camera.position.copy(localVec);
        } else {
          const sinY = Math.sin(state.yaw);
          const cosY = Math.cos(state.yaw);
          const lx = spec.fpvOffset[0];
          const ly = spec.fpvOffset[1];
          const lz = spec.fpvOffset[2];
          const worldX = state.x + lx * cosY - lz * sinY;
          const worldY = state.y - lx * sinY - lz * cosY;
          camera.position.set(worldX, ly + (state.heave || 0), -worldY);
        }

        const steerLook = -state.steerAngle * 0.14;
        const euler = new T.Euler(
          state.pitchLean * 0.65 - orbitPitch,
          -state.yaw + orbitYaw + steerLook + (lookBack ? Math.PI : 0),
          state.rollLean * 0.5,
          "YXZ",
        );
        camera.quaternion.setFromEuler(euler);
        if (shakeAmp > 0.002) {
          camera.position.x += shakeX;
          camera.position.y += shakeY;
        }
      }
      currentPos.copy(camera.position);
      initialized = true;
      return;
    }

    // --- THIRD-PERSON CHASE CAMERA (GTA-style velocity-blended follow) ---
    let baseYaw = state.yaw;
    if (spec.category === "wheeled" && state.speedMph > 5 && state.forwardSpeed > 2) {
      const velYaw = Math.atan2(state.vx, state.vy);
      const diff = Math.atan2(Math.sin(velYaw - state.yaw), Math.cos(velYaw - state.yaw));
      const blend = clamp((state.speedMph - 5) / 22, 0, 1) * 0.42;
      baseYaw = state.yaw + diff * blend;
    }
    const yawView = baseYaw - orbitYaw + (lookBack ? Math.PI : 0);
    const dist = spec.chaseDist * zoomScale;
    const pitchH = Math.sin(orbitPitch) * dist;
    const horizDist = Math.cos(orbitPitch) * dist;

    const targetAlt =
      spec.category === "drone" ? state.alt + 1.2 : (state.alt || 0) + Math.max(3.2, (spec.height || 5) * 0.62);
    desiredLook.set(
      state.x + Math.sin(state.yaw) * (spec.category === "drone" ? 6 : 8),
      targetAlt,
      -(state.y + Math.cos(state.yaw) * (spec.category === "drone" ? 6 : 8)),
    );

    let camX = state.x - Math.sin(yawView) * horizDist;
    let camY = state.y - Math.cos(yawView) * horizDist;
    let camAlt = Math.max(2.5, (state.alt || 0) + spec.chaseHeight * zoomScale + pitchH);

    // Prevent buildings from blocking chase camera view
    if (collision && !lookInput.dragging) {
      const safe = collision.clipCamera(state.x, state.y, targetAlt, camX, camY, camAlt, 2.2);
      camX = safe.x;
      camY = safe.y;
      camAlt = safe.alt;
    }

    desiredPos.set(camX, camAlt, -camY);

    if (!initialized) {
      currentPos.copy(desiredPos);
      currentLook.copy(desiredLook);
      initialized = true;
    } else {
      const posAlpha = 1 - Math.exp(-9.5 * dt);
      const lookAlpha = 1 - Math.exp(-13.0 * dt);
      currentPos.lerp(desiredPos, posAlpha);
      currentLook.lerp(desiredLook, lookAlpha);
    }

    camera.position.copy(currentPos);
    if (shakeAmp > 0.002) {
      camera.position.x += shakeX;
      camera.position.y += shakeY;
    }
    camera.lookAt(currentLook);
  }

  return {
    getMode: () => mode,
    setMode,
    toggleMode,
    snap,
    update,
  };
}
