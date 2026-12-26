// Cambridge University & Civic Mission System (100% Education & Campus-Themed!).
// Includes 6 multi-stop university missions across Harvard, MIT, Lesley, and Cambridge civic landmarks,
// plus Free-Roam GPS Waypoints (click any floating 3D landmark label to route right to it!).
import { getLandmarkById } from "../landmarks/labels.js";

export const CAMBRIDGE_MISSIONS = [
  {
    id: "cs50_dash",
    title: "Late for CS50 at Sanders Theatre",
    school: "Harvard University",
    vehicleId: "sedan",
    startSpot: "central",
    parSec: 75,
    color: 0xef4444,
    summary: "Grab lecture notes at Cambridge City Hall and race up Mass Ave to Harvard Memorial Hall!",
    stops: [
      { landmarkId: "city_hall", label: "Pick up lecture notes at Cambridge City Hall", radius: 68 },
      { landmarkId: "memorial_hall", label: "Arrive at Harvard Memorial Hall (Sanders Theatre)", radius: 75 },
    ],
  },
  {
    id: "stata_robotics",
    title: "Stata Lab Robotics Delivery",
    school: "MIT · CSAIL",
    vehicleId: "van",
    startSpot: "kendall",
    parSec: 85,
    color: 0x38bdf8,
    summary: "Transport a fragile autonomous sensor rig from Kendall Sq to MIT Stata Center and MIT Media Lab.",
    stops: [
      { landmarkId: "mit_stata", label: "Drop off lidar array at MIT Stata Center", radius: 85 },
      { landmarkId: "mit_media", label: "Deliver prototype to MIT Media Lab", radius: 75 },
    ],
  },
  {
    id: "campus_drone_survey",
    title: "Charles-to-Yard Aerial Survey",
    school: "Harvard & MIT",
    vehicleId: "drone",
    startSpot: "harvard",
    parSec: 95,
    color: 0x22d3ee,
    summary: "Fly your FPV quadcopter past Widener Library, soar over MIT's Great Dome, and inspect the Stata Center!",
    stops: [
      { landmarkId: "widener", label: "Aerial scan over Widener Library roof", radius: 88, alt: 105 },
      { landmarkId: "mit_dome", label: "Fly past MIT Great Dome (Building 10)", radius: 105, alt: 145 },
      { landmarkId: "mit_stata", label: "Complete survey at MIT Stata Center", radius: 95, alt: 115 },
    ],
  },
  {
    id: "rare_books",
    title: "Inter-Library Rare Book Run",
    school: "Lesley · CPL · Harvard",
    vehicleId: "suv",
    startSpot: "central",
    parSec: 120,
    color: 0xa855f7,
    summary: "Courier archival volumes between Cambridge Public Library, Lesley University Porter Campus, and Widener.",
    stops: [
      { landmarkId: "cpl", label: "Collect archive crate at Cambridge Public Library", radius: 75 },
      { landmarkId: "lesley_porter", label: "Sign off at Lesley University (Porter Sq)", radius: 80 },
      { landmarkId: "widener", label: "Deliver archive safely to Harvard Yard / Widener", radius: 88 },
    ],
  },
  {
    id: "campus_fire_drill",
    title: "Campus Fire Safety Drill",
    school: "Cambridge Fire · MIT & Harvard",
    vehicleId: "firetruck",
    startSpot: "central",
    parSec: 125,
    color: 0xf97316,
    summary: "Turn on your siren (E)! Run a timed apparatus inspection drill from MIT's Great Dome to Harvard Science Center.",
    stops: [
      { landmarkId: "mit_dome", label: "Stage Engine 1 at MIT Great Dome (Mass Ave)", radius: 92 },
      { landmarkId: "harvard_sci", label: "Respond to Harvard Science Center plaza", radius: 88 },
    ],
  },
  {
    id: "regatta_medic",
    title: "Charles River Regatta Standby",
    school: "Cambridge EMS · Riverfront",
    vehicleId: "ambulance",
    startSpot: "harvard",
    parSec: 105,
    color: 0x10b981,
    summary: "Position Medic 2 along the student rowing course: Harvard Kennedy School, Longfellow Bridge, and MIT Kresge.",
    stops: [
      { landmarkId: "harvard_hks", label: "Check in at Harvard Kennedy School", radius: 78 },
      { landmarkId: "longfellow", label: "Inspect riverfront station at Longfellow Bridge", radius: 90 },
      { landmarkId: "mit_kresge", label: "Report to MIT Kresge Auditorium standby", radius: 82 },
    ],
  },
];

export function createMissionManager(router, routeVisuals, callbacks = {}) {
  let active = null; // { ..., route, progressSeg, carArcDist, offTrackTime, routeRebuilds }
  const completed = new Map(); // missionId -> { grade, timeSec }

  function resolveStopTarget(stop) {
    if (stop.landmarkId) {
      const lm = getLandmarkById(stop.landmarkId);
      if (lm) {
        return {
          x: lm.x,
          y: lm.y,
          alt: stop.alt ?? 0,
          radius: stop.radius ?? 75,
          landmarkId: lm.id,
          name: lm.name,
          label: stop.label || `Drive to ${lm.name}`,
        };
      }
    }
    return {
      x: stop.x,
      y: stop.y,
      alt: stop.alt ?? 0,
      radius: stop.radius ?? 75,
      landmarkId: stop.landmarkId || null,
      name: stop.name || "Destination",
      label: stop.label || "Head to destination",
    };
  }

  function refreshRoute(playerX, playerY, isDrone, headingRad = null) {
    if (!active) return null;
    const stop = active.stops[active.stopIndex];
    const route = router.computeRoute(playerX, playerY, stop.x, stop.y, isDrone, headingRad);
    active.route = route;
    active.progressSeg = 0;
    active.carArcDist = 0;
    active.offTrackTime = 0;
    active.routeRebuilds = (active.routeRebuilds || 0) + 1;
    routeVisuals?.setRoute(route, stop, active.color, isDrone);
    routeVisuals?.setTrimDistance(isDrone ? 10 : 16);
    return route;
  }

  // Project player's position strictly forward along the fixed route polyline (never jumps backward!)
  function trackProgressAlongRoute(playerX, playerY) {
    const route = active?.route;
    if (!route || !route.points || route.points.length < 2) {
      return { arcDist: 0, offTrackDist: 0, remainingPoints: [] };
    }
    const pts = route.points;
    const cum = route.cumDist;
    const maxSeg = pts.length - 2;
    const searchStart = Math.max(0, active.progressSeg);
    const searchEnd = Math.min(maxSeg, active.progressSeg + 32);

    let bestD2 = Infinity;
    let bestSeg = searchStart;
    let bestArc = active.carArcDist;
    let bestPx = pts[searchStart][0];
    let bestPy = pts[searchStart][1];

    for (let i = searchStart; i <= searchEnd; i++) {
      const ax = pts[i][0],
        ay = pts[i][1];
      const bx = pts[i + 1][0],
        by = pts[i + 1][1];
      const ux = bx - ax,
        uy = by - ay;
      const l2 = ux * ux + uy * uy || 1;
      const t = Math.max(0, Math.min(1, ((playerX - ax) * ux + (playerY - ay) * uy) / l2));
      const px = ax + t * ux;
      const py = ay + t * uy;
      const d2 = (playerX - px) * (playerX - px) + (playerY - py) * (playerY - py);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestSeg = i;
        bestPx = px;
        bestPy = py;
        bestArc = cum[i] + t * Math.sqrt(l2);
      }
    }

    // Advance monotonically forward so the route NEVER regenerates behind the car!
    if (bestArc > active.carArcDist) {
      active.carArcDist = bestArc;
      active.progressSeg = bestSeg;
    }

    const offTrackDist = Math.sqrt(bestD2);
    // Slice forward remaining points cleanly for minimap (starts at car's forward projection, never behind!)
    const remainingPoints = [[bestPx, bestPy]];
    for (let i = active.progressSeg + 1; i < pts.length; i++) {
      remainingPoints.push(pts[i]);
    }
    return { arcDist: active.carArcDist, offTrackDist, remainingPoints };
  }

  function startMission(missionId, playerX, playerY, isDrone, headingRad = null) {
    const mission = CAMBRIDGE_MISSIONS.find((m) => m.id === missionId);
    if (!mission) return null;
    const stops = mission.stops.map(resolveStopTarget);
    active = {
      id: mission.id,
      title: mission.title,
      school: mission.school,
      parSec: mission.parSec,
      color: mission.color,
      stops,
      stopIndex: 0,
      elapsed: 0,
      impacts: 0,
      route: null,
      progressSeg: 0,
      carArcDist: 0,
      offTrackTime: 0,
      routeRebuilds: 0,
      remainingPoints: [],
      isWaypoint: false,
      recommendedVehicleId: mission.vehicleId,
      startSpot: mission.startSpot,
    };
    refreshRoute(playerX, playerY, isDrone, headingRad);
    active.remainingPoints = active.route?.points || [];
    callbacks.onStateChange?.(getStatus(playerX, playerY));
    return active;
  }

  function setCustomWaypoint(landmark, playerX, playerY, isDrone, headingRad = null) {
    if (!landmark) return null;
    const target = resolveStopTarget({
      landmarkId: landmark.id,
      label: `GPS Route → ${landmark.name}`,
      radius: 75,
      alt: isDrone ? Math.max(70, landmark.h || 85) : 0,
    });
    active = {
      id: `gps_${landmark.id}`,
      title: `GPS: ${landmark.name}`,
      school: landmark.sub || "Cambridge",
      parSec: 0,
      color: 0x38bdf8,
      stops: [target],
      stopIndex: 0,
      elapsed: 0,
      impacts: 0,
      route: null,
      progressSeg: 0,
      carArcDist: 0,
      offTrackTime: 0,
      routeRebuilds: 0,
      remainingPoints: [],
      isWaypoint: true,
    };
    refreshRoute(playerX, playerY, isDrone, headingRad);
    active.remainingPoints = active.route?.points || [];
    callbacks.onStateChange?.(getStatus(playerX, playerY));
    return active;
  }

  function cancel() {
    active = null;
    routeVisuals?.clear();
    callbacks.onStateChange?.(null);
  }

  function gradeRun(elapsed, parSec, impacts) {
    if (!parSec) return "A";
    const score = (elapsed <= parSec ? 2 : elapsed <= parSec * 1.35 ? 1 : 0) + (impacts <= 1 ? 1 : 0);
    return score >= 3 ? "S" : score >= 2 ? "A" : "B";
  }

  function update(dt, nowMs, playerSpec, playerState, peakImpact = 0) {
    routeVisuals?.update(dt);
    if (!active) return null;

    const isDrone = playerSpec.category === "drone";
    active.elapsed += dt;
    if (peakImpact > 12) active.impacts++;

    const stop = active.stops[active.stopIndex];
    const dist2d = Math.hypot(stop.x - playerState.x, stop.y - playerState.y);
    const altOk = !isDrone || Math.abs((playerState.alt || 0) - (stop.alt || 0)) < 75;

    // Track forward progress along the fixed right-lane route & smoothly trim behind the car!
    // NEVER redraws while on-route; only recalculates if the player wanders > 95 ft off track for > 1.2s!
    if (!active.route) {
      refreshRoute(playerState.x, playerState.y, isDrone, playerState.yaw);
    }
    const prog = trackProgressAlongRoute(playerState.x, playerState.y);
    active.remainingPoints = prog.remainingPoints;
    routeVisuals?.setTrimDistance(prog.arcDist + (isDrone ? 10 : 16));

    if (prog.offTrackDist > 95) {
      active.offTrackTime += dt;
      if (active.offTrackTime >= 1.2) {
        refreshRoute(playerState.x, playerState.y, isDrone, playerState.yaw);
        active.remainingPoints = active.route?.points || [];
      }
    } else {
      active.offTrackTime = Math.max(0, active.offTrackTime - dt * 2);
    }

    if (dist2d <= stop.radius && altOk) {
      active.stopIndex++;
      if (active.stopIndex >= active.stops.length) {
        const result = {
          id: active.id,
          title: active.title,
          isWaypoint: active.isWaypoint,
          elapsed: active.elapsed,
          impacts: active.impacts,
          grade: gradeRun(active.elapsed, active.parSec, active.impacts),
        };
        if (!active.isWaypoint) {
          completed.set(active.id, { grade: result.grade, timeSec: Math.round(result.elapsed) });
        }
        active = null;
        routeVisuals?.clear();
        callbacks.onComplete?.(result);
        callbacks.onStateChange?.(null);
        return null;
      } else {
        refreshRoute(playerState.x, playerState.y, isDrone, playerState.yaw);
        active.remainingPoints = active.route?.points || [];
        callbacks.onCheckpoint?.(active.stops[active.stopIndex], active.stopIndex, active.stops.length);
      }
    }

    return getStatus(playerState.x, playerState.y);
  }

  function getStatus(playerX = 0, playerY = 0) {
    if (!active) return null;
    const stop = active.stops[active.stopIndex];
    const distFt = Math.hypot(stop.x - playerX, stop.y - playerY);
    return {
      id: active.id,
      title: active.title,
      school: active.school,
      isWaypoint: active.isWaypoint,
      stopIndex: active.stopIndex,
      stopTotal: active.stops.length,
      objective: stop.label,
      target: stop,
      distFt,
      elapsed: active.elapsed,
      parSec: active.parSec,
      impacts: active.impacts,
      route: active.route,
      remainingPoints: active.remainingPoints,
      routeRebuilds: active.routeRebuilds,
      color: active.color,
    };
  }

  return {
    missions: CAMBRIDGE_MISSIONS,
    startMission,
    setCustomWaypoint,
    cancel,
    update,
    getStatus,
    getCompleted: () => completed,
    getRoute: () => active?.route || null,
    getActiveTarget: () => (active ? active.stops[active.stopIndex] : null),
  };
}
