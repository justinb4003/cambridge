// Empirical Cambridge, MA Vehicular, Cyclist & Pedestrian Demand Model.
// Calibrated to:
// - Open Cambridge Hampshire St @ Prospect St counts (Apr 26, 2023: 1,357 motor/hr, 455 bikes/hr, 481 peds/hr)
// - City of Cambridge Open Data (Miovision traffic/ped counts & Broadway Eco-Totem bike counter)
// - MassDOT U3 / U4-U7 urban arterial 24-hour & seasonal factors
// - Neighborhood square profiles (Harvard Sq, Central Sq, Kendall/MIT, Porter Sq, Inman Sq, Alewife, Residential)

const ZONES = [
  { id: "harvard", label: "Harvard Square", x: -1872, y: -1612, radius: 1650, pedBase: 19000, bikeBoost: 1.4 },
  { id: "central", label: "Central Square", x: 2187, y: -4507, radius: 1650, pedBase: 16500, bikeBoost: 1.35 },
  { id: "kendall", label: "Kendall Sq / MIT", x: 5950, y: -5650, radius: 2200, pedBase: 17500, bikeBoost: 1.55 },
  { id: "inman", label: "Inman / Hampshire", x: 4000, y: -2600, radius: 1400, pedBase: 8500, bikeBoost: 1.8 },
  { id: "porter", label: "Porter Square", x: -3100, y: 3200, radius: 1500, pedBase: 9000, bikeBoost: 1.2 },
  { id: "alewife", label: "Alewife / Fresh Pond", x: -9450, y: 5621, radius: 2400, pedBase: 4800, bikeBoost: 1.1 },
];

// Real Cambridge arterial AADTs (2-way vehicles/day)
const CORRIDOR_AADT = [
  [/alewife brook/i, 48000],
  [/memorial dr/i, 26500],
  [/fresh pond pkwy/i, 24000],
  [/o'?brien hwy|land blvd/i, 25000],
  [/massachusetts ave|mass ave/i, 19500],
  [/mt\.?\s*auburn|mount auburn/i, 18500],
  [/concord ave|concord tpk/i, 17500],
  [/first st|cambridge pkwy/i, 15000],
  [/cambridge st|hampshire st|prospect st|main st|binney st/i, 12000],
  [/broadway|river st|western ave|vassar st|jfk st|brattle st|brookline st/i, 9500],
];

// 24-hour fraction curves (index 0..23 = hour of day, sums ~1.0)
// Motor vehicles — MassDOT U3/U4 urban arterial weekday vs weekend
const MOTOR_WEEKDAY = [
  0.011, 0.007, 0.005, 0.005, 0.007, 0.016, 0.038, 0.072,
  0.084, 0.066, 0.054, 0.055, 0.058, 0.057, 0.061, 0.072,
  0.086, 0.092, 0.068, 0.046, 0.033, 0.025, 0.019, 0.014,
];
const MOTOR_WEEKEND = [
  0.018, 0.012, 0.008, 0.006, 0.005, 0.008, 0.015, 0.028,
  0.044, 0.058, 0.069, 0.077, 0.081, 0.082, 0.080, 0.078,
  0.074, 0.068, 0.058, 0.047, 0.036, 0.029, 0.022, 0.017,
];

// Bike hourly curve (strong AM/PM commute peaks on weekdays, midday weekend)
const BIKE_WEEKDAY = [
  0.005, 0.003, 0.002, 0.002, 0.004, 0.012, 0.036, 0.095,
  0.145, 0.085, 0.045, 0.044, 0.052, 0.048, 0.052, 0.068,
  0.105, 0.132, 0.074, 0.038, 0.022, 0.014, 0.009, 0.006,
];
const BIKE_WEEKEND = [
  0.008, 0.005, 0.003, 0.002, 0.002, 0.005, 0.014, 0.035,
  0.058, 0.078, 0.092, 0.098, 0.102, 0.098, 0.094, 0.085,
  0.072, 0.058, 0.042, 0.026, 0.016, 0.010, 0.008, 0.006,
];

// Neighborhood-specific pedestrian 24-hour profiles
const PED_PROFILES = {
  kendall: {
    weekday: [
      0.004, 0.002, 0.002, 0.002, 0.003, 0.008, 0.022, 0.062,
      0.115, 0.098, 0.062, 0.072, 0.108, 0.095, 0.064, 0.068,
      0.092, 0.105, 0.058, 0.028, 0.014, 0.009, 0.006, 0.004,
    ],
    weekendScale: 0.4,
  },
  harvard: {
    weekday: [
      0.008, 0.005, 0.003, 0.002, 0.003, 0.006, 0.015, 0.038,
      0.068, 0.076, 0.074, 0.082, 0.092, 0.088, 0.084, 0.082,
      0.078, 0.072, 0.058, 0.046, 0.035, 0.025, 0.018, 0.012,
    ],
    weekendScale: 1.15,
  },
  central: {
    weekday: [
      0.015, 0.009, 0.005, 0.003, 0.004, 0.008, 0.022, 0.055,
      0.078, 0.064, 0.052, 0.058, 0.068, 0.064, 0.058, 0.064,
      0.076, 0.086, 0.078, 0.068, 0.058, 0.048, 0.038, 0.025,
    ],
    weekendScale: 0.92,
    nightlifeBoost: true,
  },
  default: {
    weekday: [
      0.006, 0.004, 0.002, 0.002, 0.003, 0.008, 0.022, 0.058,
      0.082, 0.062, 0.054, 0.060, 0.072, 0.068, 0.062, 0.068,
      0.080, 0.090, 0.074, 0.054, 0.036, 0.022, 0.014, 0.009,
    ],
    weekendScale: 0.85,
  },
};

function interp24(arr, hourFloat) {
  const h = ((hourFloat % 24) + 24) % 24;
  const i0 = Math.floor(h);
  const i1 = (i0 + 1) % 24;
  const f = h - i0;
  return arr[i0] * (1 - f) + arr[i1] * f;
}

export function isMajorUSHoliday(date) {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const dow = date.getDay();
  if (m === 1 && d === 1) return "New Year's Day";
  if (m === 7 && d === 4) return "Independence Day";
  if (m === 12 && d === 25) return "Christmas Day";
  if (m === 12 && d === 24) return "Christmas Eve";
  if (m === 11 && dow === 4 && d >= 22 && d <= 28) return "Thanksgiving";
  if (m === 5 && dow === 1 && d >= 25) return "Memorial Day";
  if (m === 9 && dow === 1 && d <= 7) return "Labor Day";
  return null;
}

export function classifyZone(x, y) {
  let best = { id: "residential", label: "Residential Cambridge", pedBase: 650, bikeBoost: 0.7, weight: 0 };
  for (const z of ZONES) {
    const dist = Math.hypot(x - z.x, y - z.y);
    if (dist < z.radius) {
      const w = 1 - dist / z.radius;
      if (w > best.weight) best = { ...z, weight: w };
    }
  }
  return best;
}

export function corridorDailyMotor(streetName, majorRoadClass) {
  if (streetName) {
    for (const [re, aadt] of CORRIDOR_AADT) {
      if (re.test(streetName)) return aadt;
    }
  }
  if (majorRoadClass === 1) return 20000;
  if (majorRoadClass === 2) return 7500;
  return 900;
}

// Compute complete empirical traffic & pedestrian demand state for a location + Date + weather
export function estimateCambridgeTraffic(x, y, date = new Date(), weather = "day") {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const month = safeDate.getMonth(); // 0..11
  const dow = safeDate.getDay(); // 0=Sun..6=Sat
  const hourFloat = safeDate.getHours() + safeDate.getMinutes() / 60;
  const isWeekend = dow === 0 || dow === 6;
  const isFriSatNight = (dow === 5 || dow === 6) && (hourFloat >= 19 || hourFloat < 2);
  const holiday = isMajorUSHoliday(safeDate);
  const zone = classifyZone(x, y);

  // Seasonal curves (Cambridge Eco-Totem & MassDOT Boston U3)
  const seasonAngle = ((month - 1) / 12) * Math.PI * 2; // trough Feb, peak Aug
  const motorSeason = 0.96 + 0.05 * Math.sin(seasonAngle - Math.PI / 2);
  const bikeSeason = 0.88 + 0.42 * Math.sin(seasonAngle - Math.PI / 2); // ~0.46 winter -> ~1.30 late summer
  const pedSeason = 0.94 + 0.24 * Math.sin(seasonAngle - Math.PI / 2); // ~0.70 winter -> ~1.18 summer

  // Harvard / MIT academic semester factor (Sep-mid Dec, late Jan-mid May)
  const dayOfMonth = safeDate.getDate();
  const isSemester =
    (month >= 8 && (month < 11 || dayOfMonth <= 18)) ||
    (month >= 1 && month <= 4) ||
    (month === 0 && dayOfMonth >= 22);
  const academicPed =
    zone.id === "harvard" || zone.id === "kendall" || zone.id === "central"
      ? isSemester
        ? 1.12
        : zone.id === "harvard" && month >= 5 && month <= 7
          ? 0.96 // summer tourists partially offset students
          : 0.78
      : 1.0;

  // Weather damping
  const isRain = weather === "rain";
  const weatherMotor = isRain ? 0.96 : 1.0;
  const weatherBike = isRain ? 0.42 : 1.0;
  const weatherPed = isRain ? 0.56 : 1.0;

  // Holiday suppression (Christmas / Thanksgiving / New Year's are noticeably quieter)
  const holidayMotor = holiday === "Christmas Day" || holiday === "Thanksgiving" ? 0.42 : holiday ? 0.68 : 1.0;
  const holidayPed = holiday === "Christmas Day" || holiday === "Thanksgiving" ? 0.34 : holiday ? 0.72 : 1.0;

  // Day-of-week motor scalar (Fri slightly higher, Sun quietest)
  const dowMotor = [0.68, 0.96, 1.0, 1.02, 1.04, 1.07, 0.78][dow];

  // Hourly factors
  const motorHr = interp24(isWeekend || holiday ? MOTOR_WEEKEND : MOTOR_WEEKDAY, hourFloat);
  const bikeHr = interp24(isWeekend || holiday ? BIKE_WEEKEND : BIKE_WEEKDAY, hourFloat);

  const pedProf = PED_PROFILES[zone.id] || PED_PROFILES.default;
  let pedHr = interp24(pedProf.weekday, hourFloat);
  let pedDayScale = isWeekend ? pedProf.weekendScale : 1.0;
  if (pedProf.nightlifeBoost && isFriSatNight && !holiday) {
    pedHr = Math.max(pedHr, 0.068);
  }
  // Harvard Sq top-of-hour class-change pulse (e.g. :55 - :08 during weekday daytime)
  const mins = safeDate.getMinutes();
  if (
    zone.id === "harvard" &&
    !isWeekend &&
    !holiday &&
    isSemester &&
    hourFloat >= 9 &&
    hourFloat <= 16.5 &&
    (mins >= 55 || mins <= 8)
  ) {
    pedHr *= 1.25;
  }

  // Normalized 0..1 intensity indices (1.0 ≈ peak weekday rush hour in Central/Harvard Sq)
  const motorIndex = Math.min(1.25, (motorHr / 0.088) * dowMotor * motorSeason * weatherMotor * holidayMotor);
  const bikeIndex = Math.min(
    1.35,
    (bikeHr / 0.13) * (isWeekend ? 0.65 : 1.0) * bikeSeason * weatherBike * holidayPed * zone.bikeBoost,
  );
  const pedIndex = Math.min(
    1.35,
    (pedHr / 0.085) * (zone.pedBase / 16000) * pedDayScale * pedSeason * academicPed * weatherPed * holidayPed,
  );

  // Target live agent counts within active ~680 ft radius around player
  const targetVehicles = Math.round(Math.max(2, Math.min(34, 4 + motorIndex * 28)));
  const targetBikes = Math.round(Math.max(0, Math.min(12, bikeIndex * 9)));
  const targetPeds = Math.round(Math.max(0, Math.min(44, pedIndex * 34)));

  // Time-aware vehicle mix (more delivery vans & box trucks AM/midday weekdays, fewer nights/weekends)
  const isDeliveryHours = !isWeekend && !holiday && hourFloat >= 7 && hourFloat <= 16;
  const vehicleMix = {
    car: 0.56,
    suv: 0.21,
    taxi: isFriSatNight || zone.id === "harvard" || zone.id === "central" ? 0.08 : 0.04,
    van: isDeliveryHours ? 0.075 : 0.025,
    truck: isDeliveryHours ? 0.045 : 0.01,
    bus: hourFloat >= 5.5 && hourFloat <= 23.5 ? 0.035 : 0.008,
    police: 0.025,
    ambulance: 0.012,
  };

  // Human-readable period label for HUD
  let periodLabel = "Midday";
  if (holiday) periodLabel = holiday;
  else if (hourFloat < 5.5) periodLabel = "Late Night";
  else if (!isWeekend && hourFloat >= 7 && hourFloat < 9.5) periodLabel = "AM Rush Hour";
  else if (!isWeekend && hourFloat >= 16 && hourFloat < 18.75) periodLabel = "PM Rush Hour";
  else if (isFriSatNight) periodLabel = "Weekend Nightlife";
  else if (hourFloat >= 18.75 && hourFloat < 22.5) periodLabel = "Evening";
  else if (hourFloat >= 22.5) periodLabel = "Late Evening";
  else if (hourFloat < 11.5) periodLabel = "Morning";
  else if (hourFloat >= 11.5 && hourFloat < 14) periodLabel = "Lunch Hour";
  else periodLabel = "Afternoon";

  const trafficLevel =
    motorIndex > 0.78 ? "Heavy" : motorIndex > 0.45 ? "Moderate" : motorIndex > 0.2 ? "Light" : "Quiet";

  // Recommend matching lighting preset for the selected time of day
  let suggestedLight = "day";
  if (hourFloat < 5.5 || hourFloat >= 20.5) suggestedLight = "blueHourEmber";
  else if (hourFloat < 8.5) suggestedLight = "morning";
  else if (hourFloat >= 16.5 && hourFloat < 20.5) suggestedLight = "golden";

  return {
    zone,
    periodLabel,
    trafficLevel,
    holiday,
    motorIndex,
    bikeIndex,
    pedIndex,
    targetVehicles,
    targetBikes,
    targetPeds,
    vehicleMix,
    suggestedLight,
    isNight: hourFloat < 6.2 || hourFloat >= 18.5,
  };
}
