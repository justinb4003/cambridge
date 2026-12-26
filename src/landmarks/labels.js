// Toggleable 3D Floating Cambridge Landmark Labels (Education, University & Civic).
// Projects verified real Cambridge building/square coordinates onto crisp screen-space pills
// so players effortlessly learn Harvard, MIT, Lesley, and Cambridge neighborhoods while driving or flying!
import * as T from "three";

export const CAMBRIDGE_LANDMARKS = [
  // --- Harvard University ---
  { id: "widener", name: "Widener Library", sub: "Harvard Yard", cat: "harvard", x: -1188, y: -1646, h: 112 },
  { id: "harvard_sci", name: "Harvard Science Center", sub: "Harvard University", cat: "harvard", x: -989, y: -610, h: 105 },
  { id: "memorial_hall", name: "Memorial Hall · Sanders Theatre", sub: "Harvard University", cat: "harvard", x: -620, y: -912, h: 135 },
  { id: "harvard_art", name: "Harvard Art Museums", sub: "Quincy St", cat: "harvard", x: -661, y: -1146, h: 88 },
  { id: "harvard_law", name: "Harvard Law School", sub: "Mass Ave", cat: "harvard", x: -2143, y: 727, h: 95 },
  { id: "harvard_hks", name: "Harvard Kennedy School", sub: "JFK St", cat: "harvard", x: -2447, y: -2399, h: 90 },
  { id: "radcliffe", name: "Radcliffe Yard", sub: "Harvard Radcliffe Institute", cat: "harvard", x: -3402, y: -738, h: 80 },

  // --- MIT ---
  { id: "mit_dome", name: "MIT Great Dome · Bldg 10", sub: "Killian Court", cat: "mit", x: 5520, y: -7260, h: 148 },
  { id: "mit_stata", name: "MIT Stata Center · CSAIL", sub: "32 Vassar St", cat: "mit", x: 5790, y: -5935, h: 122 },
  { id: "mit_media", name: "MIT Media Lab", sub: "Ames & Amherst", cat: "mit", x: 6616, y: -6514, h: 105 },
  { id: "mit_kresge", name: "MIT Kresge Auditorium", sub: "48 Mass Ave", cat: "mit", x: 5147, y: -7185, h: 85 },
  { id: "mit_sloan", name: "MIT Sloan School", sub: "Main St · Kendall", cat: "mit", x: 7532, y: -5713, h: 112 },

  // --- Lesley University ---
  { id: "lesley_porter", name: "Lesley University · Porter", sub: "1815 Mass Ave", cat: "lesley", x: -1814, y: 3400, h: 92 },
  { id: "lesley_brattle", name: "Lesley University · Brattle", sub: "Everett St", cat: "lesley", x: -1340, y: 790, h: 80 },

  // --- Civic, Public Schools & Squares ---
  { id: "city_hall", name: "Cambridge City Hall", sub: "795 Mass Ave", cat: "civic", x: 1729, y: -4139, h: 110 },
  { id: "cpl", name: "Cambridge Public Library", sub: "449 Broadway", cat: "civic", x: 325, y: -1738, h: 82 },
  { id: "crls", name: "Cambridge Rindge & Latin", sub: "Public High School", cat: "civic", x: 580, y: -1820, h: 88 },
  { id: "mt_auburn", name: "Mount Auburn Hospital", sub: "330 Mt Auburn St", cat: "civic", x: -7483, y: -1137, h: 95 },
  { id: "longfellow", name: "Longfellow Bridge", sub: "Charles River", cat: "square", x: 8654, y: -5825, h: 68 },
  { id: "central_sq", name: "Central Square", sub: "Mass Ave & Prospect", cat: "square", x: 2188, y: -4507, h: 72 },
  { id: "harvard_sq", name: "Harvard Square", sub: "Kiosk Plaza", cat: "square", x: -1873, y: -1612, h: 72 },
  { id: "kendall_sq", name: "Kendall Square", sub: "Main & Broadway", cat: "square", x: 7669, y: -5679, h: 95 },
  { id: "porter_sq", name: "Porter Square", sub: "Mass Ave & Somerville", cat: "square", x: -2094, y: 3998, h: 76 },
  { id: "inman_sq", name: "Inman Square", sub: "Cambridge & Hampshire", cat: "square", x: 3026, y: -1531, h: 72 },
];

const CAT_COLORS = {
  harvard: "#f87171",
  mit: "#38bdf8",
  lesley: "#c084fc",
  civic: "#34d399",
  square: "#fbbf24",
};

const CAT_LABELS = {
  harvard: "HARVARD UNIVERSITY",
  mit: "MIT CAMPUS",
  lesley: "LESLEY UNIVERSITY",
  civic: "CAMBRIDGE CIVIC",
  square: "CAMBRIDGE SQUARE",
};

export function getLandmarkById(id) {
  return CAMBRIDGE_LANDMARKS.find((l) => l.id === id) || null;
}

export function createLandmarkLabels(container, onSelectLandmark = null, getElevation = null) {
  let enabled = true;
  const proj = new T.Vector3();
  const entries = [];

  if (container && typeof document !== "undefined") {
    for (const lm of CAMBRIDGE_LANDMARKS) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "landmark-pin";
      const accentCol = CAT_COLORS[lm.cat] || "#38bdf8";
      const kicker = CAT_LABELS[lm.cat] || "CAMBRIDGE";
      el.innerHTML = `<span class="lm-kicker" style="color:${accentCol}">${kicker}</span><span class="lm-title">${lm.name}</span><span class="lm-rule" style="background:${accentCol}"></span><span class="lm-meta">${lm.sub} · <b class="lm-dist"></b></span>`;
      el.hidden = true;
      if (onSelectLandmark) {
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          onSelectLandmark(lm);
        });
      }
      container.appendChild(el);
      entries.push({ lm, el, distEl: el.querySelector(".lm-dist") });
    }
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    if (!enabled) {
      for (const e of entries) e.el.hidden = true;
    }
    return enabled;
  }

  function toggle() {
    return setEnabled(!enabled);
  }

  function update(camera, playerX, playerY, activeTargetId = null) {
    if (!enabled || !entries.length) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const maxDistFt = 2900;

    // Sort nearest first so closer buildings get priority if two labels overlap on screen
    const visible = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const { lm } = e;
      const dist = Math.hypot(lm.x - playerX, lm.y - playerY);
      if (dist > maxDistFt && lm.id !== activeTargetId) {
        e.el.hidden = true;
        continue;
      }

      const groundH = getElevation ? getElevation(lm.x, lm.y) : 0;
      proj.set(lm.x, groundH + lm.h, -lm.y);
      proj.project(camera);
      // Behind camera or outside viewport
      if (proj.z < -1 || proj.z > 1 || proj.x < -0.96 || proj.x > 0.96 || proj.y < -0.82 || proj.y > 0.88) {
        e.el.hidden = true;
        continue;
      }
      const sx = (proj.x * 0.5 + 0.5) * w;
      const sy = (-proj.y * 0.5 + 0.5) * h;
      visible.push({ e, dist, sx, sy, isTarget: lm.id === activeTargetId });
    }

    visible.sort((a, b) => (a.isTarget === b.isTarget ? a.dist - b.dist : a.isTarget ? -1 : 1));

    const placed = [];
    for (let i = 0; i < visible.length; i++) {
      const v = visible[i];
      // Prevent clutter by skipping labels that overlap a closer one (except active mission target)
      let collides = false;
      if (!v.isTarget) {
        for (let j = 0; j < placed.length; j++) {
          if (Math.abs(v.sx - placed[j][0]) < 195 && Math.abs(v.sy - placed[j][1]) < 62) {
            collides = true;
            break;
          }
        }
      }
      if (collides || placed.length >= 7) {
        v.e.el.hidden = true;
        continue;
      }
      placed.push([v.sx, v.sy]);
      v.e.el.hidden = false;
      v.e.el.classList.toggle("is-target", v.isTarget);
      // True 3D perspective scaling + subtle Zombieland-style spatial tilt angled toward screen center!
      const rawScale = 480 / Math.max(360, v.dist + 220);
      const scale = v.isTarget
        ? Math.max(0.72, Math.min(1.22, rawScale * 1.15))
        : Math.max(0.46, Math.min(1.16, rawScale));
      const opacity = v.isTarget ? 1.0 : Math.max(0.36, Math.min(0.98, 1.18 - v.dist / maxDistFt));
      const screenNormX = (v.sx / Math.max(1, w) - 0.5) * 2; // -1..+1
      const rotY = (-screenNormX * 14).toFixed(1);
      const rotZ = (-screenNormX * 2.4).toFixed(1);
      v.e.el.style.transform = `translate3d(${Math.round(v.sx)}px, ${Math.round(v.sy)}px, 0) translate(-50%, -100%) perspective(480px) rotateX(6deg) rotateY(${rotY}deg) rotateZ(${rotZ}deg) scale(${scale.toFixed(2)})`;
      v.e.el.style.opacity = opacity.toFixed(2);
      v.e.distEl.textContent = v.dist < 1000 ? `${Math.round(v.dist)} FT` : `${(v.dist / 5280).toFixed(2)} MI`;
    }
  }

  return {
    setEnabled,
    toggle,
    isEnabled: () => enabled,
    update,
    landmarks: CAMBRIDGE_LANDMARKS,
  };
}
