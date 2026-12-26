// Cambridge Driving School (CDS) — Realistic Undergrad & Visiting Parent Campus Missions!
// 100% grounded in real everyday life in Cambridge, MA (Harvard, MIT, Lesley, and local squares),
// plus Free-Roam GPS Waypoints (click any floating 3D landmark label to route right to it!).
import { getLandmarkById } from "../landmarks/labels.js";

export const MISSION_ROLES = [
  { id: "all", label: "All Missions" },
  { id: "undergrad", label: "Undergrad" },
  { id: "parent", label: "Visiting Parent" },
];

export const CAMBRIDGE_MISSIONS = [
  {
    id: "undergrad_movein",
    role: "undergrad",
    roleLabel: "Undergrad",
    title: "Move-In Day: Target & Dorm Drop-Off",
    school: "Harvard & Radcliffe",
    vehicleId: "suv",
    startSpot: "porter",
    parSec: 115,
    color: 0x38bdf8,
    summary:
      "You're moving in! Grab dorm essentials at Porter Square, unload suitcases near Harvard Yard, and drop your roommate's mini-fridge at Radcliffe Yard.",
    stops: [
      { landmarkId: "porter_sq", label: "Load dorm essentials & mini-fridge at Porter Square", radius: 80 },
      { landmarkId: "widener", label: "Unload suitcases near Harvard Yard", radius: 92 },
      { landmarkId: "radcliffe", label: "Drop off roommate's boxes at Radcliffe Yard", radius: 85 },
    ],
  },
  {
    id: "undergrad_crossreg",
    role: "undergrad",
    roleLabel: "Undergrad",
    title: "Cross-Registration Dash: Harvard to MIT",
    school: "Harvard ↔ MIT",
    vehicleId: "sedan",
    startSpot: "harvard",
    parSec: 105,
    color: 0xef4444,
    summary:
      "Your Harvard Science Center lecture just ended and your cross-registered MIT lab starts in Building 10 — cruise down Mass Ave cleanly!",
    stops: [
      { landmarkId: "harvard_sci", label: "Pick up lab notebook outside Harvard Science Center", radius: 85 },
      { landmarkId: "mit_dome", label: "Arrive at MIT Building 10 (Great Dome) before lab", radius: 95 },
    ],
  },
  {
    id: "undergrad_finals",
    role: "undergrad",
    roleLabel: "Undergrad",
    title: "Finals Week Study Marathon",
    school: "MIT & Cambridge",
    vehicleId: "suv",
    startSpot: "central",
    parSec: 120,
    color: 0x8b5cf6,
    summary:
      "Finals week grind: return reserve textbooks at Cambridge Public Library, grab iced coffee in Central Square, and snag a study table at MIT Stata Center.",
    stops: [
      { landmarkId: "cpl", label: "Return reserve books at Cambridge Public Library", radius: 80 },
      { landmarkId: "central_sq", label: "Grab coffee & snacks in Central Square", radius: 80 },
      { landmarkId: "mit_stata", label: "Claim a quiet study table at MIT Stata Center", radius: 90 },
    ],
  },
  {
    id: "undergrad_thesis",
    role: "undergrad",
    roleLabel: "Undergrad",
    title: "Thesis Print & Department Drop-Off",
    school: "MIT · Kendall · Harvard",
    vehicleId: "sedan",
    startSpot: "kendall",
    parSec: 130,
    color: 0x0ea5e9,
    summary:
      "Submission day! Grab your lab figures at MIT Media Lab, pick up bound copies in Kendall Square, and drop off a copy in Harvard Square.",
    stops: [
      { landmarkId: "mit_media", label: "Pick up lab appendix at MIT Media Lab", radius: 82 },
      { landmarkId: "kendall_sq", label: "Collect bound thesis copies in Kendall Square", radius: 82 },
      { landmarkId: "harvard_sq", label: "Deliver bound thesis to Harvard Square office", radius: 88 },
    ],
  },
  {
    id: "parent_weekend",
    role: "parent",
    roleLabel: "Visiting Parent",
    title: "Parents' Weekend: Harvard Campus Loop",
    school: "Harvard University",
    vehicleId: "suv",
    startSpot: "harvard",
    parSec: 95,
    color: 0x10b981,
    summary:
      "First time visiting your student! Pick them up in Harvard Square, cruise past Widener Library & the Harvard Art Museums, and park near Memorial Hall for lunch.",
    stops: [
      { landmarkId: "widener", label: "Swing past Harvard Yard & Widener Library", radius: 92 },
      { landmarkId: "harvard_art", label: "Drive past the Harvard Art Museums on Quincy St", radius: 80 },
      { landmarkId: "memorial_hall", label: "Arrive near Memorial Hall for family lunch", radius: 82 },
    ],
  },
  {
    id: "parent_moveout",
    role: "parent",
    roleLabel: "Visiting Parent",
    title: "Dorm Move-Out Van Haul",
    school: "MIT → Central → Porter",
    vehicleId: "van",
    startSpot: "mit",
    parSec: 140,
    color: 0xf59e0b,
    summary:
      "May move-out day! Load a full semester of dorm furniture near MIT Kresge, grab extra boxes in Central Square, and haul everything up Mass Ave to Porter Square.",
    stops: [
      { landmarkId: "mit_kresge", label: "Load dorm furniture & boxes near MIT Kresge", radius: 88 },
      { landmarkId: "central_sq", label: "Stop in Central Square for packing tape & supplies", radius: 82 },
      { landmarkId: "porter_sq", label: "Deliver summer storage load to Porter Square", radius: 85 },
    ],
  },
  {
    id: "parent_college_tour",
    role: "parent",
    roleLabel: "Visiting Parent",
    title: "Prospective Student: 3-School Tour",
    school: "Lesley · Harvard · MIT",
    vehicleId: "sedan",
    startSpot: "porter",
    parSec: 160,
    color: 0xec4899,
    summary:
      "Family college visit road trip! Show your high-schooler Lesley University at Porter, Harvard Law School, MIT's Great Dome, and the Boston skyline at Longfellow Bridge.",
    stops: [
      { landmarkId: "lesley_porter", label: "Tour Lesley University Porter Campus", radius: 82 },
      { landmarkId: "harvard_law", label: "Drive past Harvard Law School on Mass Ave", radius: 85 },
      { landmarkId: "mit_dome", label: "Stop by MIT's Great Dome on Mass Ave", radius: 95 },
      { landmarkId: "longfellow", label: "Take in the Charles River view at Longfellow Bridge", radius: 92 },
    ],
  },
  {
    id: "undergrad_filmclub",
    role: "undergrad",
    roleLabel: "Undergrad",
    title: "Student Film Club: Campus Drone Reel",
    school: "Harvard & MIT",
    vehicleId: "drone",
    startSpot: "harvard",
    parSec: 100,
    color: 0x22d3ee,
    summary:
      "Shooting B-roll for the student orientation video! Fly smoothly over Widener Library's columns, soar down to MIT's Great Dome, and wrap above the Stata Center.",
    stops: [
      { landmarkId: "widener", label: "Capture aerial opening shot over Widener Library", radius: 92, alt: 105 },
      { landmarkId: "mit_dome", label: "Film sweeping pass over MIT Great Dome", radius: 108, alt: 145 },
      { landmarkId: "mit_stata", label: "Finish the reel above MIT Stata Center", radius: 98, alt: 115 },
    ],
  },
];

export function createMissionManager(router, routeVisuals, callbacks = {}) {
  let active = null; // { ..., route, progressSeg, carArcDist, offTrackTime, routeRebuilds, speedingSec }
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

    if (bestArc > active.carArcDist) {
      active.carArcDist = bestArc;
      active.progressSeg = bestSeg;
    }

    const offTrackDist = Math.sqrt(bestD2);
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
      role: mission.role,
      roleLabel: mission.roleLabel,
      title: mission.title,
      school: mission.school,
      parSec: mission.parSec,
      color: mission.color,
      stops,
      stopIndex: 0,
      elapsed: 0,
      impacts: 0,
      speedingSec: 0,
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
      role: "waypoint",
      roleLabel: "GPS",
      title: `GPS: ${landmark.name}`,
      school: landmark.sub || "Cambridge",
      parSec: 0,
      color: 0x38bdf8,
      stops: [target],
      stopIndex: 0,
      elapsed: 0,
      impacts: 0,
      speedingSec: 0,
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

  function gradeRun(elapsed, parSec, impacts, speedingSec = 0) {
    if (!parSec) return "A";
    const timePts = elapsed <= parSec ? 2 : elapsed <= parSec * 1.35 ? 1 : 0;
    const safetyPts = impacts <= 1 && speedingSec < 8 ? 1 : 0;
    const score = timePts + safetyPts;
    return score >= 3 ? "S" : score >= 2 ? "A" : "B";
  }

  function update(dt, nowMs, playerSpec, playerState, peakImpact = 0) {
    routeVisuals?.update(dt);
    if (!active) return null;

    const isDrone = playerSpec.category === "drone";
    active.elapsed += dt;
    if (peakImpact > 12) active.impacts++;
    if (!isDrone && (playerState.speedMph || 0) > (playerState.speedLimitMph || 25) + 12) {
      active.speedingSec += dt;
    }

    const stop = active.stops[active.stopIndex];
    const dist2d = Math.hypot(stop.x - playerState.x, stop.y - playerState.y);
    const altOk = !isDrone || Math.abs((playerState.alt || 0) - (stop.alt || 0)) < 75;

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
          role: active.role,
          roleLabel: active.roleLabel,
          title: active.title,
          isWaypoint: active.isWaypoint,
          elapsed: active.elapsed,
          impacts: active.impacts,
          speedingSec: active.speedingSec,
          grade: gradeRun(active.elapsed, active.parSec, active.impacts, active.speedingSec),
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
      role: active.role,
      roleLabel: active.roleLabel,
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
    roles: MISSION_ROLES,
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
