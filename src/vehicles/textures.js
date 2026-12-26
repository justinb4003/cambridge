// 100% Original Procedural Canvas PBR Textures & Sprites for Vehicles (MIT License).
// Generates tire tread + bump maps, Massachusetts license plates, soft contact shadows,
// headlight road-wash cones, additive light flare halos, EMS Ambulance & Fire Truck liveries.
import * as T from "three";

const hasDOM = typeof document !== "undefined";

function makeCanvas(w, h, draw) {
  if (!hasDOM) return null;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d"), w, h);
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeMaskTexture(size, alphaFn) {
  const data = new Uint8Array(size * size * 4).fill(255);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / (size / 2) - 1;
    const y = (Math.floor(i / size) + 0.5) / (size / 2) - 1;
    data[4 * i + 3] = Math.round(255 * Math.min(1, Math.max(0, alphaFn(x, y))));
  }
  const tex = new T.DataTexture(data, size, size);
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

let sharedTreadMat = null;
export function getTireTreadMaterial() {
  if (sharedTreadMat) return sharedTreadMat;
  const map = makeCanvas(512, 128, (c, w, h) => {
    c.fillStyle = "#1f2228";
    c.fillRect(0, 0, w, h);
    // Longitudinal rain grooves
    for (const y of [22, 46, 82, 106]) {
      c.fillStyle = "#0b0c0f";
      c.fillRect(0, y, w, 5);
      c.fillStyle = "#2d3139";
      c.fillRect(0, y - 1, w, 1);
    }
    // Diagonal sipes
    c.strokeStyle = "#0d0f13";
    c.lineWidth = 3;
    for (let x = 0; x < w + 24; x += 14) {
      c.beginPath();
      c.moveTo(x, 12);
      c.lineTo(x + 9, 54);
      c.lineTo(x + 4, 74);
      c.lineTo(x + 12, 116);
      c.stroke();
    }
  });
  if (map) {
    map.wrapS = T.RepeatWrapping;
    map.wrapT = T.ClampToEdgeWrapping;
  }
  sharedTreadMat = new T.MeshStandardMaterial({
    color: map ? 0xffffff : 0x1d2026,
    map: map || null,
    bumpMap: map || null,
    bumpScale: 0.04,
    roughness: 0.84,
    metalness: 0.06,
  });
  return sharedTreadMat;
}

let sharedShadowTex = null;
export function createContactShadow(width, length) {
  if (!sharedShadowTex) {
    sharedShadowTex = makeMaskTexture(128, (u, v) => {
      const box = 0.78 * Math.exp(-(Math.pow(u / 0.72, 6) + Math.pow(v / 0.78, 6)));
      const soft = 0.28 * Math.exp(-(u * u * 1.4 + v * v * 1.3));
      return box + soft;
    });
    sharedShadowTex.userData.shared = true;
  }
  const mat = new T.MeshBasicMaterial({
    map: sharedShadowTex,
    color: 0x05080f,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(width * 1.38, length * 1.18), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.06;
  mesh.renderOrder = 2;
  return mesh;
}

let sharedWashTex = null;
export function createHeadlightWash(width, frontZ) {
  if (!sharedWashTex) {
    sharedWashTex = makeMaskTexture(128, (u, v) => {
      // Cone fanning forward (v from -1 to +1)
      const spread = 0.42 + (v + 1) * 0.28;
      const radial = Math.exp(-Math.pow(u / spread, 2) * 2.2);
      const lengthFade = Math.max(0, 1 - Math.pow((v + 0.15) * 0.9, 2));
      return radial * lengthFade * 0.85;
    });
    sharedWashTex.userData.shared = true;
  }
  const mat = new T.MeshBasicMaterial({
    map: sharedWashTex,
    color: 0xfff3d4,
    transparent: true,
    opacity: 0.2,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(width * 2.5, 24), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0.09, frontZ - 12.2);
  mesh.renderOrder = 3;
  return { mesh, mat };
}

let sharedFlareTex = null;
export function createLightHaloSprite(hexColor, scaleX = 2.4, scaleY = 1.6) {
  if (!sharedFlareTex) {
    sharedFlareTex = makeMaskTexture(128, (x, y) => {
      const d = Math.hypot(x, y);
      return 0.85 * Math.exp(-13 * d) + 0.24 * Math.exp(-3.8 * d) + 0.26 * Math.exp(-36 * Math.abs(y) - 3.2 * Math.abs(x));
    });
    sharedFlareTex.userData.shared = true;
  }
  const mat = new T.SpriteMaterial({
    color: hexColor,
    map: sharedFlareTex,
    blending: T.AdditiveBlending,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const sprite = new T.Sprite(mat);
  sprite.scale.set(scaleX, scaleY, 1);
  sprite.renderOrder = 5;
  return { sprite, mat };
}

export function createPlateMaterial(text = "MA 617") {
  const map = makeCanvas(256, 96, (c, w, h) => {
    c.fillStyle = "#f7f5ec";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#26466d";
    c.lineWidth = 6;
    c.strokeRect(3, 3, w - 6, h - 6);
    c.fillStyle = "#1d4ed8";
    c.font = "italic bold 19px Georgia, serif";
    c.textAlign = "center";
    c.fillText("Massachusetts", w / 2, 24);
    c.fillStyle = "#b91c1c";
    c.font = "bold 48px monospace";
    c.fillText(text, w / 2, 68);
    c.fillStyle = "#1e3a8a";
    c.font = "bold 11px sans-serif";
    c.fillText("CAMBRIDGE", w / 2, 86);
  });
  return new T.MeshStandardMaterial({
    color: map ? 0xffffff : 0xf5f5f5,
    map: map || null,
    roughness: 0.4,
    metalness: 0.1,
  });
}

export function createAmbulanceSideMaterial() {
  const map = makeCanvas(512, 256, (c, w, h) => {
    c.fillStyle = "#f8fafc";
    c.fillRect(0, 0, w, h);
    // High-vis EMS red & dark-navy reflective stripes
    c.fillStyle = "#dc2626";
    c.fillRect(0, 146, w, 46);
    c.fillStyle = "#fbbf24";
    c.fillRect(0, 140, w, 6);
    c.fillRect(0, 192, w, 6);
    c.fillStyle = "#dc2626";
    c.fillRect(0, 14, w, 14);
    // Subtle aluminum panel seams
    c.strokeStyle = "#cbd5e1";
    c.lineWidth = 2;
    for (const sx of [110, 260, 410]) {
      c.beginPath();
      c.moveTo(sx, 28);
      c.lineTo(sx, 240);
      c.stroke();
    }
    // Star of Life emblem
    c.save();
    c.translate(390, 88);
    c.strokeStyle = "#1d4ed8";
    c.lineWidth = 14;
    for (let a = 0; a < 3; a++) {
      c.save();
      c.rotate((a * Math.PI) / 3);
      c.beginPath();
      c.moveTo(0, -34);
      c.lineTo(0, 34);
      c.stroke();
      c.restore();
    }
    c.fillStyle = "#ffffff";
    c.fillRect(-3, -24, 6, 48);
    c.restore();
    // Crisp lettering
    c.fillStyle = "#1e3a8a";
    c.font = "900 32px sans-serif";
    c.fillText("CAMBRIDGE EMS", 24, 84);
    c.fillStyle = "#dc2626";
    c.font = "800 22px sans-serif";
    c.fillText("AMBULANCE · MEDIC 1", 24, 118);
    // Recessed side compartment handle
    c.fillStyle = "#334155";
    c.fillRect(54, 210, 22, 8);
    c.fillRect(175, 210, 22, 8);
  });
  return new T.MeshPhysicalMaterial({
    color: map ? 0xffffff : 0xf8fafc,
    map: map || null,
    roughness: 0.26,
    metalness: 0.14,
    clearcoat: 0.7,
    clearcoatRoughness: 0.12,
  });
}

export function createFirePumpPanelMaterial() {
  const map = makeCanvas(256, 256, (c, w, h) => {
    // Brushed stainless steel background
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#cbd5e1");
    g.addColorStop(0.5, "#94a3b8");
    g.addColorStop(1, "#cbd5e1");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#475569";
    c.lineWidth = 6;
    c.strokeRect(4, 4, w - 8, h - 8);

    // Top row of pressure gauges
    for (let i = 0; i < 5; i++) {
      const gx = 32 + i * 48;
      c.fillStyle = "#0f172a";
      c.beginPath();
      c.arc(gx, 46, 16, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#f8fafc";
      c.beginPath();
      c.arc(gx, 46, 12, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "#dc2626";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(gx, 46);
      c.lineTo(gx + 6, 39);
      c.stroke();
    }

    // Color-coded valve levers
    const cols = ["#dc2626", "#2563eb", "#facc15", "#16a34a", "#f97316"];
    for (let i = 0; i < 5; i++) {
      c.fillStyle = "#1e293b";
      c.fillRect(26 + i * 48, 86, 12, 42);
      c.fillStyle = cols[i];
      c.fillRect(20 + i * 48, 98 + (i % 2) * 14, 24, 10);
    }

    // Main brass/chrome intake ports
    for (const px of [72, 184]) {
      c.fillStyle = "#334155";
      c.beginPath();
      c.arc(px, 192, 34, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "#e2e8f0";
      c.lineWidth = 6;
      c.stroke();
      c.fillStyle = "#b45309";
      c.beginPath();
      c.arc(px, 192, 18, 0, Math.PI * 2);
      c.fill();
    }
  });
  return new T.MeshStandardMaterial({
    color: map ? 0xffffff : 0x94a3b8,
    map: map || null,
    roughness: 0.3,
    metalness: 0.78,
  });
}

export function createFireBodySideMaterial() {
  const map = makeCanvas(512, 256, (c, w, h) => {
    c.fillStyle = "#c81e1e";
    c.fillRect(0, 0, w, h);
    // Reflective white & gold Cambridge Fire stripe
    c.fillStyle = "#facc15";
    c.fillRect(0, 142, w, 6);
    c.fillStyle = "#f8fafc";
    c.fillRect(0, 148, w, 28);
    c.fillStyle = "#facc15";
    c.fillRect(0, 176, w, 6);
    // Roll-up aluminum compartment doors
    for (const x of [36, 190, 355]) {
      c.fillStyle = "#cbd5e1";
      c.fillRect(x, 38, 122, 185);
      c.strokeStyle = "#64748b";
      c.lineWidth = 2;
      for (let y = 46; y < 220; y += 11) {
        c.beginPath();
        c.moveTo(x + 2, y);
        c.lineTo(x + 120, y);
        c.stroke();
      }
      c.strokeStyle = "#334155";
      c.lineWidth = 4;
      c.strokeRect(x, 38, 122, 185);
    }
    // Gold lettering band
    c.fillStyle = "#fde047";
    c.font = "900 22px sans-serif";
    c.fillText("CAMBRIDGE FIRE DEPT · ENGINE 1", 28, 26);
  });
  return new T.MeshPhysicalMaterial({
    color: map ? 0xffffff : 0xc81e1e,
    map: map || null,
    roughness: 0.25,
    metalness: 0.22,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
  });
}

export function createCargoBoxMaterial() {
  const map = makeCanvas(512, 256, (c, w, h) => {
    c.fillStyle = "#e6e9ef";
    c.fillRect(0, 0, w, h);
    // Corrugated vertical panels
    for (let x = 0; x < w; x += 24) {
      c.fillStyle = "rgba(15,23,42,0.05)";
      c.fillRect(x, 0, 10, h);
      c.fillStyle = "rgba(255,255,255,0.45)";
      c.fillRect(x + 10, 0, 3, h);
    }
    // Bold modern freight graphic stripe
    c.fillStyle = "#4f46e5";
    c.fillRect(0, 120, w, 34);
    c.fillStyle = "#06b6d4";
    c.fillRect(0, 154, w, 10);
    c.fillStyle = "#ffffff";
    c.font = "800 24px sans-serif";
    c.fillText("CHARLES RIVER FREIGHT", 28, 145);
    // Aluminum frame border
    c.strokeStyle = "#94a3b8";
    c.lineWidth = 10;
    c.strokeRect(5, 5, w - 10, h - 10);
  });
  return new T.MeshStandardMaterial({
    color: map ? 0xffffff : 0xe2e8f0,
    map: map || null,
    roughness: 0.42,
    metalness: 0.3,
  });
}
