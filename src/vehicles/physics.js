// Realistic 240Hz Sub-Stepped Vehicle Dynamics:
// - Wheeled: Rigid-body linear + angular momentum, multi-speed automatic transmission,
//   engine torque curve, Pacejka-style nonlinear tire lateral/longitudinal forces,
//   friction circle (combined slip), rear/AWD wheelspin peel-outs & burnouts,
//   dynamic front/rear/lateral weight transfer, wet-road friction, and damped spring
//   heave/pitch/roll suspension!
// - Drone: 6-DOF Stabilized Hover & True Acro FPV physics with 3D rooftop landings.
import * as T from "three";
import { MPH_TO_FPS, FPS_TO_MPH } from "./specs.js";

const GRAVITY = 32.174; // ft/s^2
const AIR_DENSITY_SLUGS = 0.002377; // slugs / ft^3
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Normalized engine torque curve: strong low-mid torque, smooth roll-off near redline
function engineTorqueFactor(rpm, idle, peak, redline) {
  if (rpm <= idle) return 0.58;
  if (rpm >= redline) return 0.08;
  if (rpm <= peak) {
    const t = (rpm - idle) / Math.max(1, peak - idle);
    return 0.58 + 0.42 * Math.sin(t * Math.PI * 0.5);
  }
  const t = (rpm - peak) / Math.max(1, redline - peak);
  return 1.0 - 0.36 * t * t;
}

// Pacejka-inspired Magic Formula lateral grip curve (returns normalized force in [-1, 1]).
// Peaks crisply near ~9 deg slip and holds a strong forgiving plateau so keyboard full-lock never plows!
function pacejkaLateral(slipAngleRad, stiffness = 8.5) {
  const s = clamp(slipAngleRad, -0.42, 0.42);
  const B = stiffness;
  const C = 1.18;
  const E = 0.35;
  const Bx = B * s;
  return Math.sin(C * Math.atan(Bx - E * (Bx - Math.atan(Bx))));
}

// Pacejka-inspired longitudinal traction curve as a function of slip ratio kappa.
// Peaks cleanly near kappa ~ 0.14 (optimal grip) and settles to ~0.82 kinetic friction during burnouts.
function pacejkaLongitudinal(slipRatio) {
  const B = 10.0;
  const C = 1.38;
  const E = 0.2;
  const Bx = B * slipRatio;
  return Math.sin(C * Math.atan(Bx - E * (Bx - Math.atan(Bx))));
}

export function createWheeledPhysics(spec, spawn) {
  const massSlugs = spec.massLbs / GRAVITY;
  // Yaw moment of inertia for a rectangular chassis: I_z = m * (L^2 + W^2) / 12
  const inertiaYaw = (massSlugs * (spec.length * spec.length + spec.width * spec.width)) / 11.2;
  const lFront = spec.wheelbase * (1 - spec.frontWeightBias);
  const lRear = spec.wheelbase * spec.frontWeightBias;
  const wheelInertia = massSlugs * 0.014 * spec.wheelRadius * spec.wheelRadius;

  const state = {
    category: "wheeled",
    x: spawn.x,
    y: spawn.y,
    alt: spawn.alt ?? 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: spawn.yaw,
    yawRate: 0,

    // Powertrain & Gearbox
    gear: 1, // -1 = Reverse, 1..N = Forward
    gearLabel: "1",
    rpm: spec.idleRpm,
    rpmNorm: 0.1,
    shiftTimer: 0,

    // Wheel angular speeds (rad/s) for authentic peel-out / lockup visuals
    frontWheelOmega: 0,
    rearWheelOmega: 0,
    steerAngle: 0,

    // Tire slip telemetry (drives smoke, skid marks, screech & HUD)
    frontSlip: 0,
    rearSlip: 0,
    peelOut: 0, // longitudinal driven-wheel slip intensity 0..1
    lateralSlip: 0, // sideways drift slip intensity 0..1
    wheelLock: false,

    // Spring-damper suspension state (heave in ft, pitch & roll in rad)
    heave: 0,
    heaveVel: 0,
    pitchLean: 0,
    pitchVel: 0,
    rollLean: 0,
    rollVel: 0,

    // Derived motion & lighting state
    forwardSpeed: 0,
    lateralSpeed: 0,
    speedMph: 0,
    braking: false,
    drifting: false,
    sirenOn: false,
    headlightsOn: true,
    impactSpeed: 0,
    lastHitKind: null,
    roadMu: 1.0, // updated from weather (dry=1.0, rain=0.72)
    sparkX: spawn.x,
    sparkY: spawn.y,
    sparkIntensity: 0,
    shakeIntensity: 0,
  };

  let roadBumpPhase = 0;
  let smoothAFwd = 0;
  let prevWheelOff = [0, 0, 0, 0];
  let wheelCurbCooldown = [0, 0, 0, 0];
  let wheelsSeeded = false;
  let terrainPitch = 0;
  let terrainRoll = 0;

  function resetTo(pose) {
    state.x = pose.x;
    state.y = pose.y;
    state.alt = pose.alt ?? 0;
    prevWheelOff = [0, 0, 0, 0];
    wheelCurbCooldown = [0, 0, 0, 0];
    wheelsSeeded = false;
    terrainPitch = 0;
    terrainRoll = 0;
    state.vx = 0;
    state.vy = 0;
    state.vz = 0;
    state.yaw = pose.yaw;
    state.yawRate = 0;
    state.gear = 1;
    state.gearLabel = "1";
    state.rpm = spec.idleRpm;
    state.shiftTimer = 0;
    state.frontWheelOmega = 0;
    state.rearWheelOmega = 0;
    state.steerAngle = 0;
    state.heave = 0;
    state.heaveVel = 0;
    state.pitchLean = 0;
    state.pitchVel = 0;
    state.rollLean = 0;
    state.rollVel = 0;
    state.peelOut = 0;
    state.lateralSlip = 0;
    state.drifting = false;
  }

  function stepSub(dt, drive, collision, roadSurfaceMu) {
    const sinY = Math.sin(state.yaw);
    const cosY = Math.cos(state.yaw);

    // Local body-frame velocities: forward (+vFwd) and right (+vRight)
    const vFwd = state.vx * sinY + state.vy * cosY;
    const vRight = state.vx * cosY - state.vy * sinY;
    const absFwd = Math.abs(vFwd);

    // --- 1. Physics-Based Lateral-G Steering Envelope + Caster Self-Aligning Assist ---
    // Real cars can't crank 30 deg of wheel lock at 50 mph without spinning out!
    // Limit max steer by the sustainable lateral-G cornering radius at the current speed.
    const muEnv = spec.tireGripMu * roadSurfaceMu;
    // --- 1. Crisp GTA-Style Speed-Aware Steering Envelope (Responsive on Keyboard & Gamepad!) ---
    // Full steering authority through city cornering speeds; progressively tapers at highway speed
    // so 90-degree Cambridge intersections feel effortless on keyboard without high-speed twitchiness.
    const maxLatAccel = 1.85 * muEnv * GRAVITY;
    const speedSteerCap =
      absFwd > 14
        ? Math.atan((maxLatAccel * spec.wheelbase) / (absFwd * absFwd)) + 0.055
        : spec.maxSteerRad;
    const steerLimit = clamp(speedSteerCap, 0.13, spec.maxSteerRad);

    // Only apply gentle counter-steer assist when genuinely oversteering/sliding (never fighting normal turn-in!)
    const driftBeta = absFwd > 14 ? Math.atan2(vRight, absFwd) : 0;
    const isOversteering = Math.abs(driftBeta) > 0.22;
    const slipAssist =
      isOversteering && !drive.handbrake
        ? clamp(
            Math.sign(driftBeta) * (Math.abs(driftBeta) - 0.22) * (drive.steer === 0 ? 0.55 : 0.22),
            -0.2,
            0.2,
          )
        : 0;

    const targetSteer = clamp(drive.steer * steerLimit + slipAssist, -spec.maxSteerRad, spec.maxSteerRad);
    // Snappy keyboard turn-in & crisp self-centering on release
    const hiSpeedFactor = clamp(absFwd / 85, 0, 1);
    const turnInRate = drive.steer !== 0 ? 10.8 - hiSpeedFactor * 3.4 : 15.0;
    state.steerAngle += (targetSteer - state.steerAngle) * Math.min(1, dt * turnInRate);

    // --- 2. Automatic Transmission & Reverse Selection ---
    let throttleCmd = drive.throttle;
    let brakeCmd = drive.brake;
    let wantsReverse = false;

    if (brakeCmd > 0.05 && vFwd < 1.8 && throttleCmd < 0.05) {
      wantsReverse = true;
    } else if (throttleCmd > 0.05 && vFwd < -1.8) {
      // Pressing gas while rolling backward applies brakes first
      brakeCmd = throttleCmd;
      throttleCmd = 0;
    }

    if (wantsReverse) {
      state.gear = -1;
      throttleCmd = drive.brake;
      brakeCmd = 0;
    } else if (state.gear === -1 && (drive.throttle > 0.05 || vFwd > 0.5)) {
      state.gear = 1;
    }

    if (state.shiftTimer > 0) {
      state.shiftTimer = Math.max(0, state.shiftTimer - dt);
    }

    const gearRatio =
      state.gear === -1 ? -spec.reverseRatio : spec.gearRatios[state.gear - 1] ?? spec.gearRatios[0];
    const totalRatio = Math.abs(gearRatio) * spec.finalDrive;

    // Driven wheel speed determines engine RPM (with clutch slip at low speed)
    const drivenOmega =
      spec.drivetrain === "awd"
        ? 0.5 * (state.frontWheelOmega + state.rearWheelOmega)
        : state.rearWheelOmega;
    const coupledRpm = (Math.abs(drivenOmega) * totalRatio * 60) / (2 * Math.PI);
    const clutchRpm = spec.idleRpm + throttleCmd * (spec.peakTorqueRpm * 0.72 - spec.idleRpm);
    const targetRpm = clamp(Math.max(coupledRpm, clutchRpm, spec.idleRpm), spec.idleRpm, spec.redlineRpm);
    state.rpm += (targetRpm - state.rpm) * Math.min(1, dt * 14);

    // Auto upshift / downshift based on road-speed RPM + redline protection
    if (state.gear > 0 && state.shiftTimer <= 0) {
      const upshiftRpm = spec.redlineRpm * (throttleCmd > 0.7 ? 0.9 : 0.66);
      const downshiftRpm = spec.idleRpm + (spec.redlineRpm - spec.idleRpm) * 0.24;
      const roadRpm = ((absFwd / spec.wheelRadius) * totalRatio * 60) / (2 * Math.PI);
      const hitRedline = state.rpm >= spec.redlineRpm * 0.95 && roadRpm >= upshiftRpm * 0.65;
      if ((roadRpm >= upshiftRpm || hitRedline) && state.gear < spec.gearRatios.length) {
        state.gear++;
        state.shiftTimer = 0.14;
      } else if (roadRpm <= downshiftRpm && state.gear > 1) {
        state.gear--;
        state.shiftTimer = 0.14;
      }
    }
    state.gearLabel = state.gear === -1 ? "R" : absFwd < 0.3 && throttleCmd < 0.02 ? "N" : String(state.gear);

    // --- 3. Engine & Brake Torque at the Wheels ---
    const effThrottle = state.shiftTimer > 0 ? throttleCmd * 0.15 : throttleCmd;
    const revCut = state.rpm >= spec.redlineRpm * 0.985 ? 0.15 : 1.0;
    const speedCap = (state.gear === -1 ? spec.reverseSpeedMph : spec.maxSpeedMph) * MPH_TO_FPS;
    const speedGovernor = absFwd >= speedCap ? 0.0 : 1.0;

    // Gentle sport-mode traction recovery prevents runaway wheelspin traps on straight launches
    // while still allowing crisp 1st-gear peel-outs, wet-road wheelspin & handbrake drifts!
    const prevRearExcess = Math.abs(state.rearWheelOmega * spec.wheelRadius - vFwd);
    const prevRearKappa = prevRearExcess / Math.max(Math.abs(vFwd), 5.0);
    const tcsMod =
      !drive.handbrake && prevRearKappa > 0.38
        ? clamp(1.0 - (prevRearKappa - 0.38) * 0.55, 0.48, 1.0)
        : 1.0;

    const engTorque =
      spec.peakTorqueLbFt *
      engineTorqueFactor(state.rpm, spec.idleRpm, spec.peakTorqueRpm, spec.redlineRpm) *
      effThrottle *
      revCut *
      speedGovernor *
      tcsMod;
    const wheelDriveTorque = engTorque * totalRatio * 0.86 * (state.gear === -1 ? -1 : 1);

    // --- 4. Dynamic Axle Normal Loads (Real Weight Transfer under Acceleration & Braking!) ---
    const totalWeight = spec.massLbs; // lbf
    // Accelerating (+smoothAFwd) shifts weight rearward onto rear tires; braking shifts weight onto front tires!
    const weightShift = clamp(
      (smoothAFwd / GRAVITY) * totalWeight * (spec.cgHeight / spec.wheelbase),
      -totalWeight * 0.26,
      totalWeight * 0.26,
    );
    const fzFront = clamp(totalWeight * spec.frontWeightBias - weightShift, totalWeight * 0.22, totalWeight * 0.78);
    const fzRear = clamp(totalWeight - fzFront, totalWeight * 0.22, totalWeight * 0.78);

    const mu = spec.tireGripMu * roadSurfaceMu;

    // --- 5. Wheel Spin & Longitudinal Tire Forces (True Peel-Outs & Braking Lockup!) ---
    const vRearGround = vFwd;
    const vFrontGround = vFwd;

    const frontDriveTorque = spec.drivetrain === "awd" ? wheelDriveTorque * 0.42 : 0;
    const rearDriveTorque = spec.drivetrain === "awd" ? wheelDriveTorque * 0.58 : wheelDriveTorque;

    const frontBrakeT = spec.brakeForceLbs * 0.56 * brakeCmd * spec.wheelRadius;
    const rearBrakeT =
      spec.brakeForceLbs * (drive.handbrake ? 0.95 : 0.28 * brakeCmd) * spec.wheelRadius;

    const solveAxleLong = (omega, vGround, driveT, brakeT, fz, isHandbraked) => {
      const denom = Math.max(Math.abs(vGround), 3.2);
      const kappa = clamp((omega * spec.wheelRadius - vGround) / denom, -2.5, 2.5);
      const maxTractionLbf = mu * fz;
      const fxTire = pacejkaLongitudinal(kappa) * maxTractionLbf;

      // Wheel angular acceleration from drive torque - road reaction torque - brake torque
      let netT = driveT - fxTire * spec.wheelRadius;
      const rollingLoss = omega * 4.5;
      netT -= rollingLoss;

      let nextOmega = omega + (netT / wheelInertia) * dt;
      // Apply brake clamping: Handbrake locks rear wheels for drifts; Service brakes use electronic ABS!
      if (isHandbraked) {
        nextOmega = 0;
      } else if (brakeT > 0.1) {
        const decel = (brakeT / wheelInertia) * dt;
        if (Math.abs(nextOmega) <= decel) nextOmega = 0;
        else nextOmega -= Math.sign(nextOmega) * decel;

        // Electronic Anti-Lock Braking System (ABS): modulates wheel speed right at peak braking grip
        // (~11% slip) above 3 mph so you get firm, controlled stops with full steering and ZERO skidding!
        if (Math.abs(vGround) > 4.5) {
          const absMinOmega = (vGround * (1 - 0.11 * brakeCmd)) / spec.wheelRadius;
          if (vGround > 0 && nextOmega < absMinOmega) nextOmega = absMinOmega;
          else if (vGround < 0 && nextOmega > absMinOmega) nextOmega = absMinOmega;
        }
      }

      // Cap wheel omega near current gear's redline + modest burnout overspeed so peel-outs look & sound real
      const gearMaxOmega = ((spec.redlineRpm / Math.max(1, totalRatio)) * 2 * Math.PI) / 60;
      const maxOmega = Math.min((spec.maxSpeedMph * MPH_TO_FPS * 1.35) / spec.wheelRadius, gearMaxOmega * 1.18);
      nextOmega = clamp(nextOmega, -maxOmega * 0.45, maxOmega);

      // Recompute final longitudinal tire force with clamped omega
      const finalKappa = clamp((nextOmega * spec.wheelRadius - vGround) / denom, -2.5, 2.5);
      let fxFinal = pacejkaLongitudinal(finalKappa) * maxTractionLbf;
      if (isHandbraked && Math.abs(vGround) > 0.3) {
        // Locked sliding tire (lower dynamic friction ~0.78*mu)
        fxFinal = -Math.sign(vGround) * maxTractionLbf * 0.78;
      } else if (!isHandbraked && brakeT > 0.1 && Math.abs(vGround) > 0.4) {
        // Smooth, progressive ABS service braking force (max ~0.82G dry, never overly abrupt)
        const absBrakeMax = maxTractionLbf * 0.82 * brakeCmd;
        fxFinal = clamp(fxFinal, -absBrakeMax, absBrakeMax);
      }
      return { omega: nextOmega, fx: fxFinal, slip: Math.abs(finalKappa) };
    };

    const frontLong = solveAxleLong(
      state.frontWheelOmega,
      vFrontGround,
      frontDriveTorque,
      frontBrakeT,
      fzFront,
      false,
    );
    const rearLong = solveAxleLong(
      state.rearWheelOmega,
      vRearGround,
      rearDriveTorque,
      rearBrakeT,
      fzRear,
      drive.handbrake,
    );
    state.frontWheelOmega = frontLong.omega;
    state.rearWheelOmega = rearLong.omega;

    // --- 6. Lateral Tire Forces (Pacejka Slip Angles + Friction Circle Combined Slip!) ---
    // Low-speed stability blend avoids atan2 singularity near 0 ft/s
    const speedBlend = clamp(absFwd / 4.5, 0, 1);
    const vLatFront = vRight + state.yawRate * lFront;
    const vLatRear = vRight - state.yawRate * lRear;

    const alphaFront =
      absFwd > 0.4
        ? Math.atan2(vLatFront, Math.max(absFwd, 2.8)) - state.steerAngle * Math.sign(vFwd || 1)
        : 0;
    const alphaRear = absFwd > 0.4 ? Math.atan2(vLatRear, Math.max(absFwd, 2.8)) : 0;

    // Friction circle: combined longitudinal + lateral grip ellipse (planted street-car balance!)
    const frontLongRatio = clamp(Math.abs(frontLong.fx) / Math.max(1, mu * fzFront), 0, 0.85);
    const rearLongRatio = clamp(
      Math.abs(rearLong.fx) / Math.max(1, mu * fzRear) + (drive.handbrake ? 0.45 : 0),
      0,
      drive.handbrake ? 0.94 : 0.84,
    );
    // GTA-style responsive city cornering bite: crisp lateral authority (~1.78G dry) to carve 90° Cambridge
    // street corners cleanly in ~1.1s on keyboard while still sliding smoothly on handbrake or rain!
    const frontLatCap = mu * fzFront * 1.82 * Math.sqrt(Math.max(0.32, 1 - frontLongRatio * frontLongRatio));
    const rearLatCap =
      mu *
      fzRear *
      1.74 *
      Math.sqrt(Math.max(0.22, 1 - rearLongRatio * rearLongRatio)) *
      (drive.handbrake ? 0.32 : 1.0);

    let fyFront = -pacejkaLateral(alphaFront, spec.tireCornerStiff * 1.25) * frontLatCap * speedBlend;
    let fyRear = -pacejkaLateral(alphaRear, spec.tireCornerStiff * 1.2) * rearLatCap * speedBlend;

    // Light yaw damping while actively turning (never fights your steering!), crisper damping when straightening out
    const dampCoeff = absFwd <= 8 ? 3.0 : drive.steer !== 0 ? 0.18 : 3.0;
    const yawDampTorque = -state.yawRate * inertiaYaw * dampCoeff;

    // Low-speed kinematic damping so stopped/creeping vehicles don't drift sideways
    if (absFwd < 4.5) {
      const lowDamp = (1 - speedBlend) * massSlugs * 9.0;
      fyFront -= vLatFront * lowDamp * 0.5;
      fyRear -= vLatRear * lowDamp * 0.5;
    }

    // --- 7. Aerodynamic Drag & Rolling Resistance ---
    const fAero = 0.5 * AIR_DENSITY_SLUGS * spec.dragCoeff * spec.frontalAreaSqFt * vFwd * absFwd;
    const fRoll = Math.sign(vFwd) * totalWeight * 0.015 * Math.min(1, absFwd * 0.8);

    // --- 8. Sum Forces & Yaw Torque (lbf -> ft/s^2 via massSlugs) ---
    const cosS = Math.cos(state.steerAngle);
    const sinS = Math.sin(state.steerAngle);
    // Real hill grade gravity component (terrainPitch < 0 uphill -> pulls slightly back)
    const fGrade = totalWeight * Math.sin(terrainPitch);
    const totalFx = frontLong.fx * cosS - fyFront * sinS + rearLong.fx - fAero - fRoll + fGrade;
    const totalFy = frontLong.fx * sinS + fyFront * cosS + fyRear;
    const totalMz = (frontLong.fx * sinS + fyFront * cosS) * lFront - fyRear * lRear + yawDampTorque;

    const aFwd = totalFx / massSlugs;
    const aRight = totalFy / massSlugs;
    const yawAccel = totalMz / inertiaYaw;
    smoothAFwd += (aFwd - smoothAFwd) * Math.min(1, dt * 16);

    // Integrate local velocities (including centripetal coupling: dv_right += -yawRate * vFwd)
    let nextVFwd = vFwd + (aFwd + state.yawRate * vRight) * dt;
    let nextVRight = vRight + (aRight - state.yawRate * vFwd) * dt;
    let nextYawRate = state.yawRate + yawAccel * dt;

    // Natural steering yaw at very low crawling speed (< 5 ft/s)
    if (absFwd < 6 && absFwd > 0.15) {
      const kinYaw = (vFwd / spec.wheelbase) * Math.tan(state.steerAngle);
      const w = 1 - clamp(absFwd / 6, 0, 1);
      nextYawRate = nextYawRate * (1 - w) + kinYaw * w;
    }
    // Gentle angular damping at standstill
    if (absFwd < 0.4 && Math.abs(throttleCmd) < 0.05) {
      nextVFwd *= Math.exp(-8 * dt);
      nextVRight *= Math.exp(-10 * dt);
      nextYawRate *= Math.exp(-12 * dt);
    }

    state.yaw += nextYawRate * dt;
    state.yawRate = nextYawRate;

    const nSin = Math.sin(state.yaw);
    const nCos = Math.cos(state.yaw);
    state.vx = nextVFwd * nSin + nextVRight * nCos;
    state.vy = nextVFwd * nCos - nextVRight * nSin;

    // --- 9. Position Integration & Collisions (Buildings, Fences, Guardrails, Walls & Trees!) ---
    const nextX = state.x + state.vx * dt;
    const nextY = state.y + state.vy * dt;
    let impactSpeed = 0;
    let joltPitch = 0;
    let joltRoll = 0;

    if (collision) {
      const res = collision.resolveVehicle(
        nextX,
        nextY,
        state.vx,
        state.vy,
        state.yaw,
        state.yawRate,
        spec.length * 0.5,
        spec.width * 0.5,
        massSlugs / Math.max(100, inertiaYaw),
      );
      state.x = res.x;
      state.y = res.y;
      state.vx = res.vx;
      state.vy = res.vy;
      state.yawRate = res.yawRate;
      impactSpeed = res.impactSpeed;
      joltPitch = res.joltPitch;
      joltRoll = res.joltRoll;
      if (res.hitKind) state.lastHitKind = res.hitKind;
      if (res.sparkIntensity > state.sparkIntensity) {
        state.sparkIntensity = res.sparkIntensity;
        state.sparkX = res.sparkX;
        state.sparkY = res.sparkY;
      }
    } else {
      state.x = nextX;
      state.y = nextY;
    }

    // --- 10. Spring-Damper Suspension ODE (Heave, Pitch Squat/Dive, Corner Roll + Road Texture!) ---
    roadBumpPhase += absFwd * dt * 0.28;
    const roadMicro =
      absFwd > 2
        ? (Math.sin(roadBumpPhase * 1.9) * 0.45 + Math.sin(roadBumpPhase * 4.3) * 0.25) *
          Math.min(1, absFwd / 35)
        : 0;

    // Target static equilibrium angles driven by real accelerations, CG height & 4-wheel curb straddling
    const eqPitch = clamp((-aFwd / GRAVITY) * (spec.cgHeight / spec.wheelbase) * 0.34 + terrainPitch, -0.16, 0.16);
    const eqRoll = clamp((aRight / GRAVITY) * (spec.cgHeight / spec.track) * 0.38 + terrainRoll, -0.18, 0.18);

    // Inject collision impact jolts into suspension velocity
    if (impactSpeed > 4) {
      state.pitchVel += joltPitch * 0.85;
      state.rollVel += joltRoll * 0.85;
      state.heaveVel += Math.min(2.2, impactSpeed * 0.055);
    }

    // Spring-damper integration: x'' = k*(target - x) - c*x'
    const ddPitch = spec.suspStiffPitch * (eqPitch - state.pitchLean) - spec.suspDampPitch * state.pitchVel;
    state.pitchVel += ddPitch * dt;
    state.pitchLean = clamp(state.pitchLean + state.pitchVel * dt, -0.18, 0.18);

    const ddRoll = spec.suspStiffRoll * (eqRoll - state.rollLean) - spec.suspDampRoll * state.rollVel;
    state.rollVel += ddRoll * dt;
    state.rollLean = clamp(state.rollLean + state.rollVel * dt, -0.2, 0.2);

    const eqHeave = roadMicro * 0.045 - Math.abs(eqPitch) * 0.25;
    const ddHeave = spec.suspStiffHeave * (eqHeave - state.heave) - spec.suspDampHeave * state.heaveVel;
    state.heaveVel += ddHeave * dt;
    state.heave = clamp(state.heave + state.heaveVel * dt, -0.42, 0.42);

    // --- 11. Telemetry & Tire Slip Signals ---
    state.forwardSpeed = state.vx * nSin + state.vy * nCos;
    state.lateralSpeed = state.vx * nCos - state.vy * nSin;
    state.speedMph = Math.hypot(state.vx, state.vy) * FPS_TO_MPH;
    state.braking = brakeCmd > 0.08 || drive.handbrake;

    // Peel-out / burnout intensity: requires BOTH genuine wheelspin overspeed AND significant slip ratio
    // so normal crisp acceleration in 2nd-6th gear grips cleanly without endless smoke!
    const rearExcessSpeed = Math.abs(state.rearWheelOmega * spec.wheelRadius - state.forwardSpeed);
    const slipRatioRear = rearExcessSpeed / Math.max(Math.abs(state.forwardSpeed), 8.0);
    const peelOutNow =
      throttleCmd > 0.4 && rearExcessSpeed > 8.0 && slipRatioRear > 0.26
        ? clamp((slipRatioRear - 0.24) / 0.65, 0, 1)
        : 0;
    const latSlipNow =
      state.speedMph > 10
        ? clamp((Math.max(Math.abs(alphaRear), Math.abs(alphaFront)) - 0.19) / 0.45, 0, 1)
        : 0;
    // ABS prevents wheel lockup on normal service braking — only Space handbrake locks rear wheels!
    const brakeLockNow = Boolean(drive.handbrake && state.speedMph > 8);

    state.peelOut = peelOutNow;
    state.lateralSlip = latSlipNow;
    state.frontSlip = frontLong.slip;
    state.rearSlip = Math.max(rearLong.slip, peelOutNow, latSlipNow);
    state.wheelLock = brakeLockNow;
    state.drifting = peelOutNow > 0.2 || latSlipNow > 0.22 || brakeLockNow;
    state.rpmNorm = clamp((state.rpm - spec.idleRpm) / Math.max(1, spec.redlineRpm - spec.idleRpm), 0, 1);

    return impactSpeed;
  }

  function step(dt, input, collision, roadSurfaceMu = 1.0) {
    const drive = input || { throttle: 0, brake: 0, steer: 0, handbrake: false };
    state.roadMu = roadSurfaceMu;
    state.sparkIntensity = 0;
    // 4 substeps per frame (~240 Hz) keeps stiff tire & spring-damper ODEs rock-solid!
    const subSteps = 4;
    const subDt = dt / subSteps;
    let peakImpact = 0;
    for (let s = 0; s < subSteps; s++) {
      const imp = stepSub(subDt, drive, collision, roadSurfaceMu);
      if (imp > peakImpact) peakImpact = imp;
    }

    // 4-wheel surface elevation & real 5-inch granite curb step / resistance / suspension bump!
    if (collision && typeof collision.getGroundHeight === "function") {
      const sinY = Math.sin(state.yaw);
      const cosY = Math.cos(state.yaw);
      const halfTrack = spec.track * 0.5;
      const wheels = [
        [lFront, -halfTrack], // FL
        [lFront, halfTrack], // FR
        [-lRear, -halfTrack], // RL
        [-lRear, halfTrack], // RR
      ];
      const curH = [0, 0, 0, 0];
      const curOff = [0, 0, 0, 0];
      const spd = Math.hypot(state.vx, state.vy);
      let climbed = false;
      let dropped = false;
      let curbDeflected = false;

      for (let i = 0; i < 4; i++) {
        if (wheelCurbCooldown[i] > 0) wheelCurbCooldown[i] = Math.max(0, wheelCurbCooldown[i] - dt);
        const [lf, lr] = wheels[i];
        const wx = state.x + sinY * lf + cosY * lr;
        const wy = state.y + cosY * lf - sinY * lr;
        const h = collision.getGroundHeight(wx, wy);
        const off =
          typeof collision.getSurfaceOffset === "function" ? collision.getSurfaceOffset(wx, wy) : h;
        curH[i] = h;
        curOff[i] = off;

        if (!wheelsSeeded) continue;

        // ONLY treat road (<= 0.08 ft) -> raised sidewalk/island (>= 0.35 ft) at a mapped curb as a curb step!
        // Uses local surface offset so 5-inch granite curbs feel identical on hills and flat streets!
        const isTrueCurbStepUp = prevWheelOff[i] <= 0.08 && off >= 0.35 && wheelCurbCooldown[i] <= 0;
        const isTrueCurbStepDown = prevWheelOff[i] >= 0.35 && off <= 0.08 && wheelCurbCooldown[i] <= 0;

        if (isTrueCurbStepUp) {
          const cb = collision.probeCurb ? collision.probeCurb(wx, wy, 2.2) : null;
          // Slow creeping brush against a real granite curb gently resists; throttle climbs right over it
          if (!curbDeflected && cb && spd < 4.0 && (drive.throttle || 0) < 0.25) {
            const vn = state.vx * cb.nx + state.vy * cb.ny;
            if (vn < 0) {
              state.x += cb.nx * 0.14;
              state.y += cb.ny * 0.14;
              state.vx -= 1.02 * vn * cb.nx;
              state.vy -= 1.02 * vn * cb.ny;
              curOff[i] = prevWheelOff[i];
              curH[i] = h - off + curOff[i];
              curbDeflected = true;
              continue;
            }
          }
          // Climbing / jumping up the 5-inch granite curb: crisp suspension kick + tire thud!
          climbed = true;
          wheelCurbCooldown[i] = 0.35;
          const kick = 0.38 + Math.min(0.85, spd * 0.015);
          state.heaveVel += Math.min(1.4, 0.42 + spd * 0.028);
          state.pitchVel += (i < 2 ? -1 : 1) * kick;
          state.rollVel += (i % 2 === 0 ? 1 : -1) * kick * 0.8;
        } else if (isTrueCurbStepDown) {
          dropped = true;
          wheelCurbCooldown[i] = 0.35;
          state.heaveVel -= Math.min(1.1, 0.34 + spd * 0.02);
          state.pitchVel += (i < 2 ? 1 : -1) * (0.24 + Math.min(0.5, spd * 0.01));
        }
      }

      if (climbed) {
        state.vx *= 0.975;
        state.vy *= 0.975;
        state.lastHitKind = "curb";
        const curbThud = Math.min(14, 6.2 + spd * 0.18);
        if (curbThud > peakImpact) peakImpact = curbThud;
      } else if (dropped) {
        const dropThud = Math.min(10, 4.2 + spd * 0.14);
        if (dropThud > peakImpact) peakImpact = dropThud;
      }

      prevWheelOff = curOff;
      const targetAlt = (curH[0] + curH[1] + curH[2] + curH[3]) * 0.25;
      if (!wheelsSeeded) {
        state.alt = targetAlt;
        wheelsSeeded = true;
      } else {
        const followRate = targetAlt > state.alt ? 22 : 16;
        state.alt += (targetAlt - state.alt) * Math.min(1, dt * followRate);
      }

      const hFront = (curH[0] + curH[1]) * 0.5;
      const hRear = (curH[2] + curH[3]) * 0.5;
      const hLeft = (curH[0] + curH[2]) * 0.5;
      const hRight = (curH[1] + curH[3]) * 0.5;
      terrainPitch = clamp(-(hFront - hRear) / Math.max(4, spec.wheelbase), -0.18, 0.18);
      terrainRoll = clamp((hRight - hLeft) / Math.max(3, spec.track), -0.16, 0.16);
    }

    state.impactSpeed = peakImpact;
    // Tactile GTA camera micro-shake on impacts & curb hits (decays smoothly)
    const hitShake = peakImpact > 5 ? clamp((peakImpact - 4) * 0.022, 0, 0.9) : 0;
    state.shakeIntensity = Math.max(hitShake, state.shakeIntensity * Math.exp(-9.5 * dt));
  }

  function applyToObject(obj) {
    obj.position.set(state.x, state.alt, -state.y);
    obj.rotation.set(0, -state.yaw, 0, "YXZ");
  }

  return { state, step, resetTo, applyToObject };
}

export function createDronePhysics(spec, spawn) {
  const state = {
    category: "drone",
    flightMode: "stabilized",
    x: spawn.x,
    y: spawn.y,
    alt: (spawn.alt ?? 0) + 14,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: spawn.yaw,
    pitch: 0,
    roll: 0,
    quaternion: new T.Quaternion().setFromEuler(new T.Euler(0, -spawn.yaw, 0, "YXZ")),
    speedMph: 0,
    thrustNorm: 0.4,
    onGround: false,
    onRoof: false,
    impactSpeed: 0,
  };

  const tmpEuler = new T.Euler(0, 0, 0, "YXZ");
  const tmpUp = new T.Vector3();
  const tmpQDelta = new T.Quaternion();
  const axisPitch = new T.Vector3(1, 0, 0);
  const axisYaw = new T.Vector3(0, 1, 0);
  const axisRoll = new T.Vector3(0, 0, 1);

  function resetTo(pose, hoverAlt = 18) {
    state.x = pose.x;
    state.y = pose.y;
    state.alt = (pose.alt ?? 0) + hoverAlt;
    state.vx = 0;
    state.vy = 0;
    state.vz = 0;
    state.yaw = pose.yaw;
    state.pitch = 0;
    state.roll = 0;
    state.quaternion.setFromEuler(new T.Euler(0, -pose.yaw, 0, "YXZ"));
    state.onGround = false;
    state.onRoof = false;
  }

  function toggleFlightMode() {
    if (state.flightMode === "stabilized") {
      state.flightMode = "acro";
      state.quaternion.setFromEuler(new T.Euler(-state.pitch, -state.yaw, -state.roll, "YXZ"));
    } else {
      state.flightMode = "stabilized";
      tmpEuler.setFromQuaternion(state.quaternion, "YXZ");
      state.yaw = -tmpEuler.y;
      state.pitch = 0;
      state.roll = 0;
      state.quaternion.setFromEuler(new T.Euler(0, -state.yaw, 0, "YXZ"));
    }
    return state.flightMode;
  }

  function step(dt, input, collision) {
    const cmd = input || { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
    const prevX = state.x;
    const prevY = state.y;
    const prevAlt = state.alt;

    if (state.flightMode === "stabilized") {
      state.yaw += cmd.yaw * spec.yawRate * dt;

      const targetPitch = cmd.pitch * spec.maxTiltRad;
      const targetRoll = cmd.roll * spec.maxTiltRad;
      state.pitch += (targetPitch - state.pitch) * Math.min(1, dt * 8.5);
      state.roll += (targetRoll - state.roll) * Math.min(1, dt * 8.5);

      const sinY = Math.sin(state.yaw);
      const cosY = Math.cos(state.yaw);
      const desiredVx = (cmd.pitch * sinY + cmd.roll * cosY) * spec.maxSpeedFps;
      const desiredVy = (cmd.pitch * cosY - cmd.roll * sinY) * spec.maxSpeedFps;
      const desiredVz = cmd.throttle * spec.verticalSpeedFps;

      const horizAccel = cmd.pitch || cmd.roll ? 3.8 : 2.6;
      const vertAccel = cmd.throttle !== 0 ? 5.2 : 4.2;
      state.vx += (desiredVx - state.vx) * Math.min(1, dt * horizAccel);
      state.vy += (desiredVy - state.vy) * Math.min(1, dt * horizAccel);
      state.vz += (desiredVz - state.vz) * Math.min(1, dt * vertAccel);

      state.quaternion.setFromEuler(new T.Euler(-state.pitch, -state.yaw, -state.roll, "YXZ"));
      state.thrustNorm = clamp(
        0.35 + Math.abs(cmd.throttle) * 0.35 + Math.hypot(cmd.pitch, cmd.roll) * 0.25,
        0.18,
        1.0,
      );
    } else {
      const rate = spec.acroRate;
      const dPitch = -cmd.pitch * rate * dt;
      const dYaw = -cmd.yaw * spec.yawRate * dt;
      const dRoll = -cmd.roll * rate * dt;

      tmpQDelta.setFromAxisAngle(axisYaw, dYaw);
      state.quaternion.multiply(tmpQDelta);
      tmpQDelta.setFromAxisAngle(axisPitch, dPitch);
      state.quaternion.multiply(tmpQDelta);
      tmpQDelta.setFromAxisAngle(axisRoll, dRoll);
      state.quaternion.multiply(tmpQDelta);
      state.quaternion.normalize();

      const throttle01 = clamp(0.5 + cmd.throttle * 0.5, 0.05, 1.0);
      const thrustAcc = throttle01 * GRAVITY * spec.acroThrustG;

      tmpUp.set(0, 1, 0).applyQuaternion(state.quaternion);
      const ax = tmpUp.x * thrustAcc;
      const ay = -tmpUp.z * thrustAcc;
      const az = tmpUp.y * thrustAcc - GRAVITY;

      const drag = 0.42;
      state.vx += (ax - state.vx * drag) * dt;
      state.vy += (ay - state.vy * drag) * dt;
      state.vz += (az - state.vz * drag) * dt;

      tmpEuler.setFromQuaternion(state.quaternion, "YXZ");
      state.yaw = -tmpEuler.y;
      state.pitch = -tmpEuler.x;
      state.roll = -tmpEuler.z;
      state.thrustNorm = throttle01;
    }

    const nextX = state.x + state.vx * dt;
    const nextY = state.y + state.vy * dt;
    const nextAlt = Math.min(720, state.alt + state.vz * dt);

    if (collision) {
      const res = collision.resolveDrone(
        prevX,
        prevY,
        prevAlt,
        nextX,
        nextY,
        nextAlt,
        state.vx,
        state.vy,
        state.vz,
        spec.radius,
      );
      state.x = res.x;
      state.y = res.y;
      state.alt = res.alt;
      state.vx = res.vx;
      state.vy = res.vy;
      state.vz = res.vz;
      state.onGround = res.onGround;
      state.onRoof = res.onRoof;
      state.impactSpeed = res.impactSpeed;
      if (res.onGround) {
        state.vx *= Math.exp(-5.0 * dt);
        state.vy *= Math.exp(-5.0 * dt);
      }
    } else {
      state.x = nextX;
      state.y = nextY;
      state.alt = Math.max(spec.radius, nextAlt);
      state.onGround = state.alt <= spec.radius + 0.05;
      state.onRoof = false;
      state.impactSpeed = 0;
    }

    state.speedMph = Math.hypot(state.vx, state.vy, state.vz) * FPS_TO_MPH;
  }

  function applyToObject(obj) {
    obj.position.set(state.x, state.alt, -state.y);
    obj.quaternion.copy(state.quaternion);
  }

  return { state, step, resetTo, toggleFlightMode, applyToObject };
}
