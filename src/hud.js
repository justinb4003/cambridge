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
  const speedLimitSign = $("speedLimitSign");
  const speedLimitVal = $("speedLimitVal");
  const gearBadge = $("gearBadge");
  const rpmRow = $("rpmRow");
  const rpmFill = $("rpmFill");
  const slipBadge = $("slipBadge");
  const altWrap = $("altWrap");
  const altVal = $("altVal");
  const streetEl = $("streetName");
  const compassEl = $("compassVal");
  const coordsBtn = $("coordsBtn");
  const coordJumpBox = $("coordJumpBox");
  const inputJumpX = $("inputJumpX");
  const inputJumpY = $("inputJumpY");
  let lastCoordText = "";
  let lastX = 0;
  let lastY = 0;

  function parseCoordsInputs() {
    const rawX = (inputJumpX?.value || "").trim();
    const rawY = (inputJumpY?.value || "").trim();
    // Support pasting "X=-777, Y=-1800" or "-777, -1800" straight into the X box!
    const nums = rawX.match(/-?\d+(?:\.\d+)?/g);
    if (nums && nums.length >= 2 && !rawY) {
      inputJumpX.value = nums[0];
      inputJumpY.value = nums[1];
      return { x: Number(nums[0]), y: Number(nums[1]) };
    }
    const x = Number(nums?.[0] ?? rawX);
    const yMatch = rawY.match(/-?\d+(?:\.\d+)?/);
    const y = Number(yMatch?.[0] ?? rawY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  }

  function submitCoordJump(snapRoad = false) {
    const parsed = parseCoordsInputs();
    if (!parsed) {
      showToast("Enter valid X and Y numbers (e.g. -777, -1800)", 2200);
      return;
    }
    callbacks.onTeleportCoords?.(parsed.x, parsed.y, snapRoad);
    if (coordJumpBox) coordJumpBox.hidden = true;
    inputJumpX?.blur();
    inputJumpY?.blur();
  }

  coordsBtn?.addEventListener("click", () => {
    if (!coordJumpBox) return;
    const opening = coordJumpBox.hidden;
    coordJumpBox.hidden = !opening;
    if (opening) {
      if (inputJumpX) inputJumpX.value = String(lastX);
      if (inputJumpY) inputJumpY.value = String(lastY);
      inputJumpX?.focus();
      inputJumpX?.select();
    }
  });
  $("btnJumpExact")?.addEventListener("click", () => submitCoordJump(false));
  $("btnJumpRoad")?.addEventListener("click", () => submitCoordJump(true));
  $("btnCopyCoords")?.addEventListener("click", () => {
    if (!lastCoordText) return;
    navigator.clipboard?.writeText(lastCoordText).catch(() => {});
    showToast(`Copied: ${lastCoordText}`, 2200);
  });
  for (const inp of [inputJumpX, inputJumpY]) {
    inp?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submitCoordJump(false);
      } else if (e.key === "Escape") {
        if (coordJumpBox) coordJumpBox.hidden = true;
        inp.blur();
      }
    });
  }
  const vehicleTitle = $("vehicleTitle");
  const vehicleTag = $("vehicleTag");
  const camBtn = $("btnCamera");
  const modeBtn = $("btnMode");
  const lightBtn = $("btnLight");
  const fxBtn = $("btnPostFX");
  const muteBtn = $("btnMute");
  const missionsBtn = $("btnMissions");
  const missionPanel = $("missionPanel");
  const missionListEl = $("missionList");
  const missionBanner = $("missionBanner");
  const mbTitle = $("mbTitle");
  const mbObjective = $("mbObjective");
  const mbMeta = $("mbMeta");
  const labelsBtn = $("btnLabels");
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

  // Collapsible Top Controls Bar (hide/show #topActions with 1 click!)
  const topActionsEl = $("topActions");
  const menuCollapseBtn = $("btnMenuCollapse");
  let topMenuCollapsed = false;
  function setTopMenuCollapsed(collapsed) {
    topMenuCollapsed = Boolean(collapsed);
    if (topActionsEl) topActionsEl.hidden = topMenuCollapsed;
    if (menuCollapseBtn) {
      menuCollapseBtn.textContent = topMenuCollapsed ? "☰ Menu" : "Hide ▴";
      menuCollapseBtn.classList.toggle("on", !topMenuCollapsed);
    }
    try {
      localStorage.setItem("cds_top_collapsed", topMenuCollapsed ? "1" : "0");
    } catch {}
  }
  menuCollapseBtn?.addEventListener("click", () => setTopMenuCollapsed(!topMenuCollapsed));
  try {
    const savedCol = localStorage.getItem("cds_top_collapsed");
    if (savedCol === "1" || (savedCol === null && (window.innerWidth <= 900 || navigator.maxTouchPoints > 0))) {
      setTopMenuCollapsed(true);
    } else {
      setTopMenuCollapsed(false);
    }
  } catch {
    setTopMenuCollapsed(false);
  }

  // Draggable HUD Info Windows (Mouse + Touch, persisted cleanly in localStorage!)
  const HUD_LAYOUT_KEY = "cds_hud_layout_v1";
  let savedLayout = {};
  try {
    savedLayout = JSON.parse(localStorage.getItem(HUD_LAYOUT_KEY) || "{}") || {};
  } catch {
    savedLayout = {};
  }

  function applySavedPos(el, pos) {
    if (!pos || !Number.isFinite(pos.left) || !Number.isFinite(pos.top)) return;
    const rect = el.getBoundingClientRect();
    const w = rect.width || 160;
    const h = rect.height || 64;
    const left = Math.max(6, Math.min(window.innerWidth - w - 6, pos.left));
    const top = Math.max(6, Math.min(window.innerHeight - h - 6, pos.top));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.right = "auto";
    el.style.bottom = "auto";
    el.style.transform = "none";
    el.classList.add("hud-moved");
  }

  const draggableEls = Array.from(document.querySelectorAll("[data-drag-id]"));
  for (const el of draggableEls) {
    const id = el.dataset.dragId;
    if (savedLayout[id]) applySavedPos(el, savedLayout[id]);

    let dragPtr = null;
    let offsetX = 0;
    let offsetY = 0;

    el.addEventListener("pointerdown", (e) => {
      // Allow clicking interactive controls inside the card (e.g. Copy Coords or Cancel Mission)
      if (e.target.closest("button, select, input, a")) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
      e.preventDefault();
      e.stopPropagation();
      dragPtr = e.pointerId;
      el.setPointerCapture?.(dragPtr);
      const rect = el.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      el.style.left = `${Math.round(rect.left)}px`;
      el.style.top = `${Math.round(rect.top)}px`;
      el.style.right = "auto";
      el.style.bottom = "auto";
      el.style.transform = "none";
      el.classList.add("dragging", "hud-moved");
    });

    el.addEventListener("pointermove", (e) => {
      if (e.pointerId !== dragPtr) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const left = Math.max(6, Math.min(window.innerWidth - rect.width - 6, e.clientX - offsetX));
      const top = Math.max(6, Math.min(window.innerHeight - rect.height - 6, e.clientY - offsetY));
      el.style.left = `${Math.round(left)}px`;
      el.style.top = `${Math.round(top)}px`;
    });

    const endDrag = (e) => {
      if (e.pointerId !== dragPtr) return;
      dragPtr = null;
      el.classList.remove("dragging");
      const rect = el.getBoundingClientRect();
      savedLayout[id] = { left: Math.round(rect.left), top: Math.round(rect.top) };
      try {
        localStorage.setItem(HUD_LAYOUT_KEY, JSON.stringify(savedLayout));
      } catch {}
    };
    el.addEventListener("pointerup", endDrag);
    el.addEventListener("pointercancel", endDrag);
    el.addEventListener("lostpointercapture", endDrag);
  }

  window.addEventListener("resize", () => {
    for (const el of draggableEls) {
      const id = el.dataset.dragId;
      if (el.classList.contains("hud-moved") && savedLayout[id]) {
        applySavedPos(el, savedLayout[id]);
      }
    }
  });

  $("btnResetHud")?.addEventListener("click", () => {
    savedLayout = {};
    try {
      localStorage.removeItem(HUD_LAYOUT_KEY);
    } catch {}
    for (const el of draggableEls) {
      el.classList.remove("hud-moved");
      el.style.left = "";
      el.style.top = "";
      el.style.right = "";
      el.style.bottom = "";
      el.style.transform = "";
    }
    showToast("HUD windows reset to default positions", 1800);
  });

  // Campus Missions & 3D Floating Labels UI wiring
  function toggleMissionsPanel(force) {
    if (!missionPanel) return;
    const show = typeof force === "boolean" ? force : missionPanel.hidden;
    missionPanel.hidden = !show;
    missionsBtn?.classList.toggle("on", show);
  }
  missionsBtn?.addEventListener("click", () => toggleMissionsPanel());
  $("btnCloseMissions")?.addEventListener("click", () => toggleMissionsPanel(false));
  $("btnCancelMission")?.addEventListener("click", () => callbacks.onCancelMission?.());
  labelsBtn?.addEventListener("click", () => callbacks.onToggleLabels?.());

  let currentRoleFilter = "all";
  let lastMissionsArgs = null;

  $("missionFilters")?.querySelectorAll("[data-role]").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentRoleFilter = btn.dataset.role || "all";
      $("missionFilters")?.querySelectorAll("[data-role]").forEach((b) => {
        b.classList.toggle("on", b.dataset.role === currentRoleFilter);
      });
      if (lastMissionsArgs) {
        renderMissionList(lastMissionsArgs.missions, lastMissionsArgs.activeId, lastMissionsArgs.completedMap);
      }
    });
  });

  function renderMissionList(missions, activeId, completedMap) {
    lastMissionsArgs = { missions, activeId, completedMap };
    if (!missionListEl) return;
    missionListEl.innerHTML = "";
    const filtered =
      currentRoleFilter === "all" ? missions : missions.filter((m) => m.role === currentRoleFilter);
    for (const m of filtered) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "mission-card" + (m.id === activeId ? " active" : "");
      const done = completedMap?.get(m.id);
      const veh = VEHICLES.find((v) => v.id === m.vehicleId)?.shortName || m.vehicleId;
      const roleClass = m.role === "parent" ? "parent" : "undergrad";
      const roleBadge = `<span class="mc-role ${roleClass}">${m.roleLabel || "Campus"}</span>`;
      const gradeHtml = done
        ? `<span class="mc-grade">Dean's List ${done.grade} · ${done.timeSec}s</span>`
        : `<span style="font-size:10px;color:#94a3b8">${veh}</span>`;
      card.innerHTML = `<div class="mc-top"><span>${roleBadge}${m.title}</span>${gradeHtml}</div><div class="mc-school">${m.school} · ${m.stops.length} stops · Par ${m.parSec}s</div><div class="mc-desc">${m.summary}</div>`;
      card.addEventListener("click", () => {
        toggleMissionsPanel(false);
        callbacks.onStartMission?.(m.id);
      });
      missionListEl.appendChild(card);
    }
  }

  function syncLabels(on) {
    if (!labelsBtn) return;
    labelsBtn.textContent = on ? "Labels: ON" : "Labels: OFF";
    labelsBtn.classList.toggle("on", Boolean(on));
  }

  function syncMissionBanner(status) {
    if (!missionBanner) return;
    if (!status) {
      missionBanner.hidden = true;
      return;
    }
    missionBanner.hidden = false;
    const distStr = status.distFt < 1000 ? `${Math.round(status.distFt)} ft` : `${(status.distFt / 5280).toFixed(2)} mi`;
    const mins = Math.floor(status.elapsed / 60);
    const secs = String(Math.floor(status.elapsed % 60)).padStart(2, "0");
    if (status.isWaypoint) {
      mbTitle.textContent = `GPS WAYPOINT · ${status.school}`;
      mbObjective.textContent = status.objective;
      mbMeta.textContent = `${distStr} remaining${status.route?.nextStreet ? ` · via ${status.route.nextStreet}` : ""}`;
    } else {
      const roleTag = status.roleLabel ? `[${status.roleLabel}] ` : "";
      mbTitle.textContent = `${roleTag}${status.title} (${status.stopIndex + 1}/${status.stopTotal})`;
      mbObjective.textContent = status.objective;
      mbMeta.textContent = `${distStr} · ${mins}:${secs} / Par ${status.parSec}s${status.impacts ? ` · ${status.impacts} bumps` : " · Clean driving"}`;
    }
  }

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
    if (speedLimitSign) speedLimitSign.hidden = spec.category === "drone";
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

  function drawMinimap(state, mapData, missionStatus = null) {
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

    // Glowing GTA-style Right-Lane GPS Route Line (strictly forward ahead of car — zero tail behind!)
    const routePts = missionStatus?.remainingPoints?.length >= 2
      ? missionStatus.remainingPoints
      : missionStatus?.route?.points;
    if (routePts && routePts.length >= 2) {
      miniCtx.beginPath();
      miniCtx.moveTo(routePts[0][0] * 10, routePts[0][1] * 10);
      for (let i = 1; i < routePts.length; i++) {
        miniCtx.lineTo(routePts[i][0] * 10, routePts[i][1] * 10);
      }
      miniCtx.strokeStyle = missionStatus.isWaypoint ? "#38bdf8" : "#fbbf24";
      miniCtx.lineWidth = 175;
      miniCtx.lineCap = "round";
      miniCtx.lineJoin = "round";
      miniCtx.stroke();
    }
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
      miniCtx.arc(rx, ry, 3.5, 0, Math.PI * 2);
      miniCtx.fill();
    }

    // Active mission / GPS destination marker (clamped to radar rim if off-map so you always see direction!)
    if (missionStatus?.target) {
      const dx = (missionStatus.target.x - state.x) * scale;
      const dy = -(missionStatus.target.y - state.y) * scale;
      const cos = Math.cos(-state.yaw);
      const sin = Math.sin(-state.yaw);
      let rx = dx * cos - dy * sin;
      let ry = dx * sin + dy * cos;
      const rad = Math.hypot(rx, ry);
      const maxR = half - 11;
      if (rad > maxR && rad > 0.001) {
        rx = (rx / rad) * maxR;
        ry = (ry / rad) * maxR;
      }
      miniCtx.fillStyle = missionStatus.isWaypoint ? "#38bdf8" : "#fbbf24";
      miniCtx.strokeStyle = "#0b1320";
      miniCtx.lineWidth = 2.5;
      miniCtx.beginPath();
      miniCtx.arc(half + rx, half + ry, 6.2, 0, Math.PI * 2);
      miniCtx.fill();
      miniCtx.stroke();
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

  function updateFrame(nowMs, spec, state, cameraMode, streetName, gamepadName, mapData, missionStatus = null) {
    const mph = Math.round(state.speedMph || 0);
    speedVal.textContent = String(mph);
    const limit = state.speedLimitMph || 25;
    if (spec.category === "wheeled") {
      if (speedLimitVal) speedLimitVal.textContent = String(limit);
      speedVal.classList.toggle("over", mph > limit + 10);
      speedVal.classList.toggle("warn", mph > limit + 4 && mph <= limit + 10);
    } else {
      speedVal.classList.remove("over", "warn");
    }
    const hdg = headingCardinal(state.yaw);
    compassEl.textContent = `${hdg.label} ${String(hdg.deg).padStart(3, "0")}°`;
    streetEl.textContent = streetName;
    if (coordsBtn) {
      const rx = Math.round(state.x || 0);
      const ry = Math.round(state.y || 0);
      const ra = Math.round(state.alt || 0);
      lastX = rx;
      lastY = ry;
      coordsBtn.textContent = `X ${rx} · Y ${ry}`;
      lastCoordText = `X=${rx}, Y=${ry}, Alt=${ra}ft (${streetName}, ${spec.id})`;
    }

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
      drawMinimap(state, mapData, missionStatus);
    }
    syncMissionBanner(missionStatus);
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
    syncLabels,
    renderMissionList,
    toggleMissionsPanel,
    showToast,
    toggleHelp,
    updateFrame,
  };
}
