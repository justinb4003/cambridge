// Unified Keyboard, Mouse & HTML5 Gamepad Input Manager.
// Supports both wheeled driving controls and Mode-2 FPV quadcopter flight controls.

const DEADZONE = 0.12;

export function applyDeadzone(value, deadzone = DEADZONE, curve = 1.35) {
  if (!Number.isFinite(value)) return 0;
  const abs = Math.abs(value);
  if (abs <= deadzone) return 0;
  const norm = Math.min(1, (abs - deadzone) / (1 - deadzone));
  return Math.sign(value) * Math.pow(norm, curve);
}

export function createInputManager(targetElement = window) {
  const keys = new Set();
  const prevKeys = new Set();
  const prevPadButtons = new Map();

  // Touch / on-screen virtual control state (updated by mobile touch overlay)
  const touchState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    horn: false,
    droneThrottle: 0,
    droneYaw: 0,
    dronePitch: 0,
    droneRoll: 0,
    actions: {
      toggleCamera: false,
      toggleSiren: false,
      toggleDroneMode: false,
      toggleHeadlights: false,
      resetVehicle: false,
      cycleLight: false,
      spawnDelta: 0,
      vehicleDelta: 0,
      vehicleSwitchIndex: -1,
      toggleMute: false,
      toggleHelp: false,
    },
  };

  let connectedPadName = null;
  let pointerDragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let lookDeltaX = 0;
  let lookDeltaY = 0;
  let wheelDelta = 0;
  let anyUserGesture = false;
  let smoothKbThrottle = 0;
  let smoothKbBrake = 0;
  let lastPollTime = typeof performance !== "undefined" ? performance.now() : 0;

  const isTyping = (el) =>
    el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);

  const onKeyDown = (e) => {
    anyUserGesture = true;
    if (isTyping(e.target)) return;
    if (
      ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Tab"].includes(e.code)
    ) {
      e.preventDefault();
    }
    keys.add(e.code);
  };

  const onKeyUp = (e) => {
    keys.delete(e.code);
  };

  const onBlur = () => {
    keys.clear();
    pointerDragging = false;
  };

  const onPointerDown = (e) => {
    anyUserGesture = true;
    if (e.target.closest?.("[data-ui]")) return;
    if (e.button === 0 || e.button === 2) {
      pointerDragging = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
    }
  };

  const onPointerMove = (e) => {
    if (!pointerDragging) return;
    lookDeltaX += e.clientX - lastPointerX;
    lookDeltaY += e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
  };

  const onPointerUp = () => {
    pointerDragging = false;
  };

  const onWheel = (e) => {
    if (e.target.closest?.("[data-ui]")) return;
    wheelDelta += e.deltaY;
  };

  const onGamepadConnected = (e) => {
    anyUserGesture = true;
    connectedPadName = e.gamepad?.id || "Gamepad";
  };

  const onGamepadDisconnected = () => {
    connectedPadName = null;
    prevPadButtons.clear();
  };

  window.addEventListener("keydown", onKeyDown, { passive: false });
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  window.addEventListener("gamepadconnected", onGamepadConnected);
  window.addEventListener("gamepaddisconnected", onGamepadDisconnected);
  targetElement.addEventListener?.("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  targetElement.addEventListener?.("wheel", onWheel, { passive: true });

  const keyDown = (...codes) => codes.some((c) => keys.has(c));
  const keyJustPressed = (...codes) => codes.some((c) => keys.has(c) && !prevKeys.has(c));

  function readGamepad() {
    const list = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].connected) {
        pad = list[i];
        break;
      }
    }
    if (!pad) {
      connectedPadName = null;
      return null;
    }
    connectedPadName = pad.id || "Gamepad";
    const btnVal = (idx) => {
      const b = pad.buttons?.[idx];
      if (!b) return 0;
      return typeof b.value === "number" ? b.value : b.pressed ? 1 : 0;
    };
    const btnDown = (idx) => Boolean(pad.buttons?.[idx]?.pressed || btnVal(idx) > 0.5);
    const btnJust = (idx) => {
      const now = btnDown(idx);
      const was = prevPadButtons.get(idx) || false;
      return now && !was;
    };
    return {
      pad,
      lx: applyDeadzone(pad.axes?.[0] ?? 0),
      ly: applyDeadzone(pad.axes?.[1] ?? 0),
      rx: applyDeadzone(pad.axes?.[2] ?? 0),
      ry: applyDeadzone(pad.axes?.[3] ?? 0),
      rt: btnVal(7),
      lt: btnVal(6),
      btnDown,
      btnJust,
    };
  }

  function poll(mode = "wheeled") {
    const gp = readGamepad();
    if (gp) {
      // Detect any button/axis press as user gesture for audio unlock
      if (
        Math.abs(gp.lx) > 0.2 ||
        Math.abs(gp.ly) > 0.2 ||
        Math.abs(gp.rx) > 0.2 ||
        Math.abs(gp.ry) > 0.2 ||
        gp.rt > 0.2 ||
        gp.lt > 0.2 ||
        gp.pad.buttons?.some((b) => b.pressed)
      ) {
        anyUserGesture = true;
      }
    }

    // --- Shared actions ---
    let vehicleSwitchIndex = touchState.actions.vehicleSwitchIndex;
    for (let i = 1; i <= 7; i++) {
      if (keyJustPressed("Digit" + i)) vehicleSwitchIndex = i - 1;
    }
    const vehicleDelta =
      touchState.actions.vehicleDelta +
      (keyJustPressed("BracketRight") || (gp?.btnJust(5) ?? false) ? 1 : 0) -
      (keyJustPressed("BracketLeft") || (gp?.btnJust(4) ?? false) ? 1 : 0);

    const toggleCamera =
      touchState.actions.toggleCamera || keyJustPressed("KeyC") || (gp?.btnJust(3) ?? false); // C or Y/Triangle
    const resetVehicle =
      touchState.actions.resetVehicle || keyJustPressed("KeyR") || (gp?.btnJust(9) ?? false); // R or Start
    const cycleLight =
      touchState.actions.cycleLight || keyJustPressed("KeyL") || (gp?.btnJust(12) ?? false); // L or D-Pad Up
    const spawnDelta =
      touchState.actions.spawnDelta +
      (keyJustPressed("KeyT") || (gp?.btnJust(15) ?? false) ? 1 : 0) -
      (gp?.btnJust(14) ? 1 : 0);
    const toggleHelp =
      touchState.actions.toggleHelp || keyJustPressed("Tab") || keyJustPressed("Slash");
    const toggleMute = touchState.actions.toggleMute || keyJustPressed("KeyM");
    const toggleLabels = keyJustPressed("KeyB");
    const toggleMissions = keyJustPressed("KeyJ");
    const toggleHeadlights = touchState.actions.toggleHeadlights || keyJustPressed("KeyH");
    const lookBack = keyDown("KeyV") || (gp?.btnDown(11) ?? false);

    // --- Mode-specific controls ---
    let drive = null;
    let drone = null;
    let toggleSiren = false;
    let toggleDroneMode = false;
    let horn = false;

    if (mode === "drone") {
      const kbThrottle =
        (keyDown("Space", "ArrowUp") ? 1 : 0) -
        (keyDown("ShiftLeft", "ShiftRight", "ControlLeft", "ArrowDown") ? 1 : 0);
      const kbYaw = (keyDown("KeyE", "ArrowRight") ? 1 : 0) - (keyDown("KeyQ", "ArrowLeft") ? 1 : 0);
      const kbPitch = (keyDown("KeyW") ? 1 : 0) - (keyDown("KeyS") ? 1 : 0);
      const kbRoll = (keyDown("KeyD") ? 1 : 0) - (keyDown("KeyA") ? 1 : 0);

      const gpThrottle = gp ? -gp.ly + (gp.rt - gp.lt) * 0.6 : 0;
      const gpYaw = gp ? gp.lx : 0;
      const gpPitch = gp ? -gp.ry : 0;
      const gpRoll = gp ? gp.rx : 0;

      drone = {
        throttle: Math.max(-1, Math.min(1, kbThrottle + gpThrottle + touchState.droneThrottle)),
        yaw: Math.max(-1, Math.min(1, kbYaw + gpYaw + touchState.droneYaw)),
        pitch: Math.max(-1, Math.min(1, kbPitch + gpPitch + touchState.dronePitch)),
        roll: Math.max(-1, Math.min(1, kbRoll + gpRoll + touchState.droneRoll)),
      };
      toggleDroneMode =
        touchState.actions.toggleDroneMode || keyJustPressed("KeyF") || (gp?.btnJust(2) ?? false);
    } else {
      const nowMs = typeof performance !== "undefined" ? performance.now() : lastPollTime + 16.67;
      const pollDt = Math.min(0.05, Math.max(0.001, (nowMs - lastPollTime) / 1000));
      lastPollTime = nowMs;

      const kbThrottleRaw = keyDown("KeyW", "ArrowUp") ? 1 : 0;
      const kbBrakeRaw = keyDown("KeyS", "ArrowDown") ? 1 : 0;
      const kbSteer =
        (keyDown("KeyD", "ArrowRight") ? 1 : 0) - (keyDown("KeyA", "ArrowLeft") ? 1 : 0);

      // Progressive pedal ramp on keyboard so pressing W/S feels like a real pedal, not a binary switch
      if (kbThrottleRaw > smoothKbThrottle) {
        smoothKbThrottle = Math.min(1, smoothKbThrottle + pollDt * 2.6);
      } else {
        smoothKbThrottle = Math.max(0, smoothKbThrottle - pollDt * 7.5);
      }
      if (kbBrakeRaw > smoothKbBrake) {
        smoothKbBrake = Math.min(1, smoothKbBrake + pollDt * 3.4);
      } else {
        smoothKbBrake = Math.max(0, smoothKbBrake - pollDt * 9.0);
      }

      const gpThrottle = gp ? Math.max(gp.rt, Math.max(0, -gp.ly) * 0.75) : 0;
      const gpBrake = gp ? Math.max(gp.lt, Math.max(0, gp.ly) * 0.75) : 0;
      const gpSteer = gp ? gp.lx : 0;
      const isAnalogSteer = Math.abs(gpSteer) > 0.02 || Math.abs(touchState.steer) > 0.02;

      drive = {
        throttle: Math.min(1, Math.max(smoothKbThrottle, gpThrottle, touchState.throttle)),
        brake: Math.min(1, Math.max(smoothKbBrake, gpBrake, touchState.brake)),
        steer: Math.max(-1, Math.min(1, kbSteer + gpSteer + touchState.steer)),
        handbrake: touchState.handbrake || keyDown("Space") || (gp?.btnDown(0) ?? false),
        isKeyboardSteer: !isAnalogSteer && kbSteer !== 0,
      };
      toggleSiren =
        touchState.actions.toggleSiren || keyJustPressed("KeyE") || (gp?.btnJust(2) ?? false);
      horn = touchState.horn || keyDown("KeyG") || (gp?.btnDown(13) ?? false);
    }

    // Clear one-shot touch actions
    touchState.actions.toggleCamera = false;
    touchState.actions.toggleSiren = false;
    touchState.actions.toggleDroneMode = false;
    touchState.actions.toggleHeadlights = false;
    touchState.actions.resetVehicle = false;
    touchState.actions.cycleLight = false;
    touchState.actions.spawnDelta = 0;
    touchState.actions.vehicleDelta = 0;
    touchState.actions.vehicleSwitchIndex = -1;
    touchState.actions.toggleMute = false;
    touchState.actions.toggleHelp = false;

    const look = {
      dx: lookDeltaX,
      dy: lookDeltaY,
      wheel: wheelDelta,
      padX: mode === "wheeled" && gp ? gp.rx : 0,
      padY: mode === "wheeled" && gp ? gp.ry : 0,
      dragging: pointerDragging,
    };

    // Snapshot current state for next frame's edge detection
    prevKeys.clear();
    for (const k of keys) prevKeys.add(k);
    prevPadButtons.clear();
    if (gp?.pad?.buttons) {
      for (let i = 0; i < gp.pad.buttons.length; i++) {
        const b = gp.pad.buttons[i];
        prevPadButtons.set(i, Boolean(b?.pressed || (b?.value ?? 0) > 0.5));
      }
    }
    lookDeltaX = 0;
    lookDeltaY = 0;
    wheelDelta = 0;

    return {
      drive,
      drone,
      look,
      lookBack,
      toggleCamera,
      toggleSiren,
      toggleDroneMode,
      toggleHeadlights,
      toggleHelp,
      toggleMute,
      toggleLabels,
      toggleMissions,
      horn,
      resetVehicle,
      cycleLight,
      spawnDelta,
      vehicleSwitchIndex,
      vehicleDelta,
      gamepadName: connectedPadName,
      anyUserGesture,
    };
  }

  function dispose() {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("gamepadconnected", onGamepadConnected);
    window.removeEventListener("gamepaddisconnected", onGamepadDisconnected);
    targetElement.removeEventListener?.("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    targetElement.removeEventListener?.("wheel", onWheel);
  }

  function triggerAction(name, value = true) {
    anyUserGesture = true;
    if (name in touchState.actions) {
      touchState.actions[name] = value;
    }
  }

  return { poll, dispose, touchState, triggerAction };
}
