// Multi-touch Mobile Controls:
// - Wheeled mode: Left steering virtual stick + Right Gas / Brake / Drift / Boost pedals
// - Drone mode: Mode-2 dual virtual joysticks (Left: Throttle + Yaw, Right: Pitch + Roll)

function bindJoystick(padEl, knobEl, onChange) {
  let activeId = null;
  let centerX = 0;
  let centerY = 0;
  let maxR = 44;

  function updateFromPoint(clientX, clientY) {
    let dx = clientX - centerX;
    let dy = clientY - centerY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
    onChange(dx / maxR, -dy / maxR); // x: -1..+1 right, y: -1..+1 up
  }

  function reset() {
    activeId = null;
    knobEl.style.transform = "translate(0px, 0px)";
    padEl.classList.remove("active");
    onChange(0, 0);
  }

  padEl.addEventListener("pointerdown", (e) => {
    if (activeId !== null) return;
    e.preventDefault();
    e.stopPropagation();
    activeId = e.pointerId;
    padEl.setPointerCapture?.(activeId);
    const rect = padEl.getBoundingClientRect();
    centerX = rect.left + rect.width / 2;
    centerY = rect.top + rect.height / 2;
    maxR = Math.max(32, rect.width * 0.36);
    padEl.classList.add("active");
    updateFromPoint(e.clientX, e.clientY);
  });

  padEl.addEventListener("pointermove", (e) => {
    if (e.pointerId !== activeId) return;
    e.preventDefault();
    updateFromPoint(e.clientX, e.clientY);
  });

  const end = (e) => {
    if (e.pointerId !== activeId) return;
    reset();
  };
  padEl.addEventListener("pointerup", end);
  padEl.addEventListener("pointercancel", end);
  padEl.addEventListener("lostpointercapture", end);

  return { reset };
}

function bindHoldButton(el, onHold) {
  let activeId = null;
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    activeId = e.pointerId;
    el.setPointerCapture?.(activeId);
    el.classList.add("active");
    onHold(true);
  });
  const end = (e) => {
    if (e.pointerId !== activeId) return;
    activeId = null;
    el.classList.remove("active");
    onHold(false);
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("lostpointercapture", end);
}

export function createTouchControls(inputManager, onAnyGesture) {
  const root = document.getElementById("touchControls");
  const wheeledLayer = document.getElementById("touchWheeled");
  const droneLayer = document.getElementById("touchDrone");
  const toggleBtn = document.getElementById("btnTouchToggle");

  const isTouchDevice =
    typeof window !== "undefined" &&
    ("ontouchstart" in window || navigator.maxTouchPoints > 0 || window.matchMedia?.("(pointer: coarse)").matches);

  let enabled = Boolean(isTouchDevice);

  function syncVisibility(category) {
    root.hidden = !enabled;
    document.body.classList.toggle("touch-on", enabled);
    wheeledLayer.hidden = category === "drone";
    droneLayer.hidden = category !== "drone";
    if (toggleBtn) toggleBtn.classList.toggle("on", enabled);
  }

  // Wheeled touch bindings
  const steerStick = bindJoystick(
    document.getElementById("stickSteer"),
    document.getElementById("knobSteer"),
    (x) => {
      onAnyGesture?.();
      inputManager.touchState.steer = x;
    },
  );
  bindHoldButton(document.getElementById("pedalGas"), (on) => {
    onAnyGesture?.();
    inputManager.touchState.throttle = on ? 1 : 0;
  });
  bindHoldButton(document.getElementById("pedalBrake"), (on) => {
    onAnyGesture?.();
    inputManager.touchState.brake = on ? 1 : 0;
  });
  bindHoldButton(document.getElementById("btnTouchDrift"), (on) => {
    onAnyGesture?.();
    inputManager.touchState.handbrake = on;
  });

  // Drone Mode-2 dual joystick bindings
  const droneLeftStick = bindJoystick(
    document.getElementById("stickDroneLeft"),
    document.getElementById("knobDroneLeft"),
    (x, y) => {
      onAnyGesture?.();
      inputManager.touchState.droneYaw = x;
      inputManager.touchState.droneThrottle = y;
    },
  );
  const droneRightStick = bindJoystick(
    document.getElementById("stickDroneRight"),
    document.getElementById("knobDroneRight"),
    (x, y) => {
      onAnyGesture?.();
      inputManager.touchState.droneRoll = x;
      inputManager.touchState.dronePitch = y;
    },
  );

  // Toggle touch controls manually (handy for tablets or testing on desktop)
  toggleBtn?.addEventListener("click", () => {
    enabled = !enabled;
    if (!enabled) {
      steerStick.reset();
      droneLeftStick.reset();
      droneRightStick.reset();
      inputManager.touchState.throttle = 0;
      inputManager.touchState.brake = 0;
      inputManager.touchState.handbrake = false;
    }
    root.hidden = !enabled;
    document.body.classList.toggle("touch-on", enabled);
    toggleBtn.classList.toggle("on", enabled);
  });

  return {
    syncMode: syncVisibility,
    isEnabled: () => enabled,
    setEnabled(val, category) {
      enabled = Boolean(val);
      syncVisibility(category);
    },
  };
}
