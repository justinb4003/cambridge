// Spatial-hashed 2D & 3D collision against Open Cambridge:
// - Buildings (18,234 polygons + rooftop heights)
// - Fences, Guardrails, Walls, Stone Walls, Retaining Walls & Hedges (perimeters)
// - Active rendered Street Trees (solid trunks for vehicles + canopies for drone)
// Supports multi-point oriented vehicle hulls with rotational yaw-torque response & impact jolts.

const SOLID_BLDG = new Set(["BLDG", "OUTBLDG", "MOBILE"]);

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

export function createCityCollision(footprints, perimeters = null, cellSize = 120) {
  const bldgGrid = new Map();
  const segGrid = new Map();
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

  // Resolve 4-corner + center oriented hull against buildings, fences/walls, and tree trunks.
  // Returns updated (x, y, vx, vy, yawRate) plus impact telemetry for suspension jolts & audio!
  function resolveVehicle(x, y, vx, vy, yaw, yawRate, halfLen, halfWidth, massOverInertia = 0.04) {
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    // Forward = (sinY, cosY), Right = (cosY, -sinY)
    const r = Math.max(1.85, halfWidth * 0.72);
    const fwdOff = Math.max(0.5, halfLen - r * 0.75);
    const sideOff = Math.max(0, halfWidth - r * 0.92);

    // 5 hull circles: front-left, front-right, center, rear-left, rear-right
    const hullPts =
      sideOff > 0.25
        ? [
            [fwdOff, -sideOff],
            [fwdOff, sideOff],
            [0, 0],
            [-fwdOff, -sideOff],
            [-fwdOff, sideOff],
          ]
        : [
            [fwdOff, 0],
            [0, 0],
            [-fwdOff, 0],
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

    const applyContact = (cx, cy, dirX, dirY, push, restitution, tangFriction, kind) => {
      nx += dirX * push;
      ny += dirY * push;

      // Lever arm from vehicle center to contact point (rx, ry)
      const rx = cx - nx;
      const ry = cy - ny;
      // Local velocity at contact point including yaw rotation: v_p = v + omega x r
      // In (x=east, y=north) with clockwise positive yawRate: v_rot = (yawRate * ry, -yawRate * rx)
      const vpx = nvx + nYawRate * ry;
      const vpy = nvy - nYawRate * rx;
      const vn = vpx * dirX + vpy * dirY;

      if (vn < 0) {
        const impact = -vn;
        if (impact > maxImpact) {
          maxImpact = impact;
          hitKind = kind;
        }
        // Cross product torque arm: r x n (clockwise positive -> ry * dirX - rx * dirY)
        const rCrossN = ry * dirX - rx * dirY;
        const denom = 1.0 + rCrossN * rCrossN * massOverInertia;
        const impulse = (-(1 + restitution) * vn) / denom;

        nvx += impulse * dirX;
        nvy += impulse * dirY;
        nYawRate += rCrossN * impulse * massOverInertia;

        // Tangential scraping friction
        const tx = -dirY;
        const ty = dirX;
        const vt = nvx * tx + nvy * ty;
        nvx -= vt * (1 - tangFriction) * tx;
        nvy -= vt * (1 - tangFriction) * ty;

        // Feed forward/side impact into suspension jolt
        const impFwd = dirX * sinY + dirY * cosY;
        const impRight = dirX * cosY - dirY * sinY;
        joltPitch += impFwd * Math.min(1.5, impact * 0.045);
        joltRoll += impRight * Math.min(1.5, impact * 0.045);
      }
      hit = true;
    };

    for (let iter = 0; iter < 3; iter++) {
      let pushed = false;

      for (let pi = 0; pi < hullPts.length; pi++) {
        const [lf, lr] = hullPts[pi];
        const cx = nx + sinY * lf + cosY * lr;
        const cy = ny + cosY * lf - sinY * lr;

        // 1. Buildings
        const pb = probeBuilding(cx, cy, r + 1.2, 0);
        if (pb.inside) {
          const d = Math.max(0.01, pb.dist);
          applyContact(cx, cy, (pb.px - cx) / d, (pb.py - cy) / d, pb.dist + r + 0.12, 0.22, 0.84, "building");
          pushed = true;
        } else if (pb.dist < r) {
          const d = Math.max(0.001, pb.dist);
          applyContact(cx, cy, (cx - pb.px) / d, (cy - pb.py) / d, r - pb.dist, 0.2, 0.88, "building");
          pushed = true;
        }

        // 2. Fences, Guardrails, Walls & Hedges
        const segs = segsAround(cx, cy);
        for (let si = 0; si < segs.length; si++) {
          const s = segs[si];
          const pad = r + s.radius;
          if (cx < s.minX - pad || cx > s.maxX + pad || cy < s.minY - pad || cy > s.maxY + pad) {
            continue;
          }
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
            const d = Math.max(0.001, dist);
            // If exactly on segment, push along segment normal away from vehicle center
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
            applyContact(cx, cy, dirX, dirY, pad - dist, s.restitution, s.friction, s.kind.toLowerCase());
            pushed = true;
          }
        }

        // 3. Active Street Tree Trunks
        for (let ti = 0; ti < activeTrees.length; ti++) {
          const tr = activeTrees[ti];
          const minDist = r + tr.trunkR;
          const dx = cx - tr.x;
          const dy = cy - tr.y;
          if (Math.abs(dx) > minDist || Math.abs(dy) > minDist) continue;
          const dist = Math.hypot(dx, dy);
          if (dist < minDist) {
            const d = Math.max(0.001, dist);
            applyContact(cx, cy, dx / d, dy / d, minDist - dist, 0.24, 0.86, "tree");
            pushed = true;
          }
        }
      }

      if (!pushed) break;
    }

    return {
      x: nx,
      y: ny,
      vx: nvx,
      vy: nvy,
      yawRate: Math.max(-4.5, Math.min(4.5, nYawRate)),
      hit,
      hitKind,
      impactSpeed: maxImpact,
      joltPitch,
      joltRoll,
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

    if (nAlt <= radius) {
      if (nvz < -4) {
        impactSpeed = Math.max(impactSpeed, -nvz);
        hit = true;
      }
      nAlt = radius;
      if (nvz < 0) nvz = Math.abs(nvz) > 10 ? -nvz * 0.25 : 0;
      onGround = true;
    }

    // Buildings & Rooftops
    const pRoof = probeBuilding(nx, ny, radius + 1.5, 0);
    if (pRoof.inside && pRoof.roofH > 0) {
      const roofSurface = pRoof.roofH + radius;
      if (prevAlt >= pRoof.roofH + radius * 0.25 && nAlt <= roofSurface) {
        if (nvz < -4) {
          impactSpeed = Math.max(impactSpeed, -nvz);
          hit = true;
        }
        nAlt = roofSurface;
        if (nvz < 0) nvz = Math.abs(nvz) > 12 ? -nvz * 0.25 : 0;
        onRoof = true;
        onGround = true;
      } else if (nAlt < pRoof.roofH + radius * 0.25) {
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
      const h = heights.get(pRoof.hitBuilding) || 0;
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

    // Low-altitude fences & walls
    if (nAlt < 6.0) {
      const segs = segsAround(nx, ny);
      for (let si = 0; si < segs.length; si++) {
        const s = segs[si];
        if (nAlt > s.height + radius * 0.5) continue;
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
      if (nAlt < tr.canopyBaseH && dist < tr.trunkR + radius) {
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
      } else if (nAlt >= tr.canopyBaseH && nAlt <= tr.canopyTopH && dist < tr.canopyR) {
        // Dense foliage slows & gently deflects the drone
        nvx *= 0.92;
        nvy *= 0.92;
        nvz *= 0.94;
      }
    }

    return { x: nx, y: ny, alt: nAlt, vx: nvx, vy: nvy, vz: nvz, hit, onGround, onRoof, impactSpeed };
  }

  function clipCamera(tx, ty, tAlt, cx, cy, cAlt, margin = 2.0) {
    const dx = cx - tx;
    const dy = cy - ty;
    const dAlt = cAlt - tAlt;
    const dist = Math.hypot(dx, dy, dAlt);
    if (dist < 1) return { x: cx, y: cy, alt: cAlt };
    const steps = Math.min(28, Math.max(6, Math.ceil(dist / 3.5)));
    for (let i = 1; i <= steps; i++) {
      const frac = i / steps;
      const sx = tx + dx * frac;
      const sy = ty + dy * frac;
      const sAlt = tAlt + dAlt * frac;
      const p = probeBuilding(sx, sy, margin, sAlt - 0.5);
      if (p.inside || p.dist < margin * 0.6) {
        const safe = Math.max(0.18, (i - 1) / steps);
        return {
          x: tx + dx * safe,
          y: ty + dy * safe,
          alt: Math.max(2.5, tAlt + dAlt * safe),
        };
      }
    }
    return { x: cx, y: cy, alt: Math.max(2.0, cAlt) };
  }

  return {
    setActiveTrees,
    resolveVehicle,
    resolveDrone,
    clipCamera,
    probe: probeBuilding,
    inside: (x, y, alt = 0) => probeBuilding(x, y, 0.5, alt).inside,
  };
}
