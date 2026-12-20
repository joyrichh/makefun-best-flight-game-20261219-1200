// Nusantara Mail Run — world model: archipelago, flight physics, delivery chain.
// No drawing and no DOM here; the renderer reads this state, main.js feeds it input.
// Coordinates are metres: x east, y north, z up. Heading is radians clockwise from north,
// so the forward vector is (sin h, cos h). Speeds are m/s internally, knots on the HUD.

export const KT = 1.94384; // m/s -> knots
export const FT = 3.28084; // m -> feet

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function smooth(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
// Deterministic hash noise so the seeded world is identical on every load.
export function hash2(x, y) {
  let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
export function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The mail route. Each island is one leg: shorter strips, heavier cargo, stronger
// crosswind and later light as the day runs out. `runway` heading is the landing
// direction in degrees; `elev` is the flattened strip height above the sea.
export const ISLANDS = [
  { name: 'Port Laras', x: 0, y: 0, r: 1500, peak: 95, runwayDeg: 20, strip: 620, elev: 14, cargo: 0, windKt: 4, windFrom: 350, day: 0.30, hue: 0 },
  { name: 'Mutiara', x: 900, y: 4300, r: 1350, peak: 120, runwayDeg: 20, strip: 540, elev: 16, cargo: 140, windKt: 6, windFrom: 320, day: 0.38, hue: 1 },
  { name: 'Cemara', x: -1500, y: 8600, r: 1450, peak: 165, runwayDeg: 335, strip: 470, elev: 22, cargo: 210, windKt: 9, windFrom: 250, day: 0.48, hue: 2 },
  { name: 'Batu Api', x: 1300, y: 13200, r: 1650, peak: 430, peakDx: 760, peakDy: -520, runwayDeg: 45, strip: 430, elev: 26, cargo: 260, windKt: 11, windFrom: 130, day: 0.60, hue: 3, volcano: true },
  { name: 'Seroja', x: -1100, y: 17800, r: 1250, peak: 110, runwayDeg: 300, strip: 370, elev: 15, cargo: 330, windKt: 15, windFrom: 210, day: 0.74, hue: 4 },
  { name: 'Senja Light', x: 1500, y: 22400, r: 1400, peak: 190, runwayDeg: 30, strip: 330, elev: 20, cargo: 390, windKt: 13, windFrom: 90, day: 0.90, hue: 5, lighthouse: true },
];
// Decorative islets that fill the sea between the route islands.
export const ISLETS = [
  { x: -2600, y: 2100, r: 700, peak: 55 }, { x: 3100, y: 2600, r: 520, peak: 38 },
  { x: 2400, y: 6600, r: 760, peak: 70 }, { x: -3400, y: 6400, r: 480, peak: 34 },
  { x: -2900, y: 11200, r: 820, peak: 88 }, { x: 3600, y: 10800, r: 560, peak: 44 },
  { x: 3300, y: 15600, r: 720, peak: 62 }, { x: -3600, y: 15200, r: 500, peak: 40 },
  { x: 2900, y: 20100, r: 640, peak: 52 }, { x: -3300, y: 20500, r: 780, peak: 76 },
  { x: -2400, y: 24800, r: 900, peak: 96 }, { x: 4200, y: 24600, r: 620, peak: 48 },
];

export function runwayFrame(isle) {
  const h = (isle.runwayDeg * Math.PI) / 180;
  return { fx: Math.sin(h), fy: Math.cos(h), rx: Math.cos(h), ry: -Math.sin(h), h };
}
// Position along / across the strip for a world point (metres from strip centre).
export function stripCoords(isle, x, y) {
  const f = runwayFrame(isle);
  const dx = x - isle.x, dy = y - isle.y;
  return { along: dx * f.fx + dy * f.fy, across: dx * f.rx + dy * f.ry };
}

function islandHeight(isle, x, y) {
  // The cone can be offset from the island centre (Batu Api's summit sits
  // beside its strip, not on top of it).
  const dx = x - (isle.x + (isle.peakDx || 0)), dy = y - (isle.y + (isle.peakDy || 0));
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d > isle.r * 1.25) return -6;
  const t = clamp(1 - d / isle.r, 0, 1);
  // Cone with a beach shelf, plus ridged noise so hills are not perfect cones.
  let h = Math.pow(t, 1.55) * isle.peak;
  const ridge = Math.sin(Math.atan2(dy, dx) * 5 + isle.x * 0.001) * 0.5 + 0.5;
  h *= 0.78 + ridge * 0.34 * t;
  h += (hash2(Math.floor(x / 180), Math.floor(y / 180)) - 0.5) * 14 * t;
  if (isle.volcano) {
    // Crater dip near the summit of Batu Api.
    const crater = smooth(260, 60, d);
    h -= crater * 46;
  }
  return h - 4;
}

// Terrain height with the runway plateau carved flat into each route island.
export function terrainHeight(x, y) {
  let h = -6;
  for (const isle of ISLANDS) {
    const dx = x - isle.x, dy = y - isle.y;
    if (dx * dx + dy * dy > (isle.r * 1.3) ** 2) continue;
    let ih = islandHeight(isle, x, y);
    const sc = stripCoords(isle, x, y);
    const half = isle.strip / 2;
    // Flat apron around the strip, blending back into the hill over ~180 m,
    // with a cleared approach funnel before the threshold (and a shorter one
    // past the far end) so the island slope never pokes through the glidepath.
    let dAlong = Math.max(0, Math.abs(sc.along) - half);
    let targetH = isle.elev;
    if (sc.along < -half) {
      const before = -half - sc.along;
      dAlong = Math.max(0, before - 560);
      targetH = isle.elev + Math.min(24, before * 0.034);
    } else if (sc.along > half) {
      const past = sc.along - half;
      dAlong = Math.max(0, past - 280);
      targetH = isle.elev + Math.min(13, past * 0.02);
    }
    const dAcross = Math.max(0, Math.abs(sc.across) - 34);
    const dStrip = Math.sqrt(dAlong * dAlong + dAcross * dAcross);
    const flat = 1 - smooth(0, 190, dStrip);
    if (flat > 0) ih = lerp(ih, targetH, flat);
    if (ih > h) h = ih;
  }
  for (const islet of ISLETS) {
    const dx = x - islet.x, dy = y - islet.y;
    if (dx * dx + dy * dy > (islet.r * 1.3) ** 2) continue;
    const ih = islandHeight(islet, x, y);
    if (ih > h) h = ih;
  }
  return h;
}

// Thermals: warm columns over sunlit slopes and the volcano crater. Birds mark them.
export const THERMALS = [
  { x: 1500, y: 3600, r: 260, lift: 2.6 },
  { x: -800, y: 7900, r: 300, lift: 3.1 },
  { x: 1300, y: 13200, r: 380, lift: 4.4 },
  { x: 2100, y: 12400, r: 260, lift: 3.0 },
  { x: -400, y: 17000, r: 280, lift: 3.4 },
  { x: 900, y: 21500, r: 300, lift: 2.8 },
];

export function createState(seed) {
  const rng = mulberry(seed || 20261220);
  const s = {
    rng,
    time: 0,
    leg: 1, // index into ISLANDS of the current destination
    deliveries: 0,
    score: 0,
    bestLanding: 0,
    phase: 'fly', // fly | rollout | parked | crashed | done
    message: '',
    messageT: 0,
    lastLanding: null,
    plane: null,
    windGust: 0,
    thermalLift: 0,
    stall: false,
    spin: 0,
    touchdown: null,
  };
  resetLeg(s, true);
  return s;
}

// Place the plane on final approach to the current destination (or parked for takeoff).
export function resetLeg(s, airborne) {
  const dest = ISLANDS[s.leg];
  const f = runwayFrame(dest);
  const p = {
    x: dest.x - f.fx * 2600,
    y: dest.y - f.fy * 2600,
    z: dest.elev + 240,
    heading: f.h,
    pitch: -0.045, // flight-path angle, radians
    bank: 0,
    speed: 46, // m/s ~ 89 kt
    throttle: 0.62,
    fuel: 100, // percent
    cargo: dest.cargo,
    flaps: 0, // 0, 1, 2
    vspeed: 0,
    ground: false,
    rpm: 0.62,
    propAngle: 0,
    buffet: 0,
  };
  if (!airborne) {
    // Parked at the departure end of the previous island, ready to roll.
    const from = ISLANDS[s.leg - 1];
    const ff = runwayFrame(from);
    p.x = from.x - ff.fx * (from.strip / 2 - 40);
    p.y = from.y - ff.fy * (from.strip / 2 - 40);
    p.z = from.elev + 2.2;
    p.heading = ff.h;
    p.speed = 0;
    p.throttle = 0;
    p.pitch = 0;
    p.ground = true;
    p.fuel = 100;
  }
  s.plane = p;
  s.phase = airborne ? 'fly' : 'parked';
  s.stall = false;
  s.spin = 0;
  s.touchdown = null;
  s.message = airborne
    ? `Deliver ${dest.cargo} kg of mail to ${dest.name} — land on the strip`
    : `Loaded for ${dest.name}. Throttle up and rotate at 55 kt`;
  s.messageT = 7;
}

// Stall speed grows with cargo weight, bank load factor; flaps bring it down.
export function stallSpeed(p) {
  const weight = 1 + p.cargo / 900;
  const load = 1 / Math.max(0.45, Math.cos(p.bank));
  const flapFactor = 1 - p.flaps * 0.09;
  return 24.5 * Math.sqrt(weight * load) * flapFactor; // m/s
}

export function windVector(s) {
  const dest = ISLANDS[s.leg];
  const from = ((dest.windFrom + Math.sin(s.time * 0.13) * 14) * Math.PI) / 180;
  const kt = dest.windKt * (1 + s.windGust * 0.35);
  const ms = kt / KT;
  // Wind blows FROM windFrom, so the air moves toward the opposite heading.
  return { x: -Math.sin(from) * ms, y: -Math.cos(from) * ms, kt, fromDeg: dest.windFrom };
}

function scoreLanding(s, td) {
  const dest = ISLANDS[s.leg];
  const half = dest.strip / 2;
  // Touchdown zone: first third past the threshold is the sweet spot.
  const zonePos = (td.along + half) / dest.strip; // 0 at threshold, 1 at far end
  const zoneScore = zonePos < 0 ? 0 : zonePos <= 0.38 ? 100 - Math.abs(zonePos - 0.18) * 120 : Math.max(0, 88 - (zonePos - 0.38) * 190);
  const sinkScore = clamp(100 - Math.max(0, td.sink - 0.7) * 34, 0, 100);
  const speedKt = td.speed * KT;
  const speedScore = clamp(100 - Math.abs(speedKt - 58) * 2.6, 0, 100);
  const centreScore = clamp(100 - Math.abs(td.across) * 4.2, 0, 100);
  const alignScore = clamp(100 - Math.abs(td.headingErr) * 160, 0, 100);
  const total = Math.round(zoneScore * 0.3 + sinkScore * 0.3 + speedScore * 0.15 + centreScore * 0.15 + alignScore * 0.1);
  const grade = total >= 88 ? 'GREASED IT' : total >= 72 ? 'SMOOTH' : total >= 52 ? 'FIRM' : total >= 34 ? 'ROUGH' : 'HARD ARRIVAL';
  return { total, grade, zonePos, sink: td.sink, speedKt, across: td.across };
}

// Advance the simulation one fixed step. input: {pitch, roll, throttleDelta, brake}
export function step(s, input, dt) {
  const p = s.plane;
  const dest = ISLANDS[s.leg];
  s.time += dt;
  if (s.messageT > 0) s.messageT -= dt;
  s.windGust = Math.sin(s.time * 0.7) * 0.5 + Math.sin(s.time * 1.9 + 1.3) * 0.5;

  if (s.phase === 'crashed' || s.phase === 'done') return;

  // --- controls -----------------------------------------------------------
  p.throttle = clamp(p.throttle + input.throttleDelta * dt, 0, 1);
  if (p.fuel <= 0) p.throttle = 0;
  p.rpm = lerp(p.rpm, p.throttle, 1 - Math.exp(-dt * 2.2));
  p.propAngle += dt * (4 + p.rpm * 46);

  const authority = clamp(p.speed / 38, 0.25, 1.15);
  if (!p.ground) {
    p.bank += (input.roll * 0.85 - p.bank) * (1 - Math.exp(-dt * 3.2));
    p.pitch = clamp(p.pitch + input.pitch * 0.55 * authority * dt, -0.42, 0.34);
    // In the stall the nose drops on its own; pulling harder only deepens it.
    if (s.stall) p.pitch += (-0.16 - p.pitch) * dt * 1.7;
    // Gentle pitch stability toward a trimmed glide when hands are off.
    if (Math.abs(input.pitch) < 0.05) p.pitch += (-0.02 - p.pitch) * dt * 0.35;
  } else {
    p.bank *= Math.exp(-dt * 6);
    p.pitch = 0;
  }

  // --- aerodynamics -------------------------------------------------------
  const stall = stallSpeed(p);
  const wasStalled = s.stall;
  s.stall = !p.ground && p.speed < stall;
  if (s.stall && !wasStalled) { s.message = 'STALL — nose down, add power'; s.messageT = 3; }
  // A stalled wing in a steep bank drops into a spin.
  if (s.stall && Math.abs(p.bank) > 0.62) s.spin = clamp(s.spin + dt * 1.6, 0, 1);
  else s.spin = clamp(s.spin - dt * 2.4, 0, 1);

  const thrust = p.rpm * 7.4 * (1 - p.cargo / 2600);
  const drag = 0.0016 * p.speed * p.speed * (1 + p.flaps * 0.85) + 0.55;
  const gravityAlong = -Math.sin(p.pitch) * 9.81 * 0.62;
  if (!p.ground) {
    p.speed += (thrust - drag + gravityAlong) * dt;
    if (s.stall) p.speed += 3.2 * dt; // nose drops, speed rebuilds
  } else {
    const rolling = input.brake ? 4.6 : 0.55;
    p.speed += (thrust * 1.15 - drag * 0.6 - rolling * Math.sign(p.speed)) * dt;
    if (p.speed < 0) p.speed = 0;
    // Rotate: pulling back past flying speed lifts off.
    if (p.speed > stall * 1.12 && input.pitch > 0.25) {
      p.ground = false;
      p.pitch = 0.14;
      s.phase = 'fly';
      s.message = `Airborne — ${dest.name} is ahead. Watch the crosswind`;
      s.messageT = 5;
    }
  }
  p.speed = clamp(p.speed, 0, 82);

  // Turn rate from bank; a spin yaws hard toward the dropped wing.
  if (!p.ground) {
    const turn = (9.81 * Math.tan(clamp(p.bank, -1.05, 1.05))) / Math.max(18, p.speed);
    p.heading = wrapAngle(p.heading + turn * dt + Math.sign(p.bank || 1) * s.spin * 1.5 * dt);
  } else if (p.speed > 2) {
    p.heading = wrapAngle(p.heading + input.roll * 0.22 * dt * clamp(p.speed / 14, 0, 1));
  }

  // Thermal lift under the plane.
  s.thermalLift = 0;
  for (const th of THERMALS) {
    const dx = p.x - th.x, dy = p.y - th.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < th.r * th.r && p.z < 950) {
      s.thermalLift = Math.max(s.thermalLift, th.lift * (1 - Math.sqrt(d2) / th.r));
    }
  }

  // Vertical speed: flight path, stall sink, thermal, ground effect near a strip.
  const groundH = terrainHeight(p.x, p.y);
  const agl = p.z - Math.max(0, groundH);
  let vs = Math.sin(p.pitch) * p.speed + s.thermalLift;
  if (s.stall) vs -= 6.5 + s.spin * 9;
  if (!p.ground && agl < 9 && p.speed > stall) vs *= 0.72; // ground-effect cushion
  p.vspeed = p.ground ? 0 : vs;

  // --- motion: airspeed vector plus wind drift ----------------------------
  const wind = windVector(s);
  const fx = Math.sin(p.heading), fy = Math.cos(p.heading);
  const groundSpeedFactor = p.ground ? 1 : Math.cos(p.pitch);
  p.x += (fx * p.speed * groundSpeedFactor + (p.ground ? 0 : wind.x)) * dt;
  p.y += (fy * p.speed * groundSpeedFactor + (p.ground ? 0 : wind.y)) * dt;
  if (!p.ground) p.z += p.vspeed * dt;

  // Fuel burn scales with throttle; heavy cargo makes the engine work harder.
  if (p.rpm > 0.02) p.fuel = clamp(p.fuel - dt * (0.028 + p.rpm * 0.11) * (1 + p.cargo / 1400), 0, 100);
  p.buffet = s.stall ? 1 : clamp((stall * 1.12 - p.speed) / 6, 0, 0.7);

  // --- ground contact -----------------------------------------------------
  const surface = Math.max(0, terrainHeight(p.x, p.y));
  const wheelZ = surface + 2.2;
  if (!p.ground && p.z <= wheelZ) {
    const sc = stripCoords(dest, p.x, p.y);
    const f = runwayFrame(dest);
    const headingErr = Math.abs(wrapAngle(p.heading - f.h));
    const onStrip = Math.abs(sc.along) <= dest.strip / 2 + 26 && Math.abs(sc.across) <= 19 && Math.abs(p.z - (dest.elev + 2.2)) < 26;
    const sink = -p.vspeed;
    if (onStrip && headingErr < 0.42 && sink < 5.2 && p.speed * KT < 96 && Math.abs(p.bank) < 0.5) {
      // A landing. Score it, then roll out.
      p.z = dest.elev + 2.2;
      p.ground = true;
      p.pitch = 0;
      s.phase = 'rollout';
      s.touchdown = { along: sc.along, across: sc.across, sink, speed: p.speed, headingErr };
      s.lastLanding = scoreLanding(s, s.touchdown);
      s.score += s.lastLanding.total * 10 + dest.cargo;
      s.bestLanding = Math.max(s.bestLanding, s.lastLanding.total);
      s.message = `${s.lastLanding.grade} — landing ${s.lastLanding.total}/100 at ${dest.name}. Brake to a stop`;
      s.messageT = 8;
    } else if (surface <= 0.5) {
      crash(s, 'Ditched in the sea. The mail is soggy, the pilot is fine.');
    } else if (sink > 6.5 || Math.abs(p.bank) > 0.75 || p.speed * KT > 110) {
      crash(s, 'Hard impact with the hillside. Press R to fly the leg again.');
    } else {
      // A survivable off-strip arrival still ends the leg.
      crash(s, onStrip ? 'Ran off the strip edge. Press R to try the approach again.'
        : 'Touched down off the strip. The village tractor will tow you out — press R.');
    }
    return;
  }
  if (p.ground) {
    // Keep wheels glued to the strip / terrain while rolling.
    p.z = Math.max(0, terrainHeight(p.x, p.y)) + 2.2;
    const sc = stripCoords(dest, p.x, p.y);
    if (s.phase === 'rollout' && Math.abs(sc.along) > dest.strip / 2 + 130 && p.speed > 16) {
      crash(s, 'Overran the end of the strip into the palms. Brake earlier — press R.');
      return;
    }
    if (s.phase === 'rollout' && p.speed < 1.2) {
      s.deliveries += 1;
      if (s.leg >= ISLANDS.length - 1) {
        s.phase = 'done';
        s.message = 'All mail delivered before dark. The archipelago salutes you.';
        s.messageT = 30;
      } else {
        s.leg += 1;
        const next = ISLANDS[s.leg];
        resetLeg(s, false);
        s.message = `Mail delivered. Loaded ${next.cargo} kg for ${next.name} — strip ${next.strip} m, wind ${next.windKt} kt. Throttle up, rotate at 55 kt`;
        s.messageT = 9;
      }
    }
  }
}

function crash(s, why) {
  s.phase = 'crashed';
  s.message = why;
  s.messageT = 30;
  s.plane.speed = 0;
}

// Route readouts for the HUD: bearing, distance and ETA to the destination strip.
export function routeInfo(s) {
  const p = s.plane;
  const dest = ISLANDS[s.leg];
  const dx = dest.x - p.x, dy = dest.y - p.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const bearing = Math.atan2(dx, dy);
  const wind = windVector(s);
  const fx = Math.sin(p.heading), fy = Math.cos(p.heading);
  const gs = Math.max(6, p.speed + fx * wind.x + fy * wind.y);
  return {
    dest,
    dist,
    bearingDeg: ((bearing * 180) / Math.PI + 360) % 360,
    headingDeg: ((p.heading * 180) / Math.PI + 360) % 360,
    etaSec: dist / gs,
    groundSpeedKt: gs * KT,
    crosswindKt: Math.abs((fx * wind.y - fy * wind.x)) * KT,
  };
}
