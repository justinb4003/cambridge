// Bespoke 3D First-Person Vehicle Cockpits & Live Interactive Dashboards (MIT License).
// Builds vehicle-specific interiors for all 6 wheeled vehicles:
//  - Sculpted stitched-leather / carbon-fiber / brushed-steel dashboards & glare binnacles
//  - Live 30 Hz CanvasTexture instrument clusters (analog needles, shift LEDs, G-meter, AWD, air PSI, CODE 3)
//  - Live Center Infotainment / GPS / Fleet ELD / Cambridge CAD Dispatch MDT screens
//  - Vehicle-specific 3D steering wheels (flat-bottom sport w/ paddles, luxury SUV, commercial, fire apparatus)
//  - Painted exterior hood visible out the windshield + animated rain wipers, A-pillars, rearview & side mirror
import * as T from "three";

const hasDOM = typeof document !== "undefined";
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const THEMES = {
  sedan: {
    style: "sport",
    accent: "#38bdf8",
    accent2: "#f43f5e",
    ambientHex: 0x1d8cf8,
    trimKind: "carbon",
    dashHex: 0x11151d,
    pillarHex: 0x151a24,
    hoodHex: 0x2563eb,
    hoodStyle: "sport",
    wheelStyle: "sport",
    wheelRadius: 0.5,
    wheelTilt: -0.25,
    maxSpeedDial: 160,
    maxRpmK: 8,
    redlineK: 7.2,
    centerKind: "carplay",
    badge: "FASTBACK GT",
    driveTag: "SPORT · RWD",
  },
  suv: {
    style: "luxury",
    accent: "#34d399",
    accent2: "#38bdf8",
    ambientHex: 0x10b981,
    trimKind: "aluminum",
    dashHex: 0x181e27,
    pillarHex: 0x242c38,
    hoodHex: 0x059669,
    hoodStyle: "suv",
    wheelStyle: "luxury",
    wheelRadius: 0.51,
    wheelTilt: -0.26,
    maxSpeedDial: 140,
    maxRpmK: 7,
    redlineK: 6.2,
    centerKind: "carplay",
    badge: "CITY AWD",
    driveTag: "ALL-WHEEL DRIVE",
  },
  van: {
    style: "commercial",
    accent: "#f59e0b",
    accent2: "#fb923c",
    ambientHex: 0xd97706,
    trimKind: "matte",
    dashHex: 0x1e2229,
    pillarHex: 0x2b313b,
    hoodHex: 0xe2e8f0,
    hoodStyle: "short",
    wheelStyle: "utility",
    wheelRadius: 0.53,
    wheelTilt: -0.32,
    maxSpeedDial: 120,
    maxRpmK: 6,
    redlineK: 5.0,
    centerKind: "van",
    badge: "CAMBRIDGE CARGO",
    driveTag: "DELIVERY · RWD",
  },
  truck: {
    style: "diesel",
    accent: "#fbbf24",
    accent2: "#38bdf8",
    ambientHex: 0xb45309,
    trimKind: "steel",
    dashHex: 0x1b1e24,
    pillarHex: 0x272c34,
    hoodHex: 0xf1f5f9,
    hoodStyle: "cabover",
    wheelStyle: "heavy",
    wheelRadius: 0.56,
    wheelTilt: -0.4,
    maxSpeedDial: 100,
    maxRpmK: 4,
    redlineK: 3.2,
    centerKind: "eld",
    badge: "CUMMINS DIESEL",
    driveTag: "16,500 LB · AIR BRK",
  },
  ambulance: {
    style: "ems",
    accent: "#38bdf8",
    accent2: "#ef4444",
    ambientHex: 0xef4444,
    trimKind: "steel",
    dashHex: 0x171c24,
    pillarHex: 0x252c36,
    hoodHex: 0xf8fafc,
    hoodStyle: "short",
    wheelStyle: "utility",
    wheelRadius: 0.53,
    wheelTilt: -0.32,
    maxSpeedDial: 120,
    maxRpmK: 5,
    redlineK: 3.8,
    centerKind: "mdt",
    badge: "CAMBRIDGE EMS · MEDIC 2",
    driveTag: "TYPE III · EMS",
  },
  firetruck: {
    style: "fire",
    accent: "#f87171",
    accent2: "#fbbf24",
    ambientHex: 0xdc2626,
    trimKind: "stainless",
    dashHex: 0x1c1d22,
    pillarHex: 0x7f1d1d,
    hoodHex: 0xb91c1c,
    hoodStyle: "fire",
    wheelStyle: "heavy",
    wheelRadius: 0.57,
    wheelTilt: -0.42,
    maxSpeedDial: 100,
    maxRpmK: 3,
    redlineK: 2.6,
    centerKind: "mdt",
    badge: "CAMBRIDGE FIRE · ENGINE 1",
    driveTag: "38,000 LB · PUMP READY",
  },
};

// Shared procedural PBR textures (leather grain, carbon weave, brushed steel)
const sharedTex = new Map();

function getProceduralTex(key, size, draw) {
  if (!hasDOM) return null;
  if (sharedTex.has(key)) return sharedTex.get(key);
  const cv = document.createElement("canvas");
  cv.width = size;
  cv.height = size;
  draw(cv.getContext("2d"), size);
  const tex = new T.CanvasTexture(cv);
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  sharedTex.set(key, tex);
  return tex;
}

function getLeatherBump() {
  return getProceduralTex("leatherBump", 128, (c, s) => {
    c.fillStyle = "#808080";
    c.fillRect(0, 0, s, s);
    let seed = 1337;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 1600; i++) {
      const v = Math.floor(105 + rnd() * 52);
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.fillRect(rnd() * s, rnd() * s, 2 + rnd() * 2, 2 + rnd() * 2);
    }
  });
}

function getTrimMaterial(kind) {
  if (kind === "carbon") {
    const map = getProceduralTex("carbon", 64, (c, s) => {
      c.fillStyle = "#141820";
      c.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 8) {
        for (let x = 0; x < s; x += 8) {
          const alt = ((x + y) / 8) % 2 === 0;
          c.fillStyle = alt ? "#262d3a" : "#11151d";
          c.fillRect(x, y, 7, 3);
          c.fillStyle = alt ? "#181d26" : "#222936";
          c.fillRect(x, y + 4, 7, 3);
        }
      }
    });
    if (map) map.repeat.set(8, 2);
    return new T.MeshStandardMaterial({
      color: 0xffffff,
      map: map || null,
      roughness: 0.34,
      metalness: 0.42,
    });
  }
  if (kind === "stainless" || kind === "steel") {
    const map = getProceduralTex("steel", 128, (c, s) => {
      c.fillStyle = kind === "stainless" ? "#7b8494" : "#4b5563";
      c.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 2) {
        const alpha = (y % 6 === 0 ? 0.14 : 0.06);
        c.fillStyle = `rgba(255,255,255,${alpha})`;
        c.fillRect(0, y, s, 1);
      }
    });
    if (map) map.repeat.set(4, 2);
    return new T.MeshStandardMaterial({
      color: kind === "stainless" ? 0xdbe3ee : 0x94a3b8,
      map: map || null,
      roughness: kind === "stainless" ? 0.28 : 0.42,
      metalness: kind === "stainless" ? 0.85 : 0.65,
    });
  }
  if (kind === "aluminum") {
    return new T.MeshStandardMaterial({ color: 0x9aa6b8, roughness: 0.32, metalness: 0.72 });
  }
  return new T.MeshStandardMaterial({ color: 0x2b3340, roughness: 0.68, metalness: 0.22 });
}

function compassCardinal(yawRad) {
  const deg = (((yawRad * 180) / Math.PI) % 360 + 360) % 360;
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return { deg: Math.round(deg), label: dirs[Math.round(deg / 45) % 8] };
}

function formatClock(simDate) {
  const d = simDate instanceof Date ? simDate : new Date();
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

// Draws a crisp analog dial with tick marks, numbers, redline zone, and glowing needle
function drawDial(c, cx, cy, r, val, maxVal, opts) {
  const startA = Math.PI * 0.76;
  const endA = Math.PI * 2.24;
  const span = endA - startA;
  const frac = clamp(val / Math.max(0.001, maxVal), 0, 1.04);

  // Outer bezel ring
  c.save();
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fillStyle = opts.bg || "#070b14";
  c.fill();
  c.lineWidth = opts.chrome ? 6 : 3;
  c.strokeStyle = opts.chrome ? "#cbd5e1" : "rgba(148,163,184,0.38)";
  c.stroke();

  // Inner dark ring
  c.beginPath();
  c.arc(cx, cy, r - 6, 0, Math.PI * 2);
  c.strokeStyle = "rgba(255,255,255,0.08)";
  c.lineWidth = 1.5;
  c.stroke();

  // Optional green torque band (diesel trucks)
  if (opts.greenFrom != null && opts.greenTo != null) {
    const a0 = startA + (opts.greenFrom / maxVal) * span;
    const a1 = startA + (opts.greenTo / maxVal) * span;
    c.beginPath();
    c.arc(cx, cy, r - 14, a0, a1);
    c.strokeStyle = "rgba(34,197,94,0.55)";
    c.lineWidth = 8;
    c.stroke();
  }

  // Optional redline arc
  if (opts.redFrom != null) {
    const a0 = startA + (opts.redFrom / maxVal) * span;
    c.beginPath();
    c.arc(cx, cy, r - 14, a0, endA);
    c.strokeStyle = "#ef4444";
    c.lineWidth = 8;
    c.stroke();
  }

  // Sweeping luminous progress arc
  if (opts.glowArc) {
    const aVal = startA + Math.min(1, frac) * span;
    c.beginPath();
    c.arc(cx, cy, r - 10, startA, aVal);
    c.strokeStyle = opts.redFrom && val >= opts.redFrom ? "#ef4444" : opts.accent || "#38bdf8";
    c.lineWidth = 5;
    c.stroke();
  }

  // Ticks & numerals
  const majorStep = opts.majorStep || 20;
  const minorCount = opts.minorDiv || 4;
  const steps = Math.round(maxVal / majorStep);
  c.font = `700 ${Math.round(r * 0.165)}px system-ui, -apple-system, sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "middle";

  for (let i = 0; i <= steps * minorCount; i++) {
    const v = (i / minorCount) * majorStep;
    if (v > maxVal + 0.001) break;
    const a = startA + (v / maxVal) * span;
    const isMajor = i % minorCount === 0;
    const rOuter = r - 10;
    const rInner = r - (isMajor ? 24 : 16);
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * rInner, cy + Math.sin(a) * rInner);
    c.lineTo(cx + Math.cos(a) * rOuter, cy + Math.sin(a) * rOuter);
    c.strokeStyle =
      opts.redFrom && v >= opts.redFrom
        ? "#f87171"
        : isMajor
          ? "#e2e8f0"
          : "rgba(148,163,184,0.45)";
    c.lineWidth = isMajor ? 2.6 : 1.4;
    c.stroke();

    if (isMajor) {
      const rTxt = r - 39;
      c.fillStyle = opts.redFrom && v >= opts.redFrom ? "#fca5a5" : "#cbd5e1";
      c.fillText(String(opts.labelFn ? opts.labelFn(v) : Math.round(v)), cx + Math.cos(a) * rTxt, cy + Math.sin(a) * rTxt);
    }
  }

  // Unit & caption
  c.fillStyle = "#94a3b8";
  c.font = `700 ${Math.round(r * 0.135)}px system-ui, sans-serif`;
  c.fillText(opts.unit || "", cx, cy + r * 0.42);

  // Digital inset readout if requested
  if (opts.digital != null) {
    c.fillStyle = "#f8fafc";
    c.font = `800 ${Math.round(r * 0.34)}px ui-monospace, SFMono-Regular, monospace`;
    c.fillText(String(opts.digital), cx, cy + r * 0.12);
  }

  // Needle
  const needleA = startA + frac * span;
  c.save();
  c.translate(cx, cy);
  c.rotate(needleA);
  c.shadowColor = opts.needleColor || "#f43f5e";
  c.shadowBlur = 10;
  c.beginPath();
  c.moveTo(-r * 0.18, -3.5);
  c.lineTo(r - 16, 0);
  c.lineTo(-r * 0.18, 3.5);
  c.closePath();
  c.fillStyle = opts.needleColor || "#f43f5e";
  c.fill();
  c.restore();

  // Center cap
  c.beginPath();
  c.arc(cx, cy, r * 0.12, 0, Math.PI * 2);
  c.fillStyle = "#1e293b";
  c.fill();
  c.lineWidth = 2.5;
  c.strokeStyle = opts.chrome ? "#e2e8f0" : opts.accent || "#38bdf8";
  c.stroke();
  c.restore();
}

function drawTelltales(c, w, y, state, theme, flashPhase) {
  const badges = [
    { label: "LIGHTS", on: Boolean(state.headlightsOn), color: "#34d399" },
    { label: "BRK", on: Boolean(state.braking), color: "#ef4444" },
    { label: "TCS", on: Boolean((state.peelOut || 0) > 0.16 || (state.lateralSlip || 0) > 0.16), color: "#fbbf24" },
    { label: "WET", on: Boolean((state.roadMu ?? 1) < 0.85), color: "#38bdf8" },
  ];
  if (theme.style === "ems" || theme.style === "fire") {
    badges.push({
      label: "CODE 3",
      on: Boolean(state.sirenOn),
      color: flashPhase ? "#ef4444" : "#3b82f6",
    });
  }

  const gap = 12;
  const bw = 76;
  const totalW = badges.length * bw + (badges.length - 1) * gap;
  let x = (w - totalW) * 0.5;
  c.font = "800 14px ui-monospace, SFMono-Regular, monospace";
  c.textAlign = "center";
  c.textBaseline = "middle";

  for (const b of badges) {
    c.fillStyle = b.on ? b.color : "rgba(30,41,59,0.55)";
    c.beginPath();
    c.roundRect(x, y, bw, 24, 6);
    c.fill();
    c.fillStyle = b.on ? "#04070d" : "rgba(148,163,184,0.3)";
    c.fillText(b.label, x + bw * 0.5, y + 12.5);
    x += bw + gap;
  }
}

// Draws the live 1024x348 instrument cluster canvas for the specific vehicle theme
function renderCluster(ctx, w, h, spec, theme, state, t) {
  const mph = Math.round(state.speedMph || 0);
  const rpmK = (state.rpm || spec.idleRpm) / 1000;
  const rpmNorm = clamp(state.rpmNorm || 0, 0, 1);
  const gear = state.gearLabel || "1";
  const flashPhase = Math.floor(t * 7) % 2 === 0;

  // Deep matte glass background
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "#050912");
  grad.addColorStop(1, "#0b1220");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle top accent hairline
  ctx.fillStyle = theme.accent;
  ctx.globalAlpha = 0.55;
  ctx.fillRect(0, 0, w, 4);
  ctx.globalAlpha = 1;

  if (theme.style === "sport") {
    // --- SPORTS FASTBACK: Sequential Shift-Light LEDs + Large Central Tach + G-Force Ball ---
    const ledCount = 15;
    const ledStartX = 240;
    const ledW = (w - 480) / ledCount;
    const shiftFrac = clamp((rpmNorm - 0.55) / 0.43, 0, 1);
    const litCount = Math.round(shiftFrac * ledCount);
    const overRevFlash = rpmNorm > 0.94 && flashPhase;
    for (let i = 0; i < ledCount; i++) {
      const lit = overRevFlash || i < litCount;
      const col = i < 5 ? "#22c55e" : i < 10 ? "#fbbf24" : "#f43f5e";
      ctx.fillStyle = lit ? col : "rgba(51,65,85,0.45)";
      ctx.beginPath();
      ctx.roundRect(ledStartX + i * ledW + 3, 14, ledW - 6, 12, 4);
      ctx.fill();
    }

    // Left dial: Speedometer (0–160 MPH)
    drawDial(ctx, 188, 186, 134, mph, theme.maxSpeedDial, {
      majorStep: 20,
      minorDiv: 2,
      unit: "MPH",
      accent: theme.accent,
      needleColor: "#38bdf8",
      glowArc: true,
    });

    // Right dial: Performance Tachometer (0–8k RPM)
    drawDial(ctx, w - 188, 186, 134, rpmK, theme.maxRpmK, {
      majorStep: 1,
      minorDiv: 2,
      redFrom: theme.redlineK,
      unit: "RPM ×1000",
      accent: theme.accent2,
      needleColor: "#f43f5e",
      glowArc: true,
    });

    // Center telemetry core: Big Gear + Digital Speed + Live G-Force Circle
    ctx.textAlign = "center";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 15px system-ui, sans-serif";
    ctx.fillText(theme.badge, w * 0.5, 50);

    // Gear badge box
    ctx.fillStyle = gear === "R" ? "rgba(239,68,68,0.28)" : "rgba(56,189,248,0.2)";
    ctx.strokeStyle = gear === "R" ? "#ef4444" : "#38bdf8";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(w * 0.5 - 38, 66, 76, 66, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#f8fafc";
    ctx.font = "900 46px ui-monospace, monospace";
    ctx.fillText(gear, w * 0.5, 114);

    // Crisp digital speed
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 54px ui-monospace, monospace";
    ctx.fillText(String(mph).padStart(2, "0"), w * 0.5, 192);
    ctx.fillStyle = "#38bdf8";
    ctx.font = "700 15px system-ui, sans-serif";
    ctx.fillText("MPH", w * 0.5, 214);

    // Live Traction / G-meter circle
    const gx = w * 0.5;
    const gy = 266;
    const gr = 32;
    ctx.strokeStyle = "rgba(148,163,184,0.35)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(gx - gr, gy);
    ctx.lineTo(gx + gr, gy);
    ctx.moveTo(gx, gy - gr);
    ctx.lineTo(gx, gy + gr);
    ctx.stroke();
    const latDot = clamp((state.rollLean || 0) * 8.5, -1, 1) * (gr - 6);
    const lonDot = clamp(-(state.pitchLean || 0) * 10.5, -1, 1) * (gr - 6);
    ctx.fillStyle = (state.lateralSlip || 0) > 0.16 || (state.peelOut || 0) > 0.16 ? "#f43f5e" : "#38bdf8";
    ctx.beginPath();
    ctx.arc(gx + latDot, gy + lonDot, 6.5, 0, Math.PI * 2);
    ctx.fill();

    drawTelltales(ctx, w, h - 34, state, theme, flashPhase);
    return;
  }

  if (theme.style === "luxury") {
    // --- CITY SUV: Emerald/Ice-Blue Digital Cockpit + AWD Torque Bars ---
    drawDial(ctx, 195, 178, 132, mph, theme.maxSpeedDial, {
      majorStep: 20,
      minorDiv: 2,
      unit: "MPH",
      accent: "#34d399",
      needleColor: "#34d399",
      glowArc: true,
    });
    drawDial(ctx, w - 195, 178, 132, rpmK, theme.maxRpmK, {
      majorStep: 1,
      minorDiv: 2,
      redFrom: theme.redlineK,
      unit: "RPM ×1000",
      accent: "#38bdf8",
      needleColor: "#38bdf8",
      glowArc: true,
    });

    ctx.textAlign = "center";
    ctx.fillStyle = "#34d399";
    ctx.font = "700 16px system-ui, sans-serif";
    ctx.fillText("AWD SYMMETRICAL TRACTION", w * 0.5, 40);

    // Big digital MPH + Gear
    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 58px ui-monospace, monospace";
    ctx.fillText(`${mph}`, w * 0.5 - 30, 118);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 18px system-ui, sans-serif";
    ctx.fillText("MPH", w * 0.5 - 30, 144);

    ctx.fillStyle = "rgba(52,211,153,0.22)";
    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(w * 0.5 + 42, 68, 54, 64, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ecfdf5";
    ctx.font = "900 38px ui-monospace, monospace";
    ctx.fillText(gear, w * 0.5 + 69, 112);

    // 4-Wheel AWD Torque Split Diagram
    const ax = w * 0.5;
    const ay = 224;
    ctx.strokeStyle = "rgba(148,163,184,0.45)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ax, ay - 34);
    ctx.lineTo(ax, ay + 34);
    ctx.moveTo(ax - 38, ay - 28);
    ctx.lineTo(ax + 38, ay - 28);
    ctx.moveTo(ax - 38, ay + 28);
    ctx.lineTo(ax + 38, ay + 28);
    ctx.stroke();
    const load = clamp(rpmNorm * 0.9, 0.15, 1);
    const wheelCoords = [
      [ax - 44, ay - 36, load],
      [ax + 34, ay - 36, load],
      [ax - 44, ay + 16, clamp(load + (state.peelOut || 0) * 0.3, 0.15, 1)],
      [ax + 34, ay + 16, clamp(load + (state.peelOut || 0) * 0.3, 0.15, 1)],
    ];
    for (const [wx, wy, lvl] of wheelCoords) {
      ctx.fillStyle = "rgba(30,41,59,0.9)";
      ctx.fillRect(wx, wy, 12, 22);
      const bh = Math.round(lvl * 22);
      ctx.fillStyle = (state.lateralSlip || 0) > 0.18 ? "#fbbf24" : "#34d399";
      ctx.fillRect(wx, wy + (22 - bh), 12, bh);
    }

    drawTelltales(ctx, w, h - 34, state, theme, flashPhase);
    return;
  }

  if (theme.style === "diesel" || theme.style === "fire") {
    // --- BOX TRUCK & CAMBRIDGE FIRE ENGINE: Brushed Metal Panel + 4 Chrome-Bezel Dials ---
    if (theme.style === "fire") {
      // Brushed stainless backdrop for Pierce/Seagrave fire apparatus dash!
      const metal = ctx.createLinearGradient(0, 0, w, h);
      metal.addColorStop(0, "#1e2430");
      metal.addColorStop(0.5, "#2d3544");
      metal.addColorStop(1, "#181d27");
      ctx.fillStyle = metal;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#dc2626";
      ctx.fillRect(0, 0, w, 10);
    }

    const chrome = theme.style === "fire";
    // Speedometer (left-center)
    drawDial(ctx, 210, 178, 122, mph, theme.maxSpeedDial, {
      majorStep: 20,
      minorDiv: 2,
      unit: "MPH",
      accent: theme.accent,
      needleColor: "#fb923c",
      chrome,
    });

    // Cummins Diesel Tachometer (right-center) with green optimal torque band
    drawDial(ctx, w - 210, 178, 122, rpmK, theme.maxRpmK, {
      majorStep: 0.5,
      minorDiv: 2,
      labelFn: (v) => (v % 1 === 0 ? String(v) : ""),
      greenFrom: theme.style === "fire" ? 1.2 : 1.4,
      greenTo: theme.style === "fire" ? 1.85 : 2.1,
      redFrom: theme.redlineK,
      unit: "RPM ×1000",
      accent: theme.accent2,
      needleColor: "#fb923c",
      chrome,
    });

    // Left auxiliary mini-gauge: Air Brake PSI (115–125 PSI, dips slightly under braking!)
    const airPsi = clamp(122 - (state.braking ? 14 : 0) + Math.sin(t * 2) * 0.8, 95, 130);
    drawDial(ctx, 430, 122, 66, airPsi, 150, {
      majorStep: 50,
      minorDiv: 2,
      unit: "AIR PSI",
      accent: "#38bdf8",
      needleColor: "#38bdf8",
      chrome,
    });

    // Right auxiliary mini-gauge: Boost / Pump PSI
    const auxVal =
      theme.style === "fire"
        ? clamp(145 + rpmNorm * 85, 140, 260)
        : clamp(rpmNorm * 34, 0, 40);
    drawDial(ctx, w - 430, 122, 66, auxVal, theme.style === "fire" ? 300 : 40, {
      majorStep: theme.style === "fire" ? 100 : 10,
      minorDiv: 2,
      unit: theme.style === "fire" ? "PUMP PSI" : "BOOST",
      accent: "#fbbf24",
      needleColor: "#fbbf24",
      chrome,
    });

    // Center Gear & Apparatus Banner
    ctx.textAlign = "center";
    ctx.fillStyle = theme.style === "fire" ? "#fca5a5" : "#fbbf24";
    ctx.font = "800 14px system-ui, sans-serif";
    ctx.fillText(theme.badge, w * 0.5, 34);

    ctx.fillStyle = "rgba(15,23,42,0.88)";
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(w * 0.5 - 78, 212, 156, 74, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 38px ui-monospace, monospace";
    ctx.fillText(`${String(mph).padStart(2, "0")}`, w * 0.5 - 28, 258);
    ctx.fillStyle = theme.accent;
    ctx.font = "900 34px ui-monospace, monospace";
    ctx.fillText(`G${gear}`, w * 0.5 + 42, 258);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 11px system-ui, sans-serif";
    ctx.fillText(theme.driveTag, w * 0.5, 279);

    drawTelltales(ctx, w, h - 34, state, theme, flashPhase);
    return;
  }

  // --- VAN & EMS AMBULANCE: Crisp Commercial / Tactical Dual-Dial Cluster ---
  drawDial(ctx, 200, 180, 128, mph, theme.maxSpeedDial, {
    majorStep: 20,
    minorDiv: 2,
    unit: "MPH",
    accent: theme.accent,
    needleColor: theme.style === "ems" ? "#38bdf8" : "#f97316",
    glowArc: theme.style === "ems",
  });
  drawDial(ctx, w - 200, 180, 128, rpmK, theme.maxRpmK, {
    majorStep: 1,
    minorDiv: 2,
    redFrom: theme.redlineK,
    unit: "RPM ×1000",
    accent: theme.accent2,
    needleColor: theme.style === "ems" ? "#ef4444" : "#f97316",
    glowArc: theme.style === "ems",
  });

  ctx.textAlign = "center";
  if (theme.style === "ems" && state.sirenOn) {
    // Live flashing CODE 3 banner in the ambulance cluster!
    ctx.fillStyle = flashPhase ? "rgba(239,68,68,0.88)" : "rgba(37,99,235,0.88)";
    ctx.beginPath();
    ctx.roundRect(w * 0.5 - 140, 26, 280, 40, 8);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 20px ui-monospace, monospace";
    ctx.fillText("CODE 3 · SIREN ACTIVE", w * 0.5, 53);
  } else {
    ctx.fillStyle = theme.accent;
    ctx.font = "800 15px system-ui, sans-serif";
    ctx.fillText(theme.badge, w * 0.5, 48);
  }

  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 58px ui-monospace, monospace";
  ctx.fillText(String(mph), w * 0.5, 146);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 15px system-ui, sans-serif";
  ctx.fillText("MPH", w * 0.5, 172);

  // Gear + Fuel/Volt mini bars
  ctx.fillStyle = "rgba(30,41,59,0.85)";
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(w * 0.5 - 86, 198, 172, 66, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#f8fafc";
  ctx.font = "900 34px ui-monospace, monospace";
  ctx.fillText(`GEAR ${gear}`, w * 0.5, 232);
  ctx.fillStyle = "#34d399";
  ctx.font = "700 13px ui-monospace, monospace";
  ctx.fillText(theme.style === "ems" ? "INV 14.2V · O2 OK" : "FUEL 86% · TEMP OK", w * 0.5, 254);

  drawTelltales(ctx, w, h - 34, state, theme, flashPhase);
}

// Draws the live 512x320 center infotainment / GPS / Dispatch MDT screen
function renderCenterScreen(ctx, w, h, spec, theme, state, t) {
  const street = state.streetName || "Cambridge, MA";
  const clock = formatClock(state.simDate);
  const { deg, label: card } = compassCardinal(state.yaw || 0);
  const flashPhase = Math.floor(t * 7) % 2 === 0;
  const isMdt = theme.centerKind === "mdt";

  // Background
  ctx.fillStyle = isMdt ? "#070b12" : "#0b1220";
  ctx.fillRect(0, 0, w, h);

  // Top status bar
  const barCol =
    isMdt && state.sirenOn
      ? flashPhase
        ? "#dc2626"
        : "#2563eb"
      : isMdt
        ? "#1e293b"
        : "#111c30";
  ctx.fillStyle = barCol;
  ctx.fillRect(0, 0, w, 46);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 18px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(
    isMdt
      ? state.sirenOn
        ? "CODE 3 · PRIORITY RESPONSE"
        : "CAMBRIDGE CAD · MDT"
      : theme.centerKind === "eld"
        ? "FLEET ELD · ROUTE"
        : "CAMBRIDGE NAV",
    16,
    24,
  );
  ctx.textAlign = "right";
  ctx.font = "700 18px ui-monospace, monospace";
  ctx.fillText(clock, w - 16, 24);

  // Stylized dark map / navigation viewport on left 60%
  const mapX = 16;
  const mapY = 60;
  const mapW = 286;
  const mapH = 186;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(mapX, mapY, mapW, mapH, 12);
  ctx.clip();
  ctx.fillStyle = "#0e1726";
  ctx.fillRect(mapX, mapY, mapW, mapH);

  // Rotating subtle city grid + glowing forward route line
  ctx.save();
  ctx.translate(mapX + mapW * 0.5, mapY + mapH * 0.62);
  ctx.rotate(-(state.yaw || 0));
  ctx.strokeStyle = "rgba(71,85,105,0.45)";
  ctx.lineWidth = 2;
  const ox = (((state.x || 0) * 0.12) % 44 + 44) % 44;
  const oy = (((state.y || 0) * 0.12) % 44 + 44) % 44;
  for (let gx = -220; gx <= 220; gx += 44) {
    ctx.beginPath();
    ctx.moveTo(gx - ox, -220);
    ctx.lineTo(gx - ox, 220);
    ctx.stroke();
  }
  for (let gy = -220; gy <= 220; gy += 44) {
    ctx.beginPath();
    ctx.moveTo(-220, gy + oy);
    ctx.lineTo(220, gy + oy);
    ctx.stroke();
  }
  ctx.restore();

  // Forward guidance chevron & heading vector
  const navCx = mapX + mapW * 0.5;
  const navCy = mapY + mapH * 0.62;
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(navCx, navCy);
  ctx.lineTo(navCx, mapY + 26);
  ctx.stroke();

  // Player triangle arrow
  ctx.fillStyle = theme.accent;
  ctx.beginPath();
  ctx.moveTo(navCx, navCy - 18);
  ctx.lineTo(navCx + 13, navCy + 12);
  ctx.lineTo(navCx, navCy + 5);
  ctx.lineTo(navCx - 13, navCy + 12);
  ctx.closePath();
  ctx.fill();

  // Compass pill inside map
  ctx.fillStyle = "rgba(15,23,42,0.85)";
  ctx.beginPath();
  ctx.roundRect(mapX + 10, mapY + 10, 96, 28, 7);
  ctx.fill();
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "800 15px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText(`${card} ${String(deg).padStart(3, "0")}°`, mapX + 58, mapY + 25);

  // Authentic Miniature US Speed Limit Sign inside Nav Map (Traffic Sign Recognition!)
  const limit = state.speedLimitMph || 25;
  const mphNow = Math.round(state.speedMph || 0);
  const sx = mapX + mapW - 58;
  const sy = mapY + 10;
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = mphNow > limit + 10 ? "#ef4444" : "#0f172a";
  ctx.lineWidth = mphNow > limit + 10 ? 3.5 : 2.5;
  ctx.beginPath();
  ctx.roundRect(sx, sy, 48, 56, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#0f172a";
  ctx.font = "900 9px system-ui, sans-serif";
  ctx.fillText("LIMIT", sx + 24, sy + 14);
  ctx.font = "900 24px ui-monospace, monospace";
  ctx.fillStyle = mphNow > limit + 10 ? "#dc2626" : "#090d16";
  ctx.fillText(String(limit), sx + 24, sy + 39);
  ctx.restore();

  // Right status card
  const rx = 316;
  const rw = w - rx - 16;
  ctx.fillStyle = "rgba(30,41,59,0.72)";
  ctx.beginPath();
  ctx.roundRect(rx, mapY, rw, mapH, 12);
  ctx.fill();

  ctx.textAlign = "left";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 12px system-ui, sans-serif";
  ctx.fillText(isMdt ? "UNIT STATUS" : "DRIVE MODE", rx + 12, mapY + 24);
  ctx.fillStyle = theme.accent;
  ctx.font = "800 16px system-ui, sans-serif";
  ctx.fillText(
    isMdt ? (state.sirenOn ? "EN ROUTE" : "IN SERVICE") : theme.driveTag.split("·")[0].trim(),
    rx + 12,
    mapY + 46,
  );

  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 12px system-ui, sans-serif";
  ctx.fillText("SURFACE", rx + 12, mapY + 84);
  const wet = (state.roadMu ?? 1) < 0.85;
  ctx.fillStyle = wet ? "#38bdf8" : "#34d399";
  ctx.font = "800 16px system-ui, sans-serif";
  ctx.fillText(wet ? "WET ASPHALT" : "DRY GRIP", rx + 12, mapY + 106);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 12px system-ui, sans-serif";
  ctx.fillText(isMdt ? "SIREN / LIGHTS" : "HEADLIGHTS", rx + 12, mapY + 144);
  ctx.fillStyle = isMdt ? (state.sirenOn ? "#f87171" : "#94a3b8") : state.headlightsOn ? "#34d399" : "#94a3b8";
  ctx.font = "800 15px system-ui, sans-serif";
  ctx.fillText(
    isMdt ? (state.sirenOn ? "ACTIVE [E]" : "STANDBY [E]") : state.headlightsOn ? "ON [H]" : "OFF [H]",
    rx + 12,
    mapY + 166,
  );

  // Bottom street banner (live Cambridge street!)
  ctx.fillStyle = "rgba(15,23,42,0.94)";
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(16, 258, w - 32, 48, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 12px system-ui, sans-serif";
  ctx.fillText("CURRENT STREET", 30, 274);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 20px system-ui, sans-serif";
  const clipped = street.length > 29 ? street.slice(0, 28) + "…" : street;
  ctx.fillText(clipped, 30, 294);
}

// Builds a sculpted, vehicle-specific 3D steering wheel
function buildSteeringWheel(theme, trimMat) {
  const wheel = new T.Group();
  const r = theme.wheelRadius;
  const gripMat = new T.MeshStandardMaterial({
    color: 0x0d1118,
    bumpMap: getLeatherBump(),
    bumpScale: 0.015,
    roughness: 0.62,
    metalness: 0.15,
  });
  const spokeMat =
    theme.wheelStyle === "sport" || theme.wheelStyle === "luxury"
      ? new T.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.28, metalness: 0.82 })
      : theme.wheelStyle === "heavy"
        ? new T.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.22, metalness: 0.88 })
        : new T.MeshStandardMaterial({ color: 0x262d38, roughness: 0.55, metalness: 0.4 });

  // Outer steering rim
  const rimTube = theme.wheelStyle === "sport" ? 0.048 : theme.wheelStyle === "heavy" ? 0.046 : 0.044;
  const rim = new T.Mesh(new T.TorusGeometry(r, rimTube, 12, 36), gripMat);
  wheel.add(rim);

  // Sport 12-o'clock red racing centering stripe
  if (theme.wheelStyle === "sport") {
    const stripeMat = new T.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0x991b1b,
      emissiveIntensity: 0.35,
      roughness: 0.45,
    });
    const stripe = new T.Mesh(new T.TorusGeometry(r, rimTube + 0.005, 8, 8, 0.16), stripeMat);
    stripe.rotation.z = Math.PI * 0.5 - 0.08;
    wheel.add(stripe);

    // Metallic paddle shifters tucked behind the wheel
    for (const side of [-1, 1]) {
      const paddle = new T.Mesh(new T.BoxGeometry(0.11, 0.24, 0.025), spokeMat);
      paddle.position.set(side * (r * 0.56), 0.05, -0.09);
      paddle.rotation.z = side * -0.15;
      wheel.add(paddle);
    }
  }

  // Center airbag hub + emblem ring
  const hubR = theme.wheelStyle === "heavy" ? 0.155 : 0.14;
  const hub = new T.Mesh(new T.CylinderGeometry(hubR, hubR * 1.08, 0.1, 20), gripMat);
  hub.rotation.x = Math.PI / 2;
  hub.position.z = 0.01;
  wheel.add(hub);

  const emblemRing = new T.Mesh(
    new T.TorusGeometry(hubR * 0.52, 0.011, 8, 20),
    new T.MeshStandardMaterial({
      color: theme.ambientHex,
      emissive: theme.ambientHex,
      emissiveIntensity: 0.4,
      roughness: 0.25,
      metalness: 0.8,
    }),
  );
  emblemRing.position.z = 0.062;
  wheel.add(emblemRing);

  // Spokes (3-spoke for sport/luxury, 4-spoke for commercial/heavy)
  const angles =
    theme.wheelStyle === "sport" || theme.wheelStyle === "luxury"
      ? [Math.PI, 0, -Math.PI / 2]
      : [Math.PI + 0.22, -0.22, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45];

  for (const ang of angles) {
    const len = r - hubR * 0.7;
    const spoke = new T.Mesh(new T.BoxGeometry(len, 0.072, 0.042), spokeMat);
    const mid = hubR * 0.7 + len * 0.5;
    spoke.position.set(Math.cos(ang) * mid, Math.sin(ang) * mid, -0.015);
    spoke.rotation.z = ang;
    wheel.add(spoke);
  }

  // Lower trim accent on sport/luxury wheel
  if (theme.wheelStyle === "sport" || theme.wheelStyle === "luxury") {
    const cap = new T.Mesh(new T.BoxGeometry(0.11, 0.12, 0.05), trimMat);
    cap.position.set(0, -r * 0.72, 0.01);
    wheel.add(cap);
  }

  return wheel;
}

// Builds the painted hood & windshield wipers visible ahead of the dashboard
function buildVisibleHoodAndWipers(spec, theme, ey, ez) {
  const hoodGroup = new T.Group();
  const cabW = spec.width - 0.35;
  const frontZ = -spec.length * 0.5 + 0.4;
  const cowlZ = ez - 2.38;
  const hoodLen = Math.max(0.8, cowlZ - frontZ);

  const hoodMat = new T.MeshStandardMaterial({
    color: theme.hoodHex,
    roughness: 0.24,
    metalness: theme.hoodStyle === "sport" || theme.hoodStyle === "suv" ? 0.55 : 0.28,
    envMapIntensity: 1.25,
  });

  if (theme.hoodStyle !== "cabover" && hoodLen > 1.0) {
    const slopeDrop = theme.hoodStyle === "sport" ? 0.42 : theme.hoodStyle === "fire" ? 0.28 : 0.36;
    const hoodY = ey - 1.16 - slopeDrop * 0.5;
    const hood = new T.Mesh(new T.BoxGeometry(cabW * 0.94, 0.18, hoodLen), hoodMat);
    hood.position.set(0, hoodY, cowlZ - hoodLen * 0.5);
    hood.rotation.x = Math.atan2(slopeDrop, hoodLen);
    hoodGroup.add(hood);

    // Sculpted side fender ridges / power dome creases for depth
    if (theme.hoodStyle === "sport" || theme.hoodStyle === "suv") {
      for (const s of [-1, 1]) {
        const ridge = new T.Mesh(new T.BoxGeometry(0.32, 0.1, hoodLen * 0.86), hoodMat);
        ridge.position.set(s * (cabW * 0.36), hoodY + 0.1, cowlZ - hoodLen * 0.48);
        ridge.rotation.x = Math.atan2(slopeDrop, hoodLen);
        hoodGroup.add(ridge);
      }
    } else if (theme.hoodStyle === "fire") {
      // Chrome centerline trim strip on the Cambridge Fire Engine hood
      const chromeMat = new T.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.92 });
      const strip = new T.Mesh(new T.BoxGeometry(0.18, 0.08, hoodLen * 0.92), chromeMat);
      strip.position.set(0, hoodY + 0.11, cowlZ - hoodLen * 0.5);
      strip.rotation.x = Math.atan2(slopeDrop, hoodLen);
      hoodGroup.add(strip);
    }
  }

  // Two animated windshield wiper arms resting along the lower cowl
  const wiperMat = new T.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.65, metalness: 0.45 });
  const wipers = [];
  for (const wx of [-cabW * 0.32, 0.22]) {
    const pivot = new T.Group();
    pivot.position.set(wx, ey - 1.04, cowlZ + 0.06);
    pivot.rotation.x = 0.42; // matches windshield rake
    const arm = new T.Mesh(new T.BoxGeometry(1.55, 0.032, 0.032), wiperMat);
    arm.position.set(0.75, 0.02, 0);
    pivot.add(arm);
    pivot.rotation.z = 0.06;
    hoodGroup.add(pivot);
    wipers.push(pivot);
  }

  return { hoodGroup, wipers };
}

export function createVehicleCockpit(spec, body) {
  const theme = THEMES[spec.id] || THEMES.sedan;
  const [ex, ey, ez] = spec.fpvOffset;
  const cabW = spec.width - 0.55;
  const halfCab = cabW * 0.5;

  const dashGroup = new T.Group();
  dashGroup.userData.cockpit = true;

  // Materials
  const dashMat = new T.MeshStandardMaterial({
    color: theme.dashHex,
    bumpMap: getLeatherBump(),
    bumpScale: 0.012,
    roughness: 0.74,
    metalness: 0.12,
  });
  const lowerDashMat = new T.MeshStandardMaterial({
    color: 0x0c1018,
    roughness: 0.82,
    metalness: 0.1,
  });
  const pillarMat = new T.MeshStandardMaterial({
    color: theme.pillarHex,
    roughness: 0.78,
    metalness: 0.1,
  });
  const trimMat = getTrimMaterial(theme.trimKind);
  const chromeMat = new T.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.24, metalness: 0.86 });
  const bezelMat = new T.MeshStandardMaterial({ color: 0x090d14, roughness: 0.35, metalness: 0.45 });
  const ambientMat = new T.MeshBasicMaterial({ color: theme.ambientHex });

  // 1. Sculpted Main Dashboard Deck & Lower Knee Bolster
  const deck = new T.Mesh(new T.BoxGeometry(cabW, 0.32, 1.38), dashMat);
  deck.position.set(0, ey - 1.32, ez - 1.98);
  dashGroup.add(deck);

  const frontLip = new T.Mesh(new T.BoxGeometry(cabW, 0.55, 0.95), lowerDashMat);
  frontLip.position.set(0, ey - 1.62, ez - 1.72);
  dashGroup.add(frontLip);

  // Sculpted upper trim fascia + luminous ambient LED light pipe across the dash!
  const fascia = new T.Mesh(new T.BoxGeometry(cabW - 0.16, 0.14, 0.12), trimMat);
  fascia.position.set(0, ey - 1.24, ez - 1.34);
  dashGroup.add(fascia);

  const ledStrip = new T.Mesh(new T.BoxGeometry(cabW - 0.24, 0.022, 0.028), ambientMat);
  ledStrip.position.set(0, ey - 1.175, ez - 1.31);
  dashGroup.add(ledStrip);

  // 2. Sculpted Instrument Binnacle Hood (recessed glare shield over the gauges)
  const binnacleTop = new T.Mesh(new T.BoxGeometry(1.68, 0.09, 0.62), dashMat);
  binnacleTop.position.set(ex, ey - 0.69, ez - 1.88);
  binnacleTop.rotation.x = 0.08;
  dashGroup.add(binnacleTop);

  for (const s of [-1, 1]) {
    const cheek = new T.Mesh(new T.BoxGeometry(0.1, 0.52, 0.58), dashMat);
    cheek.position.set(ex + s * 0.8, ey - 0.96, ez - 1.88);
    cheek.rotation.z = s * -0.14;
    dashGroup.add(cheek);
  }
  const binnacleTrim = new T.Mesh(new T.BoxGeometry(1.64, 0.032, 0.04), trimMat);
  binnacleTrim.position.set(ex, ey - 0.72, ez - 1.57);
  dashGroup.add(binnacleTrim);

  // 3. LIVE Dynamic Instrument Cluster Screen (1024x348 CanvasTexture)
  let clusterCtx = null;
  let clusterTex = null;
  let clusterMat = null;
  if (hasDOM) {
    const cv = document.createElement("canvas");
    cv.width = 1024;
    cv.height = 348;
    clusterCtx = cv.getContext("2d");
    clusterTex = new T.CanvasTexture(cv);
    clusterTex.colorSpace = T.SRGBColorSpace;
    clusterTex.anisotropy = 4;
    clusterMat = new T.MeshBasicMaterial({ map: clusterTex });
  } else {
    clusterMat = new T.MeshBasicMaterial({ color: theme.ambientHex });
  }
  const clusterPlane = new T.Mesh(new T.PlaneGeometry(1.42, 0.48), clusterMat);
  clusterPlane.position.set(ex, ey - 0.96, ez - 1.94);
  clusterPlane.rotation.x = -0.1;
  dashGroup.add(clusterPlane);

  // Subtle recessed dark backing behind cluster
  const clusterBack = new T.Mesh(new T.BoxGeometry(1.52, 0.54, 0.06), bezelMat);
  clusterBack.position.set(ex, ey - 0.96, ez - 1.98);
  clusterBack.rotation.x = -0.1;
  dashGroup.add(clusterBack);

  // 4. Center Infotainment / GPS / Dispatch MDT Display + Center Stack Console
  const centerX = Math.min(0.28, ex + 1.62);
  const screenGroup = new T.Group();
  screenGroup.position.set(centerX, ey - 0.94, ez - 1.86);
  screenGroup.rotation.y = 0.24; // angled ergonomically toward the driver!
  screenGroup.rotation.x = -0.08;

  const scrW = theme.centerKind === "mdt" ? 1.16 : 1.08;
  const scrH = theme.centerKind === "mdt" ? 0.72 : 0.66;
  const scrHousing = new T.Mesh(new T.BoxGeometry(scrW + 0.1, scrH + 0.1, 0.08), bezelMat);
  scrHousing.position.z = -0.045;
  screenGroup.add(scrHousing);

  const scrRim = new T.Mesh(new T.BoxGeometry(scrW + 0.12, 0.025, 0.09), trimMat);
  scrRim.position.set(0, -scrH * 0.5 - 0.055, -0.04);
  screenGroup.add(scrRim);

  let centerCtx = null;
  let centerTex = null;
  let centerMat = null;
  if (hasDOM) {
    const cv = document.createElement("canvas");
    cv.width = 512;
    cv.height = 320;
    centerCtx = cv.getContext("2d");
    centerTex = new T.CanvasTexture(cv);
    centerTex.colorSpace = T.SRGBColorSpace;
    centerTex.anisotropy = 4;
    centerMat = new T.MeshBasicMaterial({ map: centerTex });
  } else {
    centerMat = new T.MeshBasicMaterial({ color: 0x0f172a });
  }
  const scrPlane = new T.Mesh(new T.PlaneGeometry(scrW, scrH), centerMat);
  scrPlane.position.z = 0.002;
  screenGroup.add(scrPlane);

  // Climate / audio tactile rotary knobs & glowing rocker switches under center screen
  const sirenSwitchMats = [];
  for (let i = -2; i <= 2; i++) {
    const isEmergencySwitch = (theme.style === "ems" || theme.style === "fire") && Math.abs(i) <= 1;
    if (isEmergencySwitch) {
      const swMat = new T.MeshStandardMaterial({
        color: i === 0 ? 0xef4444 : 0x3b82f6,
        emissive: i === 0 ? 0xef4444 : 0x2563eb,
        emissiveIntensity: 0.25,
        roughness: 0.35,
      });
      const sw = new T.Mesh(new T.BoxGeometry(0.11, 0.075, 0.05), swMat);
      sw.position.set(i * 0.18, -scrH * 0.5 - 0.14, 0.02);
      screenGroup.add(sw);
      sirenSwitchMats.push(swMat);
    } else {
      const knob = new T.Mesh(new T.CylinderGeometry(0.045, 0.048, 0.05, 14), chromeMat);
      knob.rotation.x = Math.PI / 2;
      knob.position.set(i * 0.2, -scrH * 0.5 - 0.14, 0.02);
      screenGroup.add(knob);
    }
  }
  dashGroup.add(screenGroup);

  // Horizontal louvered HVAC air vents flanking the dash
  for (const vx of [-halfCab + 0.42, halfCab - 0.42]) {
    const vent = new T.Mesh(new T.BoxGeometry(0.46, 0.18, 0.06), bezelMat);
    vent.position.set(vx, ey - 1.12, ez - 1.72);
    dashGroup.add(vent);
    for (const ly of [-0.04, 0, 0.04]) {
      const slat = new T.Mesh(new T.BoxGeometry(0.4, 0.015, 0.07), chromeMat);
      slat.position.set(vx, ey - 1.12 + ly, ez - 1.71);
      dashGroup.add(slat);
    }
  }

  // Center console bridge & animated gear shifter
  const consoleBridge = new T.Mesh(new T.BoxGeometry(1.1, 0.42, 1.45), dashMat);
  consoleBridge.position.set(centerX + 0.06, ey - 1.56, ez - 0.92);
  dashGroup.add(consoleBridge);

  const shifter = new T.Group();
  shifter.position.set(centerX - 0.05, ey - 1.34, ez - 1.04);
  const stalk = new T.Mesh(new T.CylinderGeometry(0.028, 0.036, 0.28, 10), chromeMat);
  stalk.position.y = 0.14;
  const shiftKnob = new T.Mesh(new T.SphereGeometry(0.072, 12, 10), trimMat);
  shiftKnob.position.y = 0.3;
  shifter.add(stalk, shiftKnob);
  dashGroup.add(shifter);

  // 5. Steering Column & Hero 3D Steering Wheel
  const col = new T.Mesh(new T.CylinderGeometry(0.11, 0.13, 0.72, 14), lowerDashMat);
  col.rotation.x = Math.PI / 2 + theme.wheelTilt;
  col.position.set(ex, ey - 1.0, ez - 1.56);
  dashGroup.add(col);

  const steeringWheel = buildSteeringWheel(theme, trimMat);
  steeringWheel.position.set(ex, ey - 0.94, ez - 1.17);
  steeringWheel.rotation.x = theme.wheelTilt;
  dashGroup.add(steeringWheel);

  // 6. Windshield Frame: Slim Angled A-Pillars, Roof Header, Sun Visors & Rearview Mirror
  const roofY = ey + 1.18;
  const pillarLen = 2.45;
  for (const side of [-1, 1]) {
    const pillar = new T.Mesh(new T.BoxGeometry(0.2, pillarLen, 0.22), pillarMat);
    pillar.position.set(side * (halfCab - 0.06), ey - 0.02, ez - 1.74);
    pillar.rotation.x = 0.42;
    pillar.rotation.z = side * 0.1;
    dashGroup.add(pillar);
  }

  const header = new T.Mesh(new T.BoxGeometry(cabW + 0.1, 0.24, 0.45), pillarMat);
  header.position.set(0, roofY, ez - 1.24);
  dashGroup.add(header);

  // Rearview mirror assembly
  const mirrorStem = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, 0.28, 8), bezelMat);
  mirrorStem.position.set(0, roofY - 0.2, ez - 1.44);
  dashGroup.add(mirrorStem);

  const mirrorBody = new T.Mesh(new T.BoxGeometry(0.86, 0.24, 0.09), bezelMat);
  mirrorBody.position.set(0, roofY - 0.34, ez - 1.44);
  mirrorBody.rotation.y = 0.12;
  const mirrorGlass = new T.Mesh(
    new T.PlaneGeometry(0.78, 0.18),
    new T.MeshStandardMaterial({ color: 0x3b4d66, roughness: 0.06, metalness: 0.95, envMapIntensity: 1.5 }),
  );
  mirrorGlass.position.z = 0.048;
  mirrorBody.add(mirrorGlass);
  dashGroup.add(mirrorBody);

  // Driver left door sill & exterior side mirror (visible when looking left or turning!)
  const doorSill = new T.Mesh(new T.BoxGeometry(0.26, 0.48, 2.4), dashMat);
  doorSill.position.set(-halfCab - 0.02, ey - 1.28, ez - 0.75);
  dashGroup.add(doorSill);

  const sideMirrorCap = new T.Mesh(
    new T.BoxGeometry(0.46, 0.28, 0.22),
    new T.MeshStandardMaterial({ color: theme.hoodHex, roughness: 0.28, metalness: 0.45 }),
  );
  sideMirrorCap.position.set(-halfCab - 0.38, ey - 0.78, ez - 1.95);
  const sideMirrorFace = new T.Mesh(
    new T.PlaneGeometry(0.4, 0.22),
    new T.MeshStandardMaterial({ color: 0x475569, roughness: 0.05, metalness: 0.96, envMapIntensity: 1.5 }),
  );
  sideMirrorFace.position.z = 0.115;
  sideMirrorFace.rotation.y = 0.18;
  sideMirrorCap.add(sideMirrorFace);
  dashGroup.add(sideMirrorCap);

  // 7. Visible Painted Exterior Hood & Animated Rain Wipers
  const { hoodGroup, wipers } = buildVisibleHoodAndWipers(spec, theme, ey, ez);
  dashGroup.add(hoodGroup);

  // 8. Soft Cabin Nighttime Ambient PointLight (illuminates steering wheel & bezels at night)
  const cabinLight = new T.PointLight(theme.ambientHex, 0, 5.5, 1.8);
  cabinLight.position.set(ex + 0.35, ey - 0.3, ez - 0.95);
  dashGroup.add(cabinLight);

  body.add(dashGroup);

  // Live animation state (throttled ~30 Hz canvas redraws ONLY when in 1st-person!)
  let uiAccum = 1; // force immediate draw on first visible frame
  let clockT = 0;
  let wiperPhase = 0;

  // Initial paint so textures are never blank on frame 0
  const initState = { speedMph: 0, rpm: spec.idleRpm, rpmNorm: 0.08, gearLabel: "1", headlightsOn: true, yaw: 0 };
  if (clusterCtx) {
    renderCluster(clusterCtx, 1024, 348, spec, theme, initState, 0);
    clusterTex.needsUpdate = true;
  }
  if (centerCtx) {
    renderCenterScreen(centerCtx, 512, 320, spec, theme, initState, 0);
    centerTex.needsUpdate = true;
  }

  function update(dt, state) {
    if (!dashGroup.visible) return;
    clockT += dt;

    // Responsive 3D steering wheel rotation (~460 deg lock-to-lock)
    steeringWheel.rotation.z = -(state.steerAngle || 0) * 2.55;

    // Shifter tilts forward for R, upright for D/gears
    shifter.rotation.x = state.gear < 0 ? -0.22 : 0.14;

    // Animated windshield wipers when raining
    const isWet = (state.roadMu ?? 1) < 0.85 || Boolean(state.isRaining);
    if (isWet) {
      wiperPhase += dt * 4.4;
      const sweep = 0.06 + (0.5 - 0.5 * Math.cos(wiperPhase)) * 1.18;
      for (const wp of wipers) wp.rotation.z = sweep;
    } else if (wipers[0] && wipers[0].rotation.z > 0.065) {
      const parked = Math.max(0.06, wipers[0].rotation.z - dt * 3.0);
      for (const wp of wipers) wp.rotation.z = parked;
    }

    // Nighttime soft dashboard glow & emergency switch strobe
    cabinLight.intensity = state.isDark ? 1.85 : 0.25;
    if (sirenSwitchMats.length > 0) {
      const flash = Math.floor(clockT * 7) % 2 === 0;
      for (let i = 0; i < sirenSwitchMats.length; i++) {
        sirenSwitchMats[i].emissiveIntensity = state.sirenOn
          ? (i % 2 === 0) === flash
            ? 2.2
            : 0.35
          : 0.2;
      }
    }

    // Redraw dynamic instrument cluster & infotainment canvases at ~30 Hz
    uiAccum += dt;
    if (uiAccum >= 1 / 30) {
      uiAccum = 0;
      if (clusterCtx) {
        renderCluster(clusterCtx, 1024, 348, spec, theme, state, clockT);
        clusterTex.needsUpdate = true;
      }
      if (centerCtx) {
        renderCenterScreen(centerCtx, 512, 320, spec, theme, state, clockT);
        centerTex.needsUpdate = true;
      }
    }
  }

  return {
    dashGroup,
    steeringWheel,
    theme,
    update,
  };
}
