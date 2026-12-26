// Real Open Cambridge Street-Graph A* GPS Router + Right-Lane 3D Glowing Ribbon & Checkpoint Beacon.
// - Computes shortest drivable street routes across all 2,643 mapped Cambridge roads (`streets.paths`).
// - Measures real paved roadway widths from `streets.roads` so the GPS line sits squarely in the
//   US right-hand driving lane (never on the centerline, oncoming lane, or sidewalk!).
// - Smoothly consumes/trims the 3D ribbon ahead of the car's bumper (never behind the car, zero hopping!).
import * as T from "three";

const hasDOM = typeof document !== "undefined";
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ROAD_CELL_FT = 120;

function pointInRing10(x10, y10, ring) {
  let odd = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i],
      yi = ring[i + 1],
      xj = ring[j],
      yj = ring[j + 1];
    if (yi > y10 !== yj > y10 && x10 < ((xj - xi) * (y10 - yi)) / (yj - yi) + xi) odd = !odd;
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

function buildRoadGrid(roadPolys) {
  const grid = new Map();
  if (!roadPolys || !roadPolys.length) return grid;
  for (let i = 0; i < roadPolys.length; i++) {
    const poly = roadPolys[i];
    if (!poly || !poly[0] || poly[0].length < 6) continue;
    const r = poly[0];
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let k = 0; k < r.length; k += 2) {
      const x = r[k] * 0.1,
        y = r[k + 1] * 0.1;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    const entry = { box: [x0, y0, x1, y1], poly };
    const cx0 = Math.floor(x0 / ROAD_CELL_FT),
      cy0 = Math.floor(y0 / ROAD_CELL_FT);
    const cx1 = Math.floor(x1 / ROAD_CELL_FT),
      cy1 = Math.floor(y1 / ROAD_CELL_FT);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const key = `${cx},${cy}`;
        let bucket = grid.get(key);
        if (!bucket) {
          bucket = [];
          grid.set(key, bucket);
        }
        bucket.push(entry);
      }
    }
  }
  return grid;
}

function createChevronTexture() {
  if (!hasDOM) return null;
  const cv = document.createElement("canvas");
  cv.width = 128;
  cv.height = 128;
  const c = cv.getContext("2d");
  c.clearRect(0, 0, 128, 128);

  // Soft translucent luminous corridor edge bars
  c.fillStyle = "rgba(56, 189, 248, 0.22)";
  c.fillRect(14, 0, 100, 128);
  c.fillStyle = "rgba(125, 211, 252, 0.85)";
  c.fillRect(14, 0, 6, 128);
  c.fillRect(108, 0, 6, 128);

  // Crisp glowing forward-pointing chevron arrow
  c.strokeStyle = "#ffffff";
  c.lineWidth = 13;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.beginPath();
  c.moveTo(30, 86);
  c.lineTo(64, 34);
  c.lineTo(98, 86);
  c.stroke();

  const tex = new T.CanvasTexture(cv);
  tex.wrapS = T.ClampToEdgeWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createRoadRouter(paths, roadPolys = null) {
  const nodes = [];
  const adj = [];
  const edgesAll = [];
  const nodeByKey = new Map();
  const roadGrid = buildRoadGrid(roadPolys);

  function isOnRoad(x, y) {
    if (!roadGrid.size) return false;
    const bucket = roadGrid.get(`${Math.floor(x / ROAD_CELL_FT)},${Math.floor(y / ROAD_CELL_FT)}`);
    if (!bucket) return false;
    const x10 = x * 10,
      y10 = y * 10;
    for (let i = 0; i < bucket.length; i++) {
      const { box, poly } = bucket[i];
      if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
      if (pointInPoly10(x10, y10, poly)) return true;
    }
    return false;
  }

  // Probe asphalt edge distance along unit direction (dx, dy) from centerline (x, y)
  function probeRoadHalfWidth(x, y, dx, dy, fallback) {
    if (!roadGrid.size) return fallback;
    let lastIn = 0;
    let startedIn = isOnRoad(x, y);
    for (let d = 2; d <= 44; d += 2) {
      if (isOnRoad(x + dx * d, y + dy * d)) {
        lastIn = d;
        startedIn = true;
      } else if (startedIn) {
        break;
      }
    }
    return startedIn && lastIn >= 4 ? lastIn : fallback;
  }

  function getOrAddNode(key, x, y) {
    let idx = nodeByKey.get(key);
    if (idx === undefined) {
      idx = nodes.length;
      nodes.push({ x, y });
      adj.push([]);
      nodeByKey.set(key, idx);
    }
    return idx;
  }

  for (let i = 0; i < (paths || []).length; i++) {
    const p = paths[i];
    const coords = p?.[1];
    if (!coords || coords.length < 4) continue;
    const pts = [];
    let len = 0;
    for (let k = 0; k < coords.length; k += 2) {
      const x = coords[k] * 0.1;
      const y = coords[k + 1] * 0.1;
      if (pts.length > 0) {
        const prev = pts[pts.length - 1];
        len += Math.hypot(x - prev[0], y - prev[1]);
      }
      pts.push([x, y]);
    }
    if (len < 1) continue;

    const first = pts[0];
    const last = pts[pts.length - 1];
    const idA = p[3] != null && p[3] !== "" ? "n" + p[3] : `p${coords[0]},${coords[1]}`;
    const idB =
      p[4] != null && p[4] !== ""
        ? "n" + p[4]
        : `p${coords[coords.length - 2]},${coords[coords.length - 1]}`;
    const u = getOrAddNode(idA, first[0], first[1]);
    const v = getOrAddNode(idB, last[0], last[1]);
    if (u === v) continue;

    const major = p[2] || 0;
    const cost = len * (major === 1 ? 0.84 : major === 2 ? 0.92 : 1.0);
    const name = p[0] || "";
    const eFwd = { from: u, to: v, cost, len, pts, rev: false, major, name };
    const eRev = { from: v, to: u, cost, len, pts, rev: true, major, name };
    adj[u].push(eFwd);
    adj[v].push(eRev);
    edgesAll.push(eFwd);
  }

  // Find exact closest point on any road segment so route starts RIGHT AT the car (not a node behind it!)
  function nearestRoadPoint(x, y) {
    let bestD2 = Infinity;
    let best = null;
    for (let i = 0; i < edgesAll.length; i++) {
      const e = edgesAll[i];
      const pts = e.pts;
      let cum = 0;
      for (let k = 0; k < pts.length - 1; k++) {
        const ax = pts[k][0],
          ay = pts[k][1];
        const bx = pts[k + 1][0],
          by = pts[k + 1][1];
        const ux = bx - ax,
          uy = by - ay;
        const l2 = ux * ux + uy * uy || 1;
        const t = clamp(((x - ax) * ux + (y - ay) * uy) / l2, 0, 1);
        const px = ax + t * ux;
        const py = ay + t * uy;
        const d2 = (x - px) * (x - px) + (y - py) * (y - py);
        if (d2 < bestD2) {
          bestD2 = d2;
          const segLen = Math.sqrt(l2);
          best = {
            edge: e,
            segIdx: k,
            t,
            px,
            py,
            distAlong: cum + t * segLen,
            dirX: ux / segLen,
            dirY: uy / segLen,
          };
        }
        cum += Math.sqrt(l2);
      }
    }
    return best;
  }

  function nearestNode(x, y) {
    let best = -1;
    let bestD2 = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      if (adj[i].length === 0) continue;
      const dx = nodes[i].x - x;
      const dy = nodes[i].y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = i;
      }
    }
    return best;
  }

  // Resample centerline at ~14 ft spacing, round sharp intersection corners, and shift strictly
  // into the US right-hand driving lane using measured Cambridge asphalt widths!
  function shiftPolylineToRightLane(rawSamples) {
    if (rawSamples.length < 2) return rawSamples.map((s) => [s.x, s.y]);

    // 1. Uniformly resample at ~14 ft intervals so curves & corners stay smooth
    const resampled = [rawSamples[0]];
    let carry = 0;
    const step = 14;
    for (let i = 1; i < rawSamples.length; i++) {
      const a = rawSamples[i - 1];
      const b = rawSamples[i];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLen < 0.5) continue;
      let d = step - carry;
      while (d <= segLen) {
        const t = d / segLen;
        resampled.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          major: b.major,
        });
        d += step;
      }
      carry = segLen - (d - step);
    }
    const lastRaw = rawSamples[rawSamples.length - 1];
    const lastRes = resampled[resampled.length - 1];
    if (Math.hypot(lastRaw.x - lastRes.x, lastRaw.y - lastRes.y) > 2) {
      resampled.push(lastRaw);
    }

    // 2. Gentle Chaikin corner-smoothing pass so 90-degree turns curve cleanly like real turn lanes
    const smooth = resampled.map((p) => ({ ...p }));
    for (let i = 1; i < resampled.length - 1; i++) {
      const p0 = resampled[i - 1];
      const p1 = resampled[i];
      const p2 = resampled[i + 1];
      smooth[i].x = p0.x * 0.22 + p1.x * 0.56 + p2.x * 0.22;
      smooth[i].y = p0.y * 0.22 + p1.y * 0.56 + p2.y * 0.22;
    }

    // 3. Steady right-hand lane offset using street class (major) + curb safety clamp.
    // Never shifts sideways into cross-street mouths or driveway aprons!
    const rawOffsets = new Float64Array(smooth.length);
    const tangents = new Array(smooth.length);
    for (let i = 0; i < smooth.length; i++) {
      const prev = smooth[Math.max(0, i - 1)];
      const next = smooth[Math.min(smooth.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      // Right-hand unit vector in (X=east, Y=north): (ty, -tx)
      const rx = ty;
      const ry = -tx;
      tangents[i] = [rx, ry];

      // Steady target lane center by street class (matches AI vehicle right-hand lane!)
      const desired = smooth[i].major === 1 ? 6.8 : smooth[i].major === 2 ? 5.6 : 4.2;
      // Only pull inward if the real curb is narrower than desired; NEVER expand outward into intersections!
      const wRight = probeRoadHalfWidth(smooth[i].x, smooth[i].y, rx, ry, desired + 6);
      const maxSafe = Math.max(2.2, Math.min(desired, wRight - 4.2));
      rawOffsets[i] = maxSafe;
    }

    // 4. Smooth lane offset magnitudes over a 9-point window so street-class transitions glide seamlessly
    const lanePts = [];
    for (let i = 0; i < smooth.length; i++) {
      let sum = 0,
        wSum = 0;
      for (let k = -4; k <= 4; k++) {
        const j = clamp(i + k, 0, smooth.length - 1);
        const w = 5 - Math.abs(k);
        sum += rawOffsets[j] * w;
        wSum += w;
      }
      const off = sum / wSum;
      const [rx, ry] = tangents[i];
      lanePts.push([smooth[i].x + rx * off, smooth[i].y + ry * off]);
    }
    return lanePts;
  }

  function buildRouteMeta(points, nextStreet) {
    const cumDist = new Float64Array(points.length);
    for (let i = 1; i < points.length; i++) {
      cumDist[i] = cumDist[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    }
    return {
      points,
      cumDist,
      distanceFt: cumDist[points.length - 1] || 0,
      nextStreet,
    };
  }

  // Binary-heap A* shortest path across Cambridge's street graph (starts strictly forward from car's road!)
  function computeRoute(startX, startY, endX, endY, isDrone = false, headingRad = null) {
    if (isDrone) {
      const dist = Math.hypot(endX - startX, endY - startY);
      const steps = Math.max(2, Math.min(36, Math.ceil(dist / 80)));
      const points = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        points.push([startX + (endX - startX) * t, startY + (endY - startY) * t]);
      }
      return buildRouteMeta(points, "Direct Air Corridor");
    }

    const startSnap = nearestRoadPoint(startX, startY);
    const goalIdx = nearestNode(endX, endY);
    if (!startSnap || goalIdx < 0) {
      return buildRouteMeta(
        [
          [startX, startY],
          [endX, endY],
        ],
        "",
      );
    }

    const gx = nodes[goalIdx].x;
    const gy = nodes[goalIdx].y;
    const N = nodes.length;
    const gScore = new Float64Array(N).fill(Infinity);
    const prevNode = new Int32Array(N).fill(-1);
    const prevEdge = new Array(N);
    const closed = new Uint8Array(N);
    const heap = [];

    const pushHeap = (item) => {
      heap.push(item);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        const tmp = heap[p];
        heap[p] = heap[i];
        heap[i] = tmp;
        i = p;
      }
    };
    const popHeap = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        while (true) {
          const l = i * 2 + 1;
          const r = l + 1;
          let smallest = i;
          if (l < heap.length && heap[l][0] < heap[smallest][0]) smallest = l;
          if (r < heap.length && heap[r][0] < heap[smallest][0]) smallest = r;
          if (smallest === i) break;
          const tmp = heap[i];
          heap[i] = heap[smallest];
          heap[smallest] = tmp;
          i = smallest;
        }
      }
      return top;
    };

    // Seed A* from BOTH endpoints of the car's current street segment (with a gentle preference
    // for heading forward rather than making an immediate U-turn!)
    const startEdge = startSnap.edge;
    const distToTo = Math.max(0, startEdge.len - startSnap.distAlong);
    const distToFrom = Math.max(0, startSnap.distAlong);
    let penTo = 0;
    let penFrom = 0;
    if (headingRad != null) {
      const hx = Math.sin(headingRad),
        hy = Math.cos(headingRad);
      const dot = hx * startSnap.dirX + hy * startSnap.dirY;
      if (dot > 0.25) penFrom = 90; // prefer continuing forward along current street
      else if (dot < -0.25) penTo = 90;
    }

    const seedTo = startEdge.to;
    const seedFrom = startEdge.from;
    gScore[seedTo] = distToTo + penTo;
    pushHeap([gScore[seedTo] + Math.hypot(gx - nodes[seedTo].x, gy - nodes[seedTo].y) * 0.8, seedTo]);
    if (seedFrom !== seedTo) {
      gScore[seedFrom] = distToFrom + penFrom;
      pushHeap([gScore[seedFrom] + Math.hypot(gx - nodes[seedFrom].x, gy - nodes[seedFrom].y) * 0.8, seedFrom]);
    }

    let found = false;
    while (heap.length > 0) {
      const [, u] = popHeap();
      if (u === goalIdx) {
        found = true;
        break;
      }
      if (closed[u]) continue;
      closed[u] = 1;

      const edges = adj[u];
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const v = e.to;
        if (closed[v]) continue;
        const tent = gScore[u] + e.cost;
        if (tent < gScore[v]) {
          gScore[v] = tent;
          prevNode[v] = u;
          prevEdge[v] = e;
          const h = Math.hypot(gx - nodes[v].x, gy - nodes[v].y) * 0.8;
          pushHeap([tent + h, v]);
        }
      }
    }

    if (!found) {
      return buildRouteMeta(
        [
          [startX, startY],
          [endX, endY],
        ],
        "",
      );
    }

    // Reconstruct street-following centerline samples starting EXACTLY at the car's projected road point!
    const edgeChain = [];
    let cur = goalIdx;
    while (prevNode[cur] >= 0) {
      edgeChain.push(prevEdge[cur]);
      cur = prevNode[cur];
    }
    edgeChain.reverse();

    const samples = [{ x: startSnap.px, y: startSnap.py, major: startEdge.major }];
    // Add the forward slice of startEdge from the car's position to the chosen seed node `cur`
    if (cur === seedTo) {
      for (let k = startSnap.segIdx + 1; k < startEdge.pts.length; k++) {
        samples.push({ x: startEdge.pts[k][0], y: startEdge.pts[k][1], major: startEdge.major });
      }
    } else if (cur === seedFrom) {
      for (let k = startSnap.segIdx; k >= 0; k--) {
        samples.push({ x: startEdge.pts[k][0], y: startEdge.pts[k][1], major: startEdge.major });
      }
    }

    let nextStreet = startEdge.name || "";
    for (let i = 0; i < edgeChain.length; i++) {
      const e = edgeChain[i];
      if (!nextStreet && e.name) nextStreet = e.name;
      const pts = e.pts;
      if (!e.rev) {
        for (let k = 1; k < pts.length; k++) samples.push({ x: pts[k][0], y: pts[k][1], major: e.major });
      } else {
        for (let k = pts.length - 2; k >= 0; k--) samples.push({ x: pts[k][0], y: pts[k][1], major: e.major });
      }
    }

    // Shift the entire directed street centerline cleanly into the US right-hand driving lane!
    const lanePts = shiftPolylineToRightLane(samples);
    return buildRouteMeta(lanePts, nextStreet);
  }

  return { computeRoute, isOnRoad, nodeCount: nodes.length };
}

// 3D On-Screen Glowing Right-Lane Road Ribbon + Destination Beacon
// Supports zero-rebuild smooth forward trimming (`setTrimDistance`) so the line NEVER draws behind the car!
export function createRouteVisuals(scene, getElevation = null) {
  const group = new T.Group();
  group.name = "GPSRouteVisuals";
  scene.add(group);

  const ribbonTex = createChevronTexture();
  const ribbonMat = new T.MeshBasicMaterial({
    map: ribbonTex,
    color: new T.Color(0.35, 1.45, 2.2),
    transparent: true,
    opacity: 0.84,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });

  let ribbonMesh = null;
  let routeCumDist = null;
  let totalIndices = 0;

  // Destination checkpoint beacon: glowing ground ring + vertical translucent light column
  const beaconGroup = new T.Group();
  beaconGroup.visible = false;

  const ringMat = new T.MeshBasicMaterial({
    color: new T.Color(2.2, 1.65, 0.25),
    transparent: true,
    opacity: 0.9,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const outerRing = new T.Mesh(new T.RingGeometry(11, 14.5, 40), ringMat);
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.65;

  const innerRing = new T.Mesh(new T.RingGeometry(4.5, 6.5, 32), ringMat);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.72;

  const beamMat = new T.MeshBasicMaterial({
    color: new T.Color(1.2, 0.9, 0.18),
    transparent: true,
    opacity: 0.14,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const beam = new T.Mesh(new T.CylinderGeometry(8.5, 12.5, 160, 24, 1, true), beamMat);
  beam.position.y = 80;

  beaconGroup.add(outerRing, innerRing, beam);
  group.add(beaconGroup);

  function setRoute(route, target, colorHex = 0x38bdf8, isDrone = false) {
    if (ribbonMesh) {
      group.remove(ribbonMesh);
      ribbonMesh.geometry.dispose();
      ribbonMesh = null;
      routeCumDist = null;
      totalIndices = 0;
    }

    if (!route || !route.points || route.points.length < 2 || !target) {
      beaconGroup.visible = false;
      return;
    }

    const col = new T.Color(colorHex);
    ribbonMat.color.setRGB(col.r * 1.85, col.g * 1.85, col.b * 1.85);
    ringMat.color.setRGB(col.r * 2.1, col.g * 2.1, col.b * 2.1);
    beamMat.color.setRGB(col.r * 1.35, col.g * 1.35, col.b * 1.35);

    const pts = route.points;
    routeCumDist = route.cumDist;
    const halfW = isDrone ? 3.0 : 3.2; // fits cleanly inside a single ~10-11 ft driving lane!
    const elev = isDrone ? Math.max(35, target.alt || 55) : 0.42;
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i];
      const d = routeCumDist ? routeCumDist[i] : i * 14;
      const baseH = getElevation ? getElevation(x, y) : 0;

      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const tx = next[0] - prev[0];
      const ty = next[1] - prev[1];
      const tLen = Math.hypot(tx, ty) || 1;
      const rx = ty / tLen;
      const ry = -tx / tLen;

      positions.push(x - rx * halfW, baseH + elev, -(y - ry * halfW));
      positions.push(x + rx * halfW, baseH + elev, -(y + ry * halfW));
      const vCoord = d / 24;
      uvs.push(0, vCoord, 1, vCoord);

      if (i > 0) {
        const base = (i - 1) * 2;
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    totalIndices = indices.length;
    ribbonMesh = new T.Mesh(geo, ribbonMat);
    ribbonMesh.renderOrder = 4;
    group.add(ribbonMesh);

    const tgtBase = getElevation ? getElevation(target.x, target.y) : 0;
    beaconGroup.visible = true;
    beaconGroup.position.set(target.x, tgtBase + (isDrone ? Math.max(0, (target.alt || 0) - 4) : 0), -target.y);
  }

  // Smoothly hides all ribbon segments behind `trimDistFt` (zero geometry rebuild, zero tail behind car!)
  function setTrimDistance(trimDistFt) {
    if (!ribbonMesh || !routeCumDist || totalIndices === 0) return;
    let seg = 0;
    const maxSeg = routeCumDist.length - 2;
    while (seg < maxSeg && routeCumDist[seg + 1] < trimDistFt) seg++;
    const startIdx = seg * 6;
    const count = Math.max(0, totalIndices - startIdx);
    ribbonMesh.geometry.setDrawRange(startIdx, count);
  }

  function clear() {
    setRoute(null, null);
  }

  let animT = 0;
  function update(dt) {
    if (!beaconGroup.visible) return;
    animT += dt;
    if (ribbonTex) {
      ribbonTex.offset.y = -(animT * 1.45) % 1;
    }
    const pulse = 1 + Math.sin(animT * 4.2) * 0.1;
    outerRing.scale.set(pulse, pulse, 1);
    innerRing.scale.set(1.08 - Math.sin(animT * 4.2) * 0.12, 1.08 - Math.sin(animT * 4.2) * 0.12, 1);
    beam.rotation.y = animT * 0.6;
  }

  return { setRoute, setTrimDistance, clear, update };
}
