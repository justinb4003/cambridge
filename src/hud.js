// Game HUD, Live Cambridge Minimap, FPV Drone OSD & UI Wiring.
import { VEHICLES } from "./vehicles/specs.js";
import { LIGHTING_MODES, SPAWN_SPOTS } from "./world.js";

const $ = (id) => document.getElementById(id);

function headingCardinal(yaw) {
  const deg = (((yaw * 180) / Math.PI) % 360 + 360) % 360;
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return { deg: Math.round(deg), label: dirs[Math.round(deg / 45) % 8] };
}

export function createHUD(callbacks) {
  const miniCanvas = $("minimap");
  const miniCtx = miniCanvas.getContext("2d");
  const osdEl = $("fpvOsd");
  const horizonEl = $("osdHorizon");
  const osdAltEl = $("osdAlt");
  const osdSpdEl = $("osdSpd");
  const osdModeEl = $("osdMode");
  const osdHdgEl = $("osdHdg");

  const speedVal = $("speedVal");
  const gearBadge = $("gearBadge");
  const rpmRow = $("rpmRow");
  const rpmFill = $("rpmFill");
  const slipBadge = $("slipBadge");
  const altWrap = $("altWrap");
  const altVal = $("altVal");
  const streetEl = $("streetName");
  const compassEl = $("compassVal");
  const vehicleTitle = $("vehicleTitle");
  const vehicleTag = $("vehicleTag");
  const camBtn = $("btnCamera");
  const modeBtn = $("btnMode");
  const lightBtn = $("btnLight");
  const fxBtn = $("btnPostFX");
  const muteBtn = $("btnMute");
  const trafficBtn = $("btnTraffic");
  const trafficPanel = $("trafficPanel");
  const trafficToggleBtn = $("btnTrafficToggle");
  const trafficDateInput = $("trafficDateTime");
  const trafficSummaryEl = $("trafficSummary");
  const tpStatsEl = $("tpStats");
  const chkSyncSky = $("chkSyncSky");
  const gamepadBadge = $("gamepadBadge");
  const toastEl = $("toast");
  const helpModal = $("helpModal");
  const dockEl = $("vehicleDock");
  const spawnSelect = $("spawnSelect");

  let toastTimer = null;
  let lastMapDraw = 0;

  // Build vehicle selector buttons
  const dockButtons = new Map();
  for (let i = 0; i < VEHICLES.length; i++) {
    const v = VEHICLES[i];
    const btn = document.createElement("button");
    btn.className = "dock-btn";
    btn.type = "button";
    btn.dataset.id = v.id;
    btn.innerHTML = `<span class="k">${v.hotkey}</span><span class="dot" style="background:${v.color}"></span><span class="lbl">${v.shortName}</span>`;
    btn.addEventListener("click", () => callbacks.onSelectVehicle(i));
    dockEl.appendChild(btn);
    dockButtons.set(v.id, btn);
  }

  // Populate Cambridge spawn dropdown
  for (const s of SPAWN_SPOTS) {
    const opt = document.createElement("option");
    opt.value = s.id;
    opt.textContent = s.label;
    spawnSelect.appendChild(opt);
  }
  spawnSelect.addEventListener("change", () => {
    callbacks.onSelectSpawn(spawnSelect.value);
    spawnSelect.blur();
  });

  // Top action buttons
  camBtn.addEventListener("click", () => callbacks.onToggleCamera());
  modeBtn.addEventListener("click", () => callbacks.onSpecialAction());
  lightBtn.addEventListener("click", () => callbacks.onCycleLight());
  fxBtn?.addEventListener("click", () => callbacks.onTogglePostFX?.());
  $("btnReset").addEventListener("click", () => callbacks.onReset());
  muteBtn.addEventListener("click", () => callbacks.onToggleMute());
  $("btnHelp").addEventListener("click", () => toggleHelp());
  $("btnCloseHelp").addEventListener("click", () => toggleHelp(false));

  // Traffic & Date/Time Panel wiring
  function toLocalInputValue(d) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  trafficBtn?.addEventListener("click", () => {
    trafficPanel.hidden = !trafficPanel.hidden;
  });

  trafficToggleBtn?.addEventListener("click", () => {
    callbacks.onToggleTraffic?.();
  });

  trafficDateInput?.addEventListener("change", () => {
    if (!trafficDateInput.value) return;
    const parsed = new Date(trafficDateInput.value);
    if (!Number.isNaN(parsed.getTime())) {
      callbacks.onChangeDateTime?.(parsed, Boolean(chkSyncSky?.checked));
    }
  });

  trafficPanel?.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.preset;
      const now = new Date();
      let target = new Date(now.getTime());
      if (preset === "now") {
        target = new Date();
      } else if (preset === "amRush") {
        // Next/recent non-holiday Wednesday in October (peak Cambridge semester morning rush!)
        target = new Date(now.getFullYear(), 9, 14, 8, 30, 0);
      } else if (preset === "pmRush") {
        target = new Date(now.getFullYear(), 9, 14, 17, 30, 0);
      } else if (preset === "satAfternoon") {
        target = new Date(now.getFullYear(), 4, 16, 14, 0, 0); // Sunny May Saturday
      } else if (preset === "friNight") {
        target = new Date(now.getFullYear(), 8, 18, 21, 30, 0); // September Friday night
      } else if (preset === "lateNight") {
        target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 3, 0, 0);
      }
      trafficDateInput.value = toLocalInputValue(target);
      callbacks.onChangeDateTime?.(target, Boolean(chkSyncSky?.checked));
    });
  });

  function toggleHelp(force) {
    const show = typeof force === "boolean" ? force : helpModal.hidden;
    helpModal.hidden = !show;
  }

  function showToast(msg, ms = 2400) {
    clearTimeout(toastTimer);
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, ms);
  }

  function syncVehicle(spec, cameraMode, state) {
    vehicleTitle.textContent = spec.name;
    vehicleTag.textContent = spec.tagline;
    altWrap.hidden = spec.category !== "drone";
    if (rpmRow) rpmRow.hidden = spec.category === "drone";
    if (gearBadge) gearBadge.hidden = spec.category === "drone";
    for (const [id, btn] of dockButtons) {
      btn.classList.toggle("active", id === spec.id);
    }
    syncCamera(cameraMode, spec);
    syncSpecialButton(spec, state);
  }

  function syncCamera(cameraMode, spec) {
    const isFp = cameraMode === "first";
    camBtn.textContent = isFp
      ? spec.category === "drone"
        ? "Cam: FPV"
        : "Cam: 1st Person"
      : "Cam: 3rd Person";
    camBtn.classList.toggle("on", isFp);
    osdEl.hidden = !(isFp && spec.category === "drone");
  }

  function syncSpecialButton(spec, state) {
    if (spec.category === "wheeled") {
      if (gearBadge) gearBadge.textContent = state.gearLabel || "1";
      if (rpmFill) {
        const pct = Math.max(4, Math.min(100, Math.round((state.rpmNorm || 0) * 100)));
        rpmFill.style.width = pct + "%";
        rpmFill.style.background =
          pct > 86 ? "#ef4444" : pct > 68 ? "#f59e0b" : "#38bdf8";
      }
      if (slipBadge) {
        const peeling = (state.peelOut || 0) > 0.22;
        const sliding = (state.lateralSlip || 0) > 0.25 || state.wheelLock;
        if (peeling) {
          slipBadge.hidden = false;
          slipBadge.textContent = "WHEELSPIN";
        } else if (sliding) {
          slipBadge.hidden = false;
          slipBadge.textContent = state.wheelLock ? "LOCKUP" : "SLIP";
        } else {
          slipBadge.hidden = true;
        }
      }
    } else if (spec.category === "drone") {
      if (slipBadge) slipBadge.hidden = true;
      const acro = state.flightMode === "acro";
      modeBtn.hidden = false;
      modeBtn.textContent = acro ? "Flight: ACRO" : "Flight: STAB";
      modeBtn.classList.toggle("on", acro);
    } else if (spec.hasSiren) {
      modeBtn.hidden = false;
      modeBtn.textContent = state.sirenOn ? "Siren: ON" : "Siren: OFF";
      modeBtn.classList.toggle("on", Boolean(state.sirenOn));
    } else {
      modeBtn.hidden = false;
      modeBtn.textContent = state.headlightsOn ? "Lights: ON" : "Lights: OFF";
      modeBtn.classList.toggle("on", Boolean(state.headlightsOn));
    }
  }

  function syncLighting(lightId) {
    const entry = LIGHTING_MODES.find((m) => m.id === lightId) || LIGHTING_MODES[0];
    lightBtn.textContent = entry.label;
  }

  function syncSpawn(spotId) {
    spawnSelect.value = spotId;
  }

  function syncMute(muted) {
    muteBtn.textContent = muted ? "Sound: OFF" : "Sound: ON";
    muteBtn.classList.toggle("on", !muted);
  }

  function syncPostFX(enabled) {
    if (!fxBtn) return;
    fxBtn.textContent = enabled ? "FX: High" : "FX: Fast";
    fxBtn.classList.toggle("on", Boolean(enabled));
  }

  function syncTraffic(enabled, dateObj, demand, counts) {
    if (trafficBtn) trafficBtn.classList.toggle("on", Boolean(enabled));
    if (trafficToggleBtn) {
      trafficToggleBtn.textContent = enabled ? "Enabled" : "Off";
      trafficToggleBtn.classList.toggle("on", Boolean(enabled));
    }
    if (trafficDateInput && dateObj && document.activeElement !== trafficDateInput) {
      trafficDateInput.value = toLocalInputValue(dateObj);
    }
    if (!enabled) {
      if (trafficSummaryEl) trafficSummaryEl.textContent = "Traffic: Off";
      if (tpStatsEl) tpStatsEl.textContent = "Traffic & pedestrians disabled.";
      return;
    }
    if (demand) {
      const timeStr = dateObj
        ? dateObj.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        : "";
      if (trafficSummaryEl) {
        trafficSummaryEl.textContent = `${demand.trafficLevel} · ${demand.periodLabel} (${timeStr})`;
      }
      if (tpStatsEl && counts) {
        tpStatsEl.textContent = `${demand.zone.label} · ${counts.vehicles} vehicles, ${counts.bikes} bikes, ${counts.peds} pedestrians nearby`;
      }
    }
  }

  function drawMinimap(state, mapData) {
    const size = miniCanvas.width;
    const half = size / 2;
    const scale = 0.24; // pixels per foot

    miniCtx.clearRect(0, 0, size, size);
    miniCtx.fillStyle = "#0b1320";
    miniCtx.fillRect(0, 0, size, size);

    miniCtx.save();
    miniCtx.translate(half, half);
    // Rotate map so vehicle heading always points UP on radar
    miniCtx.rotate(-state.yaw);
    miniCtx.translate(-state.x * scale, state.y * scale);
    miniCtx.scale(scale * 0.1, -scale * 0.1);

    // Buildings
    miniCtx.beginPath();
    for (const b of mapData.buildings) {
      for (const poly of b[3]) {
        for (const r of poly) {
          miniCtx.moveTo(r[0], r[1]);
          for (let i = 2; i < r.length; i += 2) miniCtx.lineTo(r[i], r[i + 1]);
          miniCtx.closePath();
        }
      }
    }
    miniCtx.fillStyle = "rgba(100, 140, 180, 0.35)";
    miniCtx.fill("evenodd");

    // Streets
    miniCtx.beginPath();
    for (const road of mapData.roads) {
      const r = road[1];
      miniCtx.moveTo(r[0], r[1]);
      for (let i = 2; i < r.length; i += 2) miniCtx.lineTo(r[i], r[i + 1]);
    }
    miniCtx.strokeStyle = "rgba(226, 238, 252, 0.72)";
    miniCtx.lineWidth = 140;
    miniCtx.lineCap = "round";
    miniCtx.lineJoin = "round";
    miniCtx.stroke();
    miniCtx.restore();

    // Landmark pins
    for (const site of mapData.places || []) {
      const dx = (site.origin[0] - state.x) * scale;
      const dy = -(site.origin[1] - state.y) * scale;
      const cos = Math.cos(-state.yaw);
      const sin = Math.sin(-state.yaw);
      const rx = half + dx * cos - dy * sin;
      const ry = half + dx * sin + dy * cos;
      if (Math.hypot(rx - half, ry - half) > half - 10) continue;
      miniCtx.fillStyle = "#38bdf8";
      miniCtx.beginPath();
      miniCtx.arc(rx, ry, 4, 0, Math.PI * 2);
      miniCtx.fill();
    }

    // Player chevron in center
    miniCtx.save();
    miniCtx.translate(half, half);
    miniCtx.fillStyle = state.category === "drone" ? "#22d3ee" : "#f97316";
    miniCtx.strokeStyle = "#ffffff";
    miniCtx.lineWidth = 2;
    miniCtx.beginPath();
    miniCtx.moveTo(0, -10);
    miniCtx.lineTo(7, 8);
    miniCtx.lineTo(0, 4);
    miniCtx.lineTo(-7, 8);
    miniCtx.closePath();
    miniCtx.fill();
    miniCtx.stroke();
    miniCtx.restore();

    // Rotating North indicator on rim
    const nx = half + Math.sin(-state.yaw) * (half - 13);
    const ny = half - Math.cos(-state.yaw) * (half - 13);
    miniCtx.fillStyle = "#f87171";
    miniCtx.font = "700 11px system-ui, sans-serif";
    miniCtx.textAlign = "center";
    miniCtx.textBaseline = "middle";
    miniCtx.fillText("N", nx, ny);
  }

  function updateFrame(nowMs, spec, state, cameraMode, streetName, gamepadName, mapData) {
    speedVal.textContent = String(Math.round(state.speedMph || 0));
    const hdg = headingCardinal(state.yaw);
    compassEl.textContent = `${hdg.label} ${String(hdg.deg).padStart(3, "0")}°`;
    streetEl.textContent = streetName;

    if (spec.category === "wheeled") {
      if (gearBadge) gearBadge.textContent = state.gearLabel || "1";
      if (rpmFill) {
        const pct = Math.max(4, Math.min(100, Math.round((state.rpmNorm || 0) * 100)));
        rpmFill.style.width = pct + "%";
        rpmFill.style.background =
          pct > 86 ? "#ef4444" : pct > 68 ? "#f59e0b" : "#38bdf8";
      }
      if (slipBadge) {
        const peeling = (state.peelOut || 0) > 0.22;
        const sliding = (state.lateralSlip || 0) > 0.25 || state.wheelLock;
        if (peeling) {
          slipBadge.hidden = false;
          slipBadge.textContent = "WHEELSPIN";
        } else if (sliding) {
          slipBadge.hidden = false;
          slipBadge.textContent = state.wheelLock ? "LOCKUP" : "SLIP";
        } else {
          slipBadge.hidden = true;
        }
      }
    } else if (spec.category === "drone") {
      if (slipBadge) slipBadge.hidden = true;
      altVal.textContent = `${Math.round(state.alt)} ft${state.onRoof ? " · ROOF" : ""}`;
      if (cameraMode === "first") {
        const rollDeg = ((state.roll || 0) * 180) / Math.PI;
        const pitchPx = Math.max(-75, Math.min(75, ((state.pitch || 0) * 180) / Math.PI * 2.2));
        horizonEl.style.transform = `translateY(${pitchPx.toFixed(1)}px) rotate(${(-rollDeg).toFixed(1)}deg)`;
        osdAltEl.textContent = `ALT ${Math.round(state.alt)} FT${state.onRoof ? " [ROOF]" : ""}`;
        osdSpdEl.textContent = `SPD ${Math.round(state.speedMph)} MPH`;
        osdModeEl.textContent = state.flightMode === "acro" ? "ACRO FPV" : "STAB HOVER";
        osdHdgEl.textContent = `${hdg.label} ${String(hdg.deg).padStart(3, "0")}°`;
      }
    }

    if (gamepadName) {
      gamepadBadge.hidden = false;
      gamepadBadge.textContent = "Gamepad Connected";
    } else {
      gamepadBadge.hidden = true;
    }

    if (nowMs - lastMapDraw > 65) {
      lastMapDraw = nowMs;
      drawMinimap(state, mapData);
    }
  }

  return {
    syncVehicle,
    syncCamera,
    syncSpecialButton,
    syncLighting,
    syncPostFX,
    syncTraffic,
    syncSpawn,
    syncMute,
    showToast,
    toggleHelp,
    updateFrame,
  };
}
