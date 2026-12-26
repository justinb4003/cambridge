// Spatial-hashed 2D & 3D collision + Ground Elevation against Open Cambridge:
// - Buildings (18,234 polygons + rooftop heights)
// - Fences, Guardrails, Walls, Stone Walls, Retaining Walls & Hedges (perimeters)
// - Active rendered Street Trees (solid trunks for vehicles + canopies for drone)
// - Mapped Streetlamp Poles (6,117 lights, solid up to 23.5 ft for vehicles & drone)
// - Solid Street Furniture (traffic signals, hydrants, poles, bike racks, trash bins, benches, meters)
// - Water Boundaries (Charles River, Fresh Pond & ponds block wheeled vehicles; drone flies over freely)
// - Real 5-inch Granite Curbs & Surface Elevations (0.00 ft road -> 0.39 ft sidewalk / 0.40 ft island)
// Supports multi-point oriented vehicle hulls with rotational yaw-torque response & impact jolts.

const SOLID_BLDG = new Set(["BLDG", "OUTBLDG", "MOBILE"]);

const FURNITURE_META = {
  signal: { radius: 0.55, height: 18.0, restitution: 0.25, friction: 0.88, kind: "signal" },
  pole: { radius: 0.42, height: 12.0, restitution: 0.24, friction: 0.88, kind: "pole" },
  hydrant: { radius: 0.65, height: 3.0, restitution: 0.26, friction: 0.85, kind: "hydrant" },
  bin: { radius: 0.95, height: 3.6, restitution: 0.18, friction: 0.8, kind: "bin" },
  rack: { radius: 1.05, height: 3.0, restitution: 0.22, friction: 0.84, kind: "rack" },
  bench: { radius: 1.55, height: 3.2, restitution: 0.2, friction: 0.82, kind: "bench" },
  metered: { radius: 0.4, height: 4.5, restitution: 0.24, friction: 0.86, kind: "meter" },
};

function pointInRing10(x10, y10, ring) {
  let odd = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i],
      yi = ring[i + 1],
      xj = ring[j],
      yj = ring[j + 1];
    if (yi > y10 !== yj > y10 && x10 < ((xj - xi) * (y10 - yi)) / (yj - yi) + xi) {
      odd = !odd;
    }
  }
  return odd;
}

function pointInPoly10(x10, y10, poly) {
  if (!poly || !poly.length || !pointInRing10(x10, y10, poly[0])) return false;
  for (let h = 1; h < poly.length; h++) {
    if (pointInRing10(x10, y10, poly[h])) return false;
  }
  return true;
}

function polyBoundsFt(poly) {
  const ring = poly[0];
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    const x = ring[i] * 0.1;
    const y = ring[i + 1] * 0.1;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

function buildingHeight(b) {
  const h1 = Number(b[1]) || 0;
  const h2 = Number(b[6]?.[4]) || 0;
  const h = Math.max(h1, h2);
  if (h > 0.5) return h;
  return b[2] === "BLDG" ? 14 : 0;
}

function perimeterMeta(kind) {
  switch (kind) {
    case "GUARDRAIL":
      return { radius: 0.45, height: 3.0, restitution: 0.25, friction: 0.88, soft: false };
    case "WALL":
    case "STONEWALL":
    case "RETWALL":
      return { radius: 0.65, height: 4.5, restitution: 0.2, friction: 0.82, soft: false };
    case "HEDGE":
      return { radius: 0.9, height: 3.4, restitution: 0.08, friction: 0.62, soft: true };
    case "FENCE":
    default:
      return { radius: 0.3, height: 3.6, restitution: 0.16, friction: 0.85, soft: false };
  }
}

export function createCityCollision(footprints, perimeters = null, extra = null, cellSize = 120) {
  const bldgGrid = new Map();
  const segGrid = new Map();
  const postGrid = new Map(); // Streetlamp poles + solid street furniture
  const waterGrid = new Map(); // Charles River, Fresh Pond & ponds (blocks wheeled vehicles)
  const curbGrid = new Map(); // 9,665 raised 5-inch granite curb lines
  const surfGrid = new Map(); // Raised sidewalk / island / driveway / lawn elevation polygons
  const roadGrid = new Map(); // Asphalt roadway polygons (height 0.00 ft)
  const heights = new WeakMap();
  const maxPad = 24;

  const insertGrid = (grid, x0, y0, x1, y1, item) => {
    const gx0 = Math.floor((x0 - maxPad) / cellSize);
    const gy0 = Math.floor((y0 - maxPad) / cellSize);
    const gx1 = Math.floor((x1 + maxPad) / cellSize);
    const gy1 = Math.floor((y1 + maxPad) / cellSize);
    for (let cx = gx0; cx <= gx1; cx++) {
      for (let cy = gy0; cy <= gy1; cy++) {
        const key = cx + "," + cy;
        let bucket = grid.get(key);
        if (!bucket) {
          bucket = [];
          grid.set(key, bucket);
        }
        bucket.push(item);
      }
    }
  };

  // Index buildings
  for (const f of footprints || []) {
    if (!SOLID_BLDG.has(f[2]) || !f.box) continue;
    const h = buildingHeight(f);
    if (h <= 0.5) continue;
    heights.set(f, h);
    insertGrid(bldgGrid, f.box[0], f.box[1], f.box[2], f.box[3], f);
  }

  // Index fences, guardrails, walls, stone walls, retaining walls & hedges
  if (perimeters) {
    const runs = [...(perimeters.walls || []), ...(perimeters.fences || [])];
    for (let rIdx = 0; rIdx < runs.length; rIdx++) {
      const [, kind, , path] = runs[rIdx];
      if (kind === "PLAZA-STRUCT" || !path || path.length < 4) continue;
      const meta = perimeterMeta(kind);
      for (let k = 2; k < path.length; k += 2) {
        const ax = path[k - 2] * 0.1;
        const ay = path[k - 1] * 0.1;
        const bx = path[k] * 0.1;
        const by = path[k + 1] * 0.1;
        if (Math.hypot(bx - ax, by - ay) < 0.25) continue;
        const seg = {
          ax,
          ay,
          bx,
          by,
          minX: Math.min(ax, bx),
          minY: Math.min(ay, by),
          maxX: Math.max(ax, bx),
          maxY: Math.max(ay, by),
          kind,
          ...meta,
        };
        insertGrid(segGrid, seg.minX, seg.minY, seg.maxX, seg.maxY, seg);
      }
    }
  }

  // Index mapped Cambridge streetlamp poles (`streets.lights`) & solid street furniture (`furniture.json`)
  const insertPost = (x, y, radius, height, restitution, friction, kind) => {
    const post = { x, y, radius, height, restitution, friction, kind };
    insertGrid(postGrid, x - radius, y - radius, x + radius, y + radius, post);
  };

  if (extra?.lights) {
    for (let i = 0; i < extra.lights.length; i++) {
      const pt = extra.lights[i];
      if (!pt || pt.length < 2) continue;
      // Streetlamp granite plinth (0.62 ft) + 23.5 ft steel pole
      insertPost(pt[0] * 0.1, pt[1] * 0.1, 0.65, 23.5, 0.28, 0.88, "lightpole");
    }
  }

  if (extra?.furniture) {
    for (let i = 0; i < extra.furniture.length; i++) {
      const row = extra.furniture[i];
      const meta = row && FURNITURE_META[row[0]];
      if (!meta) continue;
      insertPost(row[1] * 0.1, row[2] * 0.1, meta.radius, meta.height, meta.restitution, meta.friction, meta.kind);
    }
  }

  // Index water polygons (Charles River, Fresh Pond, ponds) so wheeled vehicles stop at seawalls
  if (extra?.water) {
    for (let i = 0; i < extra.water.length; i++) {
      const poly = extra.water[i];
      if (!poly || !poly[0] || poly[0].length < 6) continue;
      const box = polyBoundsFt(poly);
      insertGrid(waterGrid, box[0], box[1], box[2], box[3], { box, poly });
    }
  }

  // Index mapped 5-inch granite curb lines (`streets.curbs`) for curb-edge resistance & bump detection
  if (extra?.curbs) {
    for (let i = 0; i < extra.curbs.length; i++) {
      const line = extra.curbs[i];
      if (!line || line.length < 4) continue;
      for (let k = 2; k < line.length; k += 2) {
        const ax = line[k - 2] * 0.1;
        const ay = line[k - 1] * 0.1;
        const bx = line[k] * 0.1;
        const by = line[k + 1] * 0.1;
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.3) continue;
        const seg = {
          ax,
          ay,
          bx,
          by,
          minX: Math.min(ax, bx),
          minY: Math.min(ay, by),
          maxX: Math.max(ax, bx),
          maxY: Math.max(ay, by),
        };
        insertGrid(curbGrid, seg.minX, seg.minY, seg.maxX, seg.maxY, seg);
      }
    }
  }

  // Index real Open Cambridge surface heights matching `open-cambridge/viewer/ground.js`
  const indexSurfaces = (polys, h, grid) => {
    if (!polys) return;
    for (let i = 0; i < polys.length; i++) {
      const poly = polys[i];
      if (!poly || !poly[0] || poly[0].length < 6) continue;
      const box = polyBoundsFt(poly);
      insertGrid(grid, box[0], box[1], box[2], box[3], { box, poly, h });
    }
  };
  if (extra?.streets) {
    const st = extra.streets;
    indexSurfaces(st.roads, 0, roadGrid);
    indexSurfaces(st.islands, 0.4, surfGrid);
    indexSurfaces(st.walks, 0.39, surfGrid);
    indexSurfaces(st.footpaths, 0.365, surfGrid);
    indexSurfaces(st.parking, 0.34, surfGrid);
    indexSurfaces(st.drives, 0.33, surfGrid);
    indexSurfaces(st.lawns, 0.31, surfGrid);
  }

  // Active visible street trees updated whenever world streams a block (so every visible tree is solid!)
  let activeTrees = [];
  function setActiveTrees(treeList) {
    // Each entry: [x_tenths, y_tenths, canopyRadiusFt]
    activeTrees = (treeList || []).map((p) => {
      const canopy = Math.max(4, p[2] || 11);
      return {
        x: p[0] * 0.1,
        y: p[1] * 0.1,
        trunkR: Math.max(0.55, Math.min(1.25, canopy * 0.065)),
        canopyR: canopy * 0.65,
        canopyBaseH: 9,
        canopyTopH: Math.max(20, canopy * 2.1),
      };
    });
  }

  const bldgsAround = (x, y) =>
    bldgGrid.get(Math.floor(x / cellSize) + "," + Math.floor(y / cellSize)) ?? [];
  const segsAround = (x, y) =>
    segGrid.get(Math.floor(x / cellSize) + "," + Math.floor(y / cellSize)) ?? [];
  const postsAround = (x, y) =>
    postGrid.get(Math.floor(x / cellSize) + "," + Math.floor(y / cellSize)) ?? [];
  const waterAround = (x, y) =>
    waterGrid.get(Math.floor(x / cellSize) + "," + Math.floor(y / cellSize)) ?? [];
  const curbsAround = (x, y) =>
    curbGrid.get(Math.floor(x / cellSize) + "," + Math.floor(y / cellSize)) ?? [];

  let terrain = extra?.terrain || null;
  function setTerrain(t) {
    terrain = t || null;
  }
  function getTerrainElevation(x, y) {
    return terrain && terrain.enabled ? terrain.elevationAt(x, y) : 0;
  }

  // Exact local surface offset in feet matching `open-cambridge/viewer/ground.js`:
  // Road = 0.00, Lawn/Verge = 0.31, Drive = 0.33, Parking = 0.34, Footpath = 0.365, Sidewalk = 0.39, Island = 0.40
  // Non-road ground defaults smoothly to 0.31 ft so driving across grass/parcel seams never triggers fake curb bumps!
  function getSurfaceOffset(x, y) {
    if (!surfGrid.size && !roadGrid.size) return 0;
    const key = Math.floor(x / cellSize) + "," + Math.floor(y / cellSize);
    const x10 = x * 10;
    const y10 = y * 10;
    // Check raised surfaces first (islands & sidewalks sit above road edge overlaps)
    const surfs = surfGrid.get(key);
    let maxH = -1;
    if (surfs) {
      for (let i = 0; i < surfs.length; i++) {
        const s = surfs[i];
        if (s.h <= maxH) continue;
        const b = s.box;
        if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
        if (pointInPoly10(x10, y10, s.poly)) maxH = s.h;
      }
    }
    if (maxH >= 0.36) return maxH; // Sidewalk / island / footpath wins cleanly over road edge
    // Check road asphalt (0.00 ft)
    const roads = roadGrid.get(key);
    if (roads) {
      for (let i = 0; i < roads.length; i++) {
        const rd = roads[i];
        const b = rd.box;
        if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
        if (pointInPoly10(x10, y10, rd.poly)) return 0;
      }
    }
    if (maxH > 0) return maxH;
    // Any non-road open yard/park space stays smoothly at lawn height (0.31 ft) when roads are indexed
    return roadGrid.size ? 0.31 : 0;
  }

  function getGroundHeight(x, y) {
    return getTerrainElevation(x, y) + getSurfaceOffset(x, y);
  }

  function probeWater(x, y, margin) {
    const candidates = waterAround(x, y);
    if (!candidates.length) return null;
    const x10 = x * 10;
    const y10 = y * 10;
    let inside = false;
    let dist = Infinity;
    let px = x;
    let py = y;
    for (let c = 0; c < candidates.length; c++) {
      const { box, poly } = candidates[c];
      if (x < box[0] - margin || x > box[2] + margin || y < box[1] - margin || y > box[3] + margin) continue;
      if (pointInPoly10(x10, y10, poly)) inside = true;
      const ring = poly[0];
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const ax = ring[j] * 0.1;
        const ay = ring[j + 1] * 0.1;
        const ux = ring[i] * 0.1 - ax;
        const uy = ring[i + 1] * 0.1 - ay;
        const len2 = ux * ux + uy * uy || 1;
        const t = Math.min(1, Math.max(0, ((x - ax) * ux + (y - ay) * uy) / len2));
        const ex = ax + t * ux;
        const ey = ay + t * uy;
        const e = Math.hypot(x - ex, y - ey);
        if (e < dist) {
          dist = e;
          px = ex;
          py = ey;
        }
      }
    }
    if (!inside && dist >= margin) return null;
    return { inside, dist, px, py };
  }

  // Soft 5-inch granite curb check for a single wheel crossing a curb line:
  // Returns nearest curb segment normal if within `radius` ft.
  function probeCurb(x, y, radius = 0.85) {
    const curbs = curbsAround(x, y);
    if (!curbs.length) return null;
    let bestD = radius;
    let bestNx = 0;
    let bestNy = 0;
    for (let i = 0; i < curbs.length; i++) {
      const s = curbs[i];
      if (x < s.minX - radius || x > s.maxX + radius || y < s.minY - radius || y > s.maxY + radius) continue;
      const ux = s.bx - s.ax;
      const uy = s.by - s.ay;
      const len2 = ux * ux + uy * uy || 1;
      const t = Math.min(1, Math.max(0, ((x - s.ax) * ux + (y - s.ay) * uy) / len2));
      const ex = s.ax + t * ux;
      const ey = s.ay + t * uy;
      const dx = x - ex;
      const dy = y - ey;
      const d = Math.hypot(dx, dy);
      if (d < bestD && d > 0.001) {
        bestD = d;
        bestNx = dx / d;
        bestNy = dy / d;
      }
    }
    return bestD < radius ? { dist: bestD, nx: bestNx, ny: bestNy } : null;
  }

  function probeBuilding(x, y, margin, minHeight = 0) {
    let dist = Infinity;
    let px = x;
    let py = y;
    let inside = false;
    let roofH = 0;
    let hitBuilding = null;

    const candidates = bldgsAround(x, y);
    for (let c = 0; c < candidates.length; c++) {
      const f = candidates[c];
      const h = heights.get(f);
      if (h <= minHeight) continue;
      const b = f.box;
      if (x < b[0] - margin || x > b[2] + margin || y < b[1] - margin || y > b[3] + margin) {
        continue;
      }

      let fInside = false;
      let fDist = Infinity;
      let fPx = x;
      let fPy = y;

      const polys = f[3];
      for (let pi = 0; pi < polys.length; pi++) {
        const poly = polys[pi];
        let odd = false;
        for (let ri = 0; ri < poly.length; ri++) {
          const r = poly[ri];
          for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
            const ax = r[j] * 0.1;
            const ay = r[j + 1] * 0.1;
            const ux = r[i] * 0.1 - ax;
            const uy = r[i + 1] * 0.1 - ay;

            if ((ay > y) !== (ay + uy > y) && x < ax + (ux * (y - ay)) / uy) {
              odd = !odd;
            }
            const len2 = ux * ux + uy * uy || 1;
            const t = Math.min(1, Math.max(0, ((x - ax) * ux + (y - ay) * uy) / len2));
            const ex = ax + t * ux;
            const ey = ay + t * uy;
            const e = Math.hypot(x - ex, y - ey);
            if (e < fDist) {
              fDist = e;
              fPx = ex;
              fPy = ey;
            }
          }
        }
        if (odd) fInside = true;
      }

      if (fInside) {
        inside = true;
        if (h > roofH) {
          roofH = h;
          hitBuilding = f;
        }
      }
      if (fDist < dist) {
        dist = fDist;
        px = fPx;
        py = fPy;
        if (!inside) hitBuilding = f;
      }
    }

    return { dist, px, py, inside, roofH, hitBuilding };
  }

  // Exact Oriented Bounding Box (OBB) vehicle collision against buildings, walls/fences/guardrails,
  // trees, streetlamp poles, street furniture, and water banks.
  // Uses exact local-frame bumper projection + single-pass impulse resolution for butter-smooth
  // GTA-style wall-sliding (no sticky jitter, no invisible fender bloat, no pinball bouncing).
  function resolveVehicle(x, y, vx, vy, yaw, yawRate, halfLen, halfWidth, massOverInertia = 0.04) {
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    // Vehicle basis: forward = (sinY, cosY), right = (cosY, -sinY)
    // Exact bumper probe points (4 corners + 4 edge midpoints) with tight 0.22 ft skin margin
    const skin = 0.22;
    const fL = Math.max(0.5, halfLen - skin);
    const fW = Math.max(0.5, halfWidth - skin);
    const boundR = Math.hypot(halfLen, halfWidth) + 2.0;

    const probePts = [
      [fL, -fW],
      [fL, fW],
      [-fL, -fW],
      [-fL, fW],
      [fL, 0],
      [-fL, 0],
      [0, -fW],
      [0, fW],
    ];

    let nx = x;
    let ny = y;
    let nvx = vx;
    let nvy = vy;
    let nYawRate = yawRate;
    let hit = false;
    let hitKind = null;
    let maxImpact = 0;
    let joltPitch = 0;
    let joltRoll = 0;
    let sparkX = x;
    let sparkY = y;
    let sparkIntensity = 0;

    // Accumulate best contact per iteration for clean, jitter-free impulse resolution
    const resolveContact = (cx, cy, dirX, dirY, push, restitution, slideKeep, kind, metallic = false) => {
      nx += dirX * push;
      ny += dirY * push;

      const rx = cx - nx;
      const ry = cy - ny;
      const vpx = nvx + nYawRate * ry;
      const vpy = nvy - nYawRate * rx;
      const vn = vpx * dirX + vpy * dirY;

      if (vn < 0) {
        const impact = -vn;
        if (impact > maxImpact) {
          maxImpact = impact;
          hitKind = kind;
          sparkX = cx;
          sparkY = cy;
        }

        // Low-restitution realistic chassis crumple/damping (no rubber-ball rebound!)
        const effRest = impact > 14 ? Math.min(restitution, 0.08) : 0.02;
        const rCrossN = ry * dirX - rx * dirY;
        // Scale angular deflection gently so corner clips align along walls instead of spinning wildly
        const angScale = massOverInertia * 0.48;
        const denom = 1.0 + rCrossN * rCrossN * angScale;
        const impulse = (-(1 + effRest) * vn) / denom;

        nvx += impulse * dirX;
        nvy += impulse * dirY;
        nYawRate += rCrossN * impulse * angScale;

        // Realistic Coulomb wall-scraping friction: tangential scrub proportional to normal impulse
        // (glancing scrapes glide smoothly with sparks; heavy slams scrub speed cleanly without sticky glue!)
        const tx = -dirY;
        const ty = dirX;
        const vt = nvx * tx + nvy * ty;
        const muSlide = Math.max(0.05, (1 - slideKeep) * 2.4);
        const fric = Math.sign(vt) * Math.min(Math.abs(vt), Math.abs(impulse) * muSlide);
        nvx -= fric * tx;
        nvy -= fric * ty;

        // Metallic scraping sparks on hard impacts or high-speed wall/pole grinds
        if (metallic && (impact > 9 || Math.abs(vt) > 16)) {
          sparkIntensity = Math.max(sparkIntensity, Math.min(1, (impact * 0.04 + Math.abs(vt) * 0.018)));
        }

        const impFwd = dirX * sinY + dirY * cosY;
        const impRight = dirX * cosY - dirY * sinY;
        joltPitch += impFwd * Math.min(1.2, impact * 0.036);
        joltRoll += impRight * Math.min(1.2, impact * 0.036);
      }
      hit = true;
    };

    // Exact OBB-vs-Circle test in vehicle local space (zero bloated corner circles!)
    const testCircleAgainstOBB = (ox, oy, obsR, restitution, slideKeep, kind, metallic) => {
      const dx = ox - nx;
      const dy = oy - ny;
      if (Math.abs(dx) > boundR + obsR || Math.abs(dy) > boundR + obsR) return false;
      const lf = dx * sinY + dy * cosY;
      const lr = dx * cosY - dy * sinY;
      const cf = Math.max(-halfLen, Math.min(halfLen, lf));
      const cr = Math.max(-halfWidth, Math.min(halfWidth, lr));
      const df = lf - cf;
      const dr = lr - cr;
      const dist = Math.hypot(df, dr);
      if (dist >= obsR) return false;

      // Normal pointing FROM obstacle TO vehicle
      let nLocalF, nLocalR, pen;
      if (dist > 0.001) {
        nLocalF = -df / dist;
        nLocalR = -dr / dist;
        pen = obsR - dist;
      } else {
        // Obstacle center inside OBB: push out along shortest axis
        const penF = halfLen - Math.abs(lf);
        const penR = halfWidth - Math.abs(lr);
        if (penR <= penF) {
          nLocalF = 0;
          nLocalR = lr >= 0 ? -1 : 1;
          pen = penR + obsR;
        } else {
          nLocalF = lf >= 0 ? -1 : 1;
          nLocalR = 0;
          pen = penF + obsR;
        }
      }
      const dirX = nLocalF * sinY + nLocalR * cosY;
      const dirY = nLocalF * cosY - nLocalR * sinY;
      const cx = nx + cf * sinY + cr * cosY;
      const cy = ny + cf * cosY - cr * sinY;
      resolveContact(cx, cy, dirX, dirY, pen, restitution, slideKeep, kind, metallic);
      return true;
    };

    for (let iter = 0; iter < 3; iter++) {
      let pushed = false;

      // 1. Exact OBB vs Street Tree Trunks
      for (let ti = 0; ti < activeTrees.length; ti++) {
        const tr = activeTrees[ti];
        if (testCircleAgainstOBB(tr.x, tr.y, tr.trunkR, 0.09, 0.9, "tree", false)) pushed = true;
      }

      // 2. Exact OBB vs Streetlamp Poles & Solid Street Furniture (signals, hydrants, racks, bins, benches, meters)
      const posts = postsAround(nx, ny);
      for (let qi = 0; qi < posts.length; qi++) {
        const po = posts[qi];
        if (testCircleAgainstOBB(po.x, po.y, po.radius, 0.08, 0.93, po.kind, true)) pushed = true;
      }

      // 3. Exact 8-point Perimeter Probes vs Buildings, Fences/Walls/Guardrails & Water Banks
      // Find the deepest contact per obstacle category so two corners on the same wall never double-bounce!
      let bestBldg = null;
      let bestSeg = null;
      let bestWater = null;

      for (let pi = 0; pi < probePts.length; pi++) {
        const [lf, lr] = probePts[pi];
        const cx = nx + sinY * lf + cosY * lr;
        const cy = ny + cosY * lf - sinY * lr;

        // Buildings
        const pb = probeBuilding(cx, cy, skin + 0.6, 0);
        if (pb.inside) {
          const d = Math.max(0.01, pb.dist);
          const pen = pb.dist + skin;
          if (!bestBldg || pen > bestBldg.pen) {
            bestBldg = { cx, cy, dirX: (pb.px - cx) / d, dirY: (pb.py - cy) / d, pen };
          }
        } else if (pb.dist < skin) {
          const d = Math.max(0.001, pb.dist);
          const pen = skin - pb.dist;
          if (!bestBldg || pen > bestBldg.pen) {
            bestBldg = { cx, cy, dirX: (cx - pb.px) / d, dirY: (cy - pb.py) / d, pen };
          }
        }

        // Fences, Guardrails, Walls & Hedges
        const segs = segsAround(cx, cy);
        for (let si = 0; si < segs.length; si++) {
          const s = segs[si];
          const pad = skin + s.radius;
          if (cx < s.minX - pad || cx > s.maxX + pad || cy < s.minY - pad || cy > s.maxY + pad) continue;
          const ux = s.bx - s.ax;
          const uy = s.by - s.ay;
          const len2 = ux * ux + uy * uy || 1;
          const t = Math.min(1, Math.max(0, ((cx - s.ax) * ux + (cy - s.ay) * uy) / len2));
          const ex = s.ax + t * ux;
          const ey = s.ay + t * uy;
          const dx = cx - ex;
          const dy = cy - ey;
          const dist = Math.hypot(dx, dy);
          if (dist < pad) {
            const pen = pad - dist;
            if (!bestSeg || pen > bestSeg.pen) {
              const d = Math.max(0.001, dist);
              let dirX = dx / d;
              let dirY = dy / d;
              if (dist < 0.01) {
                const len = Math.sqrt(len2);
                dirX = -uy / len;
                dirY = ux / len;
                if ((nx - ex) * dirX + (ny - ey) * dirY < 0) {
                  dirX = -dirX;
                  dirY = -dirY;
                }
              }
              bestSeg = {
                cx,
                cy,
                dirX,
                dirY,
                pen,
                rest: Math.min(0.09, s.restitution * 0.45),
                slide: s.soft ? 0.78 : 0.94,
                kind: s.kind.toLowerCase(),
                metallic: s.kind === "GUARDRAIL" || s.kind === "FENCE",
              };
            }
          }
        }

        // Water banks
        const pw = probeWater(cx, cy, skin + 0.3);
        if (pw) {
          if (pw.inside) {
            const d = Math.max(0.01, pw.dist);
            const pen = pw.dist + skin;
            if (!bestWater || pen > bestWater.pen) {
              bestWater = { cx, cy, dirX: (pw.px - cx) / d, dirY: (pw.py - cy) / d, pen };
            }
          } else if (pw.dist < skin) {
            const d = Math.max(0.001, pw.dist);
            const pen = skin - pw.dist;
            if (!bestWater || pen > bestWater.pen) {
              bestWater = { cx, cy, dirX: (cx - pw.px) / d, dirY: (cy - pw.py) / d, pen };
            }
          }
        }
      }

      if (bestBldg) {
        resolveContact(bestBldg.cx, bestBldg.cy, bestBldg.dirX, bestBldg.dirY, bestBldg.pen, 0.07, 0.94, "building", true);
        pushed = true;
      }
      if (bestSeg) {
        resolveContact(
          bestSeg.cx,
          bestSeg.cy,
          bestSeg.dirX,
          bestSeg.dirY,
          bestSeg.pen,
          bestSeg.rest,
          bestSeg.slide,
          bestSeg.kind,
          bestSeg.metallic,
        );
        pushed = true;
      }
      if (bestWater) {
        resolveContact(bestWater.cx, bestWater.cy, bestWater.dirX, bestWater.dirY, bestWater.pen, 0.06, 0.85, "water", false);
        pushed = true;
      }

      if (!pushed) break;
    }

    return {
      x: nx,
      y: ny,
      vx: nvx,
      vy: nvy,
      yawRate: Math.max(-2.6, Math.min(2.6, nYawRate)),
      hit,
      hitKind,
      impactSpeed: maxImpact,
      joltPitch,
      joltRoll,
      sparkX,
      sparkY,
      sparkIntensity,
    };
  }

  // Full 3D collision for quadcopter / FPV drone: ground, buildings & roofs, fences, and tree trunks/canopies.
  function resolveDrone(prevX, prevY, prevAlt, x, y, alt, vx, vy, vz, radius = 1.5) {
    let nx = x;
    let ny = y;
    let nAlt = alt;
    let nvx = vx;
    let nvy = vy;
    let nvz = vz;
    let hit = false;
    let onGround = false;
    let onRoof = false;
    let impactSpeed = 0;

    const groundBase = getGroundHeight(nx, ny);
    const elev = getTerrainElevation(nx, ny);
    const minAlt = groundBase + radius;
    if (nAlt <= minAlt) {
      if (nvz < -4) {
        impactSpeed = Math.max(impactSpeed, -nvz);
        hit = true;
      }
      nAlt = minAlt;
      if (nvz < 0) nvz = Math.abs(nvz) > 10 ? -nvz * 0.25 : 0;
      onGround = true;
    }

    // Buildings & Rooftops (elevated cleanly onto measured Cambridge terrain!)
    const pRoof = probeBuilding(nx, ny, radius + 1.5, 0);
    if (pRoof.inside && pRoof.roofH > 0) {
      const roofWorldH = elev + pRoof.roofH;
      const roofSurface = roofWorldH + radius;
      if (prevAlt >= roofWorldH + radius * 0.25 && nAlt <= roofSurface) {
        if (nvz < -4) {
          impactSpeed = Math.max(impactSpeed, -nvz);
          hit = true;
        }
        nAlt = roofSurface;
        if (nvz < 0) nvz = Math.abs(nvz) > 12 ? -nvz * 0.25 : 0;
        onRoof = true;
        onGround = true;
      } else if (nAlt < roofWorldH + radius * 0.25) {
        const d = Math.max(0.01, pRoof.dist);
        const dirX = (pRoof.px - nx) / d;
        const dirY = (pRoof.py - ny) / d;
        nx += dirX * (pRoof.dist + radius + 0.2);
        ny += dirY * (pRoof.dist + radius + 0.2);
        const vn = nvx * dirX + nvy * dirY;
        if (vn < 0) {
          impactSpeed = Math.max(impactSpeed, -vn);
          nvx -= 1.35 * vn * dirX;
          nvy -= 1.35 * vn * dirY;
        }
        hit = true;
      }
    } else if (pRoof.dist < radius && pRoof.hitBuilding) {
      const h = elev + (heights.get(pRoof.hitBuilding) || 0);
      if (nAlt < h + radius * 0.35) {
        const d = Math.max(0.001, pRoof.dist);
        const dirX = (nx - pRoof.px) / d;
        const dirY = (ny - pRoof.py) / d;
        nx += dirX * (radius - pRoof.dist);
        ny += dirY * (radius - pRoof.dist);
        const vn = nvx * dirX + nvy * dirY;
        if (vn < 0) {
          impactSpeed = Math.max(impactSpeed, -vn);
          nvx -= 1.35 * vn * dirX;
          nvy -= 1.35 * vn * dirY;
        }
        hit = true;
      }
    }

    const agl = nAlt - elev;

    // Low-altitude fences & walls
    if (agl < 6.0) {
      const segs = segsAround(nx, ny);
      for (let si = 0; si < segs.length; si++) {
        const s = segs[si];
        if (agl > s.height + radius * 0.5) continue;
        const pad = radius + s.radius;
        if (nx < s.minX - pad || nx > s.maxX + pad || ny < s.minY - pad || ny > s.maxY + pad) continue;
        const ux = s.bx - s.ax;
        const uy = s.by - s.ay;
        const len2 = ux * ux + uy * uy || 1;
        const t = Math.min(1, Math.max(0, ((nx - s.ax) * ux + (ny - s.ay) * uy) / len2));
        const dx = nx - (s.ax + t * ux);
        const dy = ny - (s.ay + t * uy);
        const dist = Math.hypot(dx, dy);
        if (dist < pad) {
          const d = Math.max(0.001, dist);
          const dirX = dx / d;
          const dirY = dy / d;
          nx += dirX * (pad - dist);
          ny += dirY * (pad - dist);
          const vn = nvx * dirX + nvy * dirY;
          if (vn < 0) {
            impactSpeed = Math.max(impactSpeed, -vn);
            nvx -= 1.25 * vn * dirX;
            nvy -= 1.25 * vn * dirY;
          }
          hit = true;
        }
      }
    }

    // Street trees: solid trunk below canopy, leafy drag/bounce inside canopy
    for (let ti = 0; ti < activeTrees.length; ti++) {
      const tr = activeTrees[ti];
      const dx = nx - tr.x;
      const dy = ny - tr.y;
      if (Math.abs(dx) > tr.canopyR + radius || Math.abs(dy) > tr.canopyR + radius) continue;
      const dist = Math.hypot(dx, dy);
      if (agl < tr.canopyBaseH && dist < tr.trunkR + radius) {
        const d = Math.max(0.001, dist);
        nx += (dx / d) * (tr.trunkR + radius - dist);
        ny += (dy / d) * (tr.trunkR + radius - dist);
        const vn = nvx * (dx / d) + nvy * (dy / d);
        if (vn < 0) {
          impactSpeed = Math.max(impactSpeed, -vn);
          nvx -= 1.3 * vn * (dx / d);
          nvy -= 1.3 * vn * (dy / d);
        }
        hit = true;
      } else if (agl >= tr.canopyBaseH && agl <= tr.canopyTopH && dist < tr.canopyR) {
        // Dense foliage slows & gently deflects the drone
        nvx *= 0.92;
        nvy *= 0.92;
        nvz *= 0.94;
      }
    }

    // Streetlamp poles & tall street furniture (drone collides with light poles up to 23.5 ft!)
    if (agl < 25.0) {
      const posts = postsAround(nx, ny);
      for (let qi = 0; qi < posts.length; qi++) {
        const po = posts[qi];
        if (agl > po.height + radius * 0.5) continue;
        const minDist = radius + po.radius;
        const dx = nx - po.x;
        const dy = ny - po.y;
        if (Math.abs(dx) > minDist || Math.abs(dy) > minDist) continue;
        const dist = Math.hypot(dx, dy);
        if (dist < minDist) {
          const d = Math.max(0.001, dist);
          nx += (dx / d) * (minDist - dist);
          ny += (dy / d) * (minDist - dist);
          const vn = nvx * (dx / d) + nvy * (dy / d);
          if (vn < 0) {
            impactSpeed = Math.max(impactSpeed, -vn);
            nvx -= 1.3 * vn * (dx / d);
            nvy -= 1.3 * vn * (dy / d);
          }
          hit = true;
        }
      }
    }

    return { x: nx, y: ny, alt: nAlt, vx: nvx, vy: nvy, vz: nvz, hit, onGround, onRoof, impactSpeed };
  }

  function clipCamera(tx, ty, tAlt, cx, cy, cAlt, margin = 2.0) {
    const dx = cx - tx;
    const dy = cy - ty;
    const dAlt = cAlt - tAlt;
    const dist = Math.hypot(dx, dy, dAlt);
    if (dist < 1) return { x: cx, y: cy, alt: Math.max(getGroundHeight(cx, cy) + 2.0, cAlt) };
    const steps = Math.min(28, Math.max(6, Math.ceil(dist / 3.5)));
    for (let i = 1; i <= steps; i++) {
      const frac = i / steps;
      const sx = tx + dx * frac;
      const sy = ty + dy * frac;
      const sAlt = tAlt + dAlt * frac;
      const p = probeBuilding(sx, sy, margin, sAlt - getTerrainElevation(sx, sy) - 0.5);
      if (p.inside || p.dist < margin * 0.6) {
        const safe = Math.max(0.18, (i - 1) / steps);
        const rx = tx + dx * safe;
        const ry = ty + dy * safe;
        return {
          x: rx,
          y: ry,
          alt: Math.max(getGroundHeight(rx, ry) + 2.5, tAlt + dAlt * safe),
        };
      }
    }
    return { x: cx, y: cy, alt: Math.max(getGroundHeight(cx, cy) + 2.0, cAlt) };
  }

  return {
    setTerrain,
    setActiveTrees,
    resolveVehicle,
    resolveDrone,
    clipCamera,
    getTerrainElevation,
    getSurfaceOffset,
    getGroundHeight,
    probeCurb,
    probe: probeBuilding,
    inside: (x, y, alt = 0) => probeBuilding(x, y, 0.5, alt).inside,
  };
}
