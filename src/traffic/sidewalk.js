// Exact Cambridge GIS Sidewalk, Footpath & Crosswalk Spatial Navigator (MIT License).
// Uses real City of Cambridge sidewalk polygons (`streets.walks`, `streets.footpaths`),
// asphalt roadway polygons (`streets.roads`), and painted road markings (`streets.markings`)
// so pedestrians stay strictly on sidewalks/footpaths and cross streets cleanly at crosswalks.

const CELL_FT = 120;

function cellKey(cx, cy) {
  return `${cx},${cy}`;
}

function ringBounds(ring) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    const x = ring[i] * 0.1;
    const y = ring[i + 1] * 0.1;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

// Even-odd ray cast in tenths-of-a-foot integer space (matches Open Cambridge GIS encoding)
function pointInRing10(x10, y10, ring) {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = ring[i],
      yi = ring[i + 1];
    const xj = ring[j],
      yj = ring[j + 1];
    if (yi > y10 !== yj > y10 && x10 < ((xj - xi) * (y10 - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInPoly10(x10, y10, poly) {
  if (!poly || !poly.length) return false;
  if (!pointInRing10(x10, y10, poly[0])) return false;
  for (let h = 1; h < poly.length; h++) {
    if (pointInRing10(x10, y10, poly[h])) return false;
  }
  return true;
}

function indexPolygons(polys) {
  const grid = new Map();
  if (!polys || !polys.length) return grid;
  for (let p = 0; p < polys.length; p++) {
    const poly = polys[p];
    if (!poly || !poly[0] || poly[0].length < 6) continue;
    const box = ringBounds(poly[0]);
    const entry = { box, poly };
    const cx0 = Math.floor(box[0] / CELL_FT);
    const cy0 = Math.floor(box[1] / CELL_FT);
    const cx1 = Math.floor(box[2] / CELL_FT);
    const cy1 = Math.floor(box[3] / CELL_FT);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const k = cellKey(cx, cy);
        let bucket = grid.get(k);
        if (!bucket) {
          bucket = [];
          grid.set(k, bucket);
        }
        bucket.push(entry);
      }
    }
  }
  return grid;
}

function queryGrid(grid, x, y) {
  const bucket = grid.get(cellKey(Math.floor(x / CELL_FT), Math.floor(y / CELL_FT)));
  if (!bucket) return false;
  const x10 = x * 10;
  const y10 = y * 10;
  for (let i = 0; i < bucket.length; i++) {
    const { box, poly } = bucket[i];
    if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
    if (pointInPoly10(x10, y10, poly)) return true;
  }
  return false;
}

// Index crosswalk-sized pavement markings (zebra bars & crossing stripes) so we prefer real crosswalks
function indexCrosswalkMarkings(markings) {
  const grid = new Map();
  if (!markings || !markings.length) return grid;
  for (let i = 0; i < markings.length; i++) {
    const poly = markings[i];
    if (!poly || !poly[0] || poly[0].length < 6) continue;
    const box = ringBounds(poly[0]);
    const w = box[2] - box[0];
    const h = box[3] - box[1];
    const maxDim = Math.max(w, h);
    const minDim = Math.min(w, h);
    // Crosswalk bars & crosswalk borders typically span 6..26 ft across & 1..16 ft wide
    if (maxDim < 5 || maxDim > 30 || minDim > 18) continue;
    const mx = (box[0] + box[2]) * 0.5;
    const my = (box[1] + box[3]) * 0.5;
    const k = cellKey(Math.floor(mx / CELL_FT), Math.floor(my / CELL_FT));
    let bucket = grid.get(k);
    if (!bucket) {
      bucket = [];
      grid.set(k, bucket);
    }
    bucket.push([mx, my]);
  }
  return grid;
}

export function createPedestrianSpace(streets, collision) {
  const walkPolys = [...(streets.walks || []), ...(streets.footpaths || [])];
  const walkGrid = indexPolygons(walkPolys);
  const roadGrid = indexPolygons(streets.roads || []);
  const markingGrid = indexCrosswalkMarkings(streets.markings || []);

  function isOnRoad(x, y) {
    return queryGrid(roadGrid, x, y);
  }

  function isOnSidewalk(x, y) {
    if (!queryGrid(walkGrid, x, y)) return false;
    if (queryGrid(roadGrid, x, y)) return false;
    if (collision && collision.inside(x, y, 0)) return false;
    return true;
  }

  function hasCrosswalkMarkingNear(x, y, radiusFt = 22) {
    const r2 = radiusFt * radiusFt;
    const cx = Math.floor(x / CELL_FT);
    const cy = Math.floor(y / CELL_FT);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = markingGrid.get(cellKey(cx + dx, cy + dy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const ex = bucket[i][0] - x;
          const ey = bucket[i][1] - y;
          if (ex * ex + ey * ey <= r2) return true;
        }
      }
    }
    return false;
  }

  // Scans laterally from street centerline (cx, cy) along `side` (+1 right, -1 left)
  // to locate the exact center of the real GIS sidewalk polygon (avoiding asphalt & walls).
  function findSidewalkOffset(cx, cy, heading, side, preferredAbs = null, maxDelta = null) {
    const rx = Math.cos(heading) * side;
    const ry = -Math.sin(heading) * side;

    const dMin = preferredAbs != null && maxDelta != null ? Math.max(7, preferredAbs - maxDelta) : 8;
    const dMax = preferredAbs != null && maxDelta != null ? Math.min(54, preferredAbs + maxDelta) : 52;

    const spans = [];
    let spanStart = null;
    for (let d = dMin; d <= dMax; d += 1.5) {
      const ok = isOnSidewalk(cx + rx * d, cy + ry * d);
      if (ok && spanStart == null) {
        spanStart = d;
      } else if (!ok && spanStart != null) {
        spans.push([spanStart, d - 1.5]);
        spanStart = null;
      }
    }
    if (spanStart != null) spans.push([spanStart, dMax]);
    if (!spans.length) return null;

    // Choose span closest to preferred offset (when tracking), or closest to curb (when spawning)
    let chosen = spans[0];
    if (preferredAbs != null) {
      let bestErr = Infinity;
      for (const sp of spans) {
        const mid = (sp[0] + sp[1]) * 0.5;
        const err = Math.abs(mid - preferredAbs);
        if (err < bestErr) {
          bestErr = err;
          chosen = sp;
        }
      }
    }

    const spanW = chosen[1] - chosen[0];
    // Stay strictly inside the concrete sidewalk with a clean buffer away from curb & building wall
    const margin = Math.min(2.2, spanW * 0.3);
    const lo = chosen[0] + margin;
    const hi = chosen[1] - margin;
    let targetAbs;
    if (preferredAbs != null && preferredAbs >= lo && preferredAbs <= hi) {
      targetAbs = preferredAbs;
    } else if (preferredAbs != null) {
      targetAbs = Math.max(lo, Math.min(hi, preferredAbs));
    } else {
      targetAbs = lo + Math.random() * Math.max(0.2, hi - lo);
    }

    const wx = cx + rx * targetAbs;
    const wy = cy + ry * targetAbs;
    if (!isOnSidewalk(wx, wy)) return null;
    return { absOffset: targetAbs, x: wx, y: wy, width: spanW };
  }

  // From a sidewalk curb corner (x, y) facing walking direction `heading`, probe straight ahead
  // across an intersecting street for a valid crosswalk to the opposite sidewalk.
  function findCrosswalk(x, y, heading) {
    const fx = Math.sin(heading);
    const fy = Math.cos(heading);

    // Confirm we step into roadway within 10 ft ahead
    let roadStart = -1;
    for (let d = 2; d <= 12; d += 2) {
      if (isOnRoad(x + fx * d, y + fy * d)) {
        roadStart = d;
        break;
      }
    }
    if (roadStart < 0) return null;

    // Scan straight across the street (14..68 ft) to find the opposite concrete sidewalk
    let hitRoadSamples = 0;
    for (let d = roadStart + 2; d <= 68; d += 2) {
      const tx = x + fx * d;
      const ty = y + fy * d;
      if (isOnRoad(tx, ty)) {
        hitRoadSamples++;
        continue;
      }
      if (hitRoadSamples >= 3 && isOnSidewalk(tx, ty)) {
        // Step 2.5 ft cleanly onto the far sidewalk
        const landX = tx + fx * 2.5;
        const landY = ty + fy * 2.5;
        const fxLand = isOnSidewalk(landX, landY) ? landX : tx;
        const fyLand = isOnSidewalk(landX, landY) ? landY : ty;
        const midX = (x + fxLand) * 0.5;
        const midY = (y + fyLand) * 0.5;
        const marked = hasCrosswalkMarkingNear(midX, midY, 26);
        return {
          startX: x,
          startY: y,
          endX: fxLand,
          endY: fyLand,
          dist: Math.hypot(fxLand - x, fyLand - y),
          marked,
        };
      }
    }
    return null;
  }

  return {
    isOnSidewalk,
    isOnRoad,
    hasCrosswalkMarkingNear,
    findSidewalkOffset,
    findCrosswalk,
  };
}
