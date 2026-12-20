// Nusantara Mail Run — renderer. Hand-rolled pseudo-3D on a 2D canvas: a camera-aligned
// terrain mesh for sea and islands, projected billboards for palms/houses/lighthouse,
// a detailed chase-view mail plane, and a full instrument HUD. No images, no libraries:
// every pixel is drawn from the simulation state, so screenshots are real gameplay.
import { ISLANDS, THERMALS, KT, FT, clamp, lerp, hash2, mulberry, runwayFrame, stripCoords, terrainHeight, stallSpeed, routeInfo, windVector, wrapAngle } from './world.js';

// --- colour helpers ---------------------------------------------------------
function rgb(c) { return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`; }
function mix(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function rgba(c, a) { return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`; }

// Palette keyframes across the mail day: morning -> midday -> golden -> dusk.
const PALETTES = [
  { t: 0.22, skyTop: [64, 128, 196], skyMid: [138, 196, 232], horizon: [214, 236, 240], seaDeep: [16, 92, 132], seaShallow: [52, 168, 182], sun: [255, 240, 200], fog: [198, 226, 234] },
  { t: 0.52, skyTop: [46, 112, 205], skyMid: [110, 182, 238], horizon: [205, 238, 246], seaDeep: [10, 84, 138], seaShallow: [40, 176, 190], sun: [255, 248, 220], fog: [190, 224, 238] },
  { t: 0.78, skyTop: [70, 104, 188], skyMid: [150, 170, 222], horizon: [252, 206, 150], seaDeep: [18, 78, 122], seaShallow: [58, 150, 166], sun: [255, 196, 110], fog: [232, 204, 172] },
  { t: 0.96, skyTop: [38, 44, 96], skyMid: [122, 84, 140], horizon: [255, 138, 82], seaDeep: [14, 44, 84], seaShallow: [44, 96, 128], sun: [255, 120, 64], fog: [196, 128, 118] },
];
function palette(day) {
  let a = PALETTES[0], b = PALETTES[PALETTES.length - 1];
  for (let i = 0; i < PALETTES.length - 1; i++) {
    if (day >= PALETTES[i].t && day <= PALETTES[i + 1].t) { a = PALETTES[i]; b = PALETTES[i + 1]; break; }
  }
  const t = clamp((day - a.t) / Math.max(0.001, b.t - a.t), 0, 1);
  const out = {};
  for (const k of Object.keys(a)) if (k !== 't') out[k] = mix(a[k], b[k], t);
  return out;
}

// --- deterministic scenery ----------------------------------------------------
const rng = mulberry(987654321);
const PALMS = [];
const HOUSES = [];
const BOATS = [];
const CLOUDS = [];
for (const isle of ISLANDS) {
  for (let i = 0; i < 150; i++) {
    const ang = rng() * Math.PI * 2;
    const d = isle.r * (0.18 + rng() * 0.74);
    const x = isle.x + Math.cos(ang) * d;
    const y = isle.y + Math.sin(ang) * d;
    const h = terrainHeight(x, y);
    const sc = stripCoords(isle, x, y);
    if (h < 1.2 || h > 150) continue;
    if (Math.abs(sc.along) < isle.strip / 2 + 60 && Math.abs(sc.across) < 70) continue;
    PALMS.push({ x, y, z: h, s: 0.8 + rng() * 0.55, lean: (rng() - 0.5) * 0.5, seed: rng() * 10 });
  }
  // Village cluster beside the strip: houses with tin roofs, lit windows at dusk.
  const f = runwayFrame(isle);
  for (let i = 0; i < 30; i++) {
    const along = (rng() - 0.5) * isle.strip * 1.15;
    const across = (rng() < 0.5 ? -1 : 1) * (95 + rng() * 260);
    const x = isle.x + f.fx * along + f.rx * across;
    const y = isle.y + f.fy * along + f.ry * across;
    const h = terrainHeight(x, y);
    if (h < 1) continue;
    HOUSES.push({ x, y, z: h, s: 0.8 + rng() * 0.7, roof: rng(), seed: rng() * 10 });
  }
}
for (let i = 0; i < 26; i++) {
  BOATS.push({ x: (rng() - 0.5) * 9000, y: rng() * 26000 - 1500, heading: rng() * Math.PI * 2, seed: rng() * 10 });
}
for (let i = 0; i < 110; i++) {
  CLOUDS.push({
    x: (rng() - 0.5) * 19000, y: rng() * 30000 - 3000,
    z: 520 + rng() * 420, s: 130 + rng() * 260, seed: rng() * 10,
  });
}

// --- camera / projection ------------------------------------------------------
function makeCamera(s, ui, W, H) {
  const p = s.plane;
  const fx = Math.sin(p.heading), fy = Math.cos(p.heading);
  const cockpit = ui.camera === 'cockpit';
  const back = cockpit ? 0 : 44;
  const up = cockpit ? 3.2 : 15.5;
  const cam = {
    x: p.x - fx * back, y: p.y - fy * back, z: p.z + up,
    yaw: p.heading,
    pitch: (cockpit ? -0.02 : -0.115) + p.pitch * 0.42,
    roll: -p.bank * 0.38,
    focal: H * 1.02,
    cx: W / 2, cy: H * 0.455,
    cockpit,
  };
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  cam.fwd = [Math.sin(cam.yaw) * cp, Math.cos(cam.yaw) * cp, sp];
  cam.right = [Math.cos(cam.yaw), -Math.sin(cam.yaw), 0];
  cam.upv = [
    cam.right[1] * cam.fwd[2] - cam.right[2] * cam.fwd[1],
    cam.right[2] * cam.fwd[0] - cam.right[0] * cam.fwd[2],
    cam.right[0] * cam.fwd[1] - cam.right[1] * cam.fwd[0],
  ];
  cam.cosR = Math.cos(cam.roll); cam.sinR = Math.sin(cam.roll);
  // Buffet shake in the stall makes the airframe talk.
  if (p.buffet > 0.05 && !ui.frozen) {
    cam.cx += Math.sin(s.time * 47) * p.buffet * 3.2;
    cam.cy += Math.cos(s.time * 53) * p.buffet * 2.6;
  }
  return cam;
}
function project(cam, x, y, z) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const depth = dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2];
  if (depth < 4) return null;
  let sx = (dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2]) / depth;
  let sy = (dx * cam.upv[0] + dy * cam.upv[1] + dz * cam.upv[2]) / depth;
  const rx = sx * cam.cosR - sy * cam.sinR;
  const ry = sx * cam.sinR + sy * cam.cosR;
  return { x: cam.cx + rx * cam.focal, y: cam.cy - ry * cam.focal, depth, scale: cam.focal / depth };
}
function poly(ctx, pts, fill) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

// --- sky, sun, clouds ---------------------------------------------------------
function drawSky(ctx, s, cam, pal, W, H, day) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  g.addColorStop(0, rgb(pal.skyTop));
  g.addColorStop(0.55, rgb(pal.skyMid));
  g.addColorStop(1, rgb(pal.horizon));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Sun travels east to west as the mail day wears on.
  const sunAz = lerp(1.15, -1.35, clamp((day - 0.2) / 0.78, 0, 1)); // radians from north, +east
  const sunEl = Math.sin(clamp((day - 0.16) / 0.84, 0, 1) * Math.PI) * 0.95 + 0.03;
  const sx = cam.x + Math.sin(sunAz) * Math.cos(sunEl) * 30000;
  const sy = cam.y + Math.cos(sunAz) * Math.cos(sunEl) * 30000;
  const sz = cam.z + Math.sin(sunEl) * 30000;
  const sp = project(cam, sx, sy, sz);
  if (sp) {
    const glow = ctx.createRadialGradient(sp.x, sp.y, 4, sp.x, sp.y, H * 0.42);
    glow.addColorStop(0, rgba(pal.sun, 0.85));
    glow.addColorStop(0.12, rgba(pal.sun, 0.38));
    glow.addColorStop(1, rgba(pal.sun, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, H * 0.032, 0, Math.PI * 2);
    ctx.fillStyle = rgb(mix(pal.sun, [255, 255, 255], 0.55));
    ctx.fill();
  }
  // Clouds drift slowly with the wind; puffs shaded underneath.
  const wind = windVector(s);
  const driftX = (s.time * wind.x * 0.35) % 4000;
  const driftY = (s.time * wind.y * 0.35) % 4000;
  const sorted = [];
  for (const c of CLOUDS) {
    const x = c.x + driftX, y = c.y + driftY;
    const dx = x - cam.x, dy = y - cam.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > 16000 ** 2) continue;
    sorted.push({ c, x, y, d2 });
  }
  sorted.sort((a, b) => b.d2 - a.d2);
  for (const { c, x, y } of sorted) {
    const pt = project(cam, x, y, c.z);
    if (!pt || pt.x < -500 || pt.x > W + 500 || pt.y < -260 || pt.y > H * 0.75) continue;
    const w = c.s * pt.scale;
    if (w < 6) continue;
    const warm = clamp((day - 0.7) / 0.26, 0, 1);
    const top = mix([255, 255, 255], [255, 190, 160], warm);
    const shade = mix([196, 214, 232], [150, 110, 150], warm);
    ctx.globalAlpha = clamp(0.92 - pt.depth / 22000, 0.35, 0.92);
    for (let i = 0; i < 6; i++) {
      const ox = (hash2(c.seed, i) - 0.5) * w * 1.25;
      const oy = (hash2(i, c.seed) - 0.5) * w * 0.22;
      const r = w * (0.20 + hash2(c.seed + i, i) * 0.17);
      ctx.beginPath();
      ctx.ellipse(pt.x + ox, pt.y + oy + r * 0.16, r, r * 0.52, 0, 0, Math.PI * 2);
      ctx.fillStyle = rgb(shade);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(pt.x + ox, pt.y + oy, r, r * 0.52, 0, 0, Math.PI * 2);
      ctx.fillStyle = rgb(top);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

// --- terrain mesh ---------------------------------------------------------------
function terrainColor(h, x, y, slope, pal, day, time) {
  let c;
  if (h < 0.4) {
    // Sea: shallow turquoise over the reef shelf, deep blue offshore, sun sparkle.
    const depthT = clamp(-h / 6, 0, 1);
    c = mix(pal.seaShallow, pal.seaDeep, depthT);
    const sparkle = hash2(Math.floor(x / 55) + Math.floor(time * 1.4), Math.floor(y / 55));
    if (sparkle > 0.965) c = mix(c, [255, 255, 255], 0.18);
    const wave = Math.sin(x * 0.012 + y * 0.017 + time * 0.8) * 0.5 + 0.5;
    c = mix(c, pal.seaShallow, wave * 0.06);
    return c;
  }
  const n = hash2(Math.floor(x / 95), Math.floor(y / 95)) * 0.55 + hash2(Math.floor(x / 31), Math.floor(y / 31)) * 0.45;
  if (h < 2.4) c = mix([238, 220, 168], [230, 206, 150], n); // beach sand
  else if (h < 26) c = mix([92, 164, 82], [78, 152, 78], n); // coastal grass
  else if (h < 120) c = mix([56, 132, 68], [44, 116, 62], n); // rainforest
  else if (h < 260) c = mix([74, 116, 72], [110, 112, 84], clamp((h - 120) / 140, 0, 1));
  else c = mix([128, 112, 96], [100, 92, 86], n); // volcanic ash / rock
  if (slope > 0.55) c = mix(c, [118, 104, 88], clamp((slope - 0.55) * 1.1, 0, 0.75));
  // Late-day light warms the land.
  const warm = clamp((day - 0.68) / 0.28, 0, 1);
  if (warm > 0) c = mix(c, [c[0] * 1.12 + 26, c[1] * 0.86, c[2] * 0.72], warm * 0.55);
  return c;
}

function drawTerrain(ctx, s, cam, pal, W, H, day) {
  const p = s.plane;
  const fx = Math.sin(cam.yaw), fy = Math.cos(cam.yaw);
  const rx = Math.cos(cam.yaw), ry = -Math.sin(cam.yaw);
  const ROWS = 76, COLS = 72;
  const grid = [];
  for (let i = 0; i <= ROWS; i++) {
    const t = i / ROWS;
    const d = -140 + Math.pow(t, 2.45) * 13800;
    const halfW = Math.abs(d) * 1.02 + 330;
    const row = [];
    for (let j = 0; j <= COLS; j++) {
      const lat = ((j / COLS) * 2 - 1) * halfW;
      const x = cam.x + fx * d + rx * lat;
      const y = cam.y + fy * d + ry * lat;
      const h = terrainHeight(x, y);
      const pt = project(cam, x, y, Math.max(0, h));
      row.push({ x, y, h, pt, d });
    }
    grid.push(row);
  }
  // Far rows first so nearer terrain overdraws (painter's algorithm).
  for (let i = ROWS - 1; i >= 0; i--) {
    for (let j = 0; j < COLS; j++) {
      const a = grid[i][j], b = grid[i][j + 1], c = grid[i + 1][j + 1], d = grid[i + 1][j];
      if (!a.pt || !b.pt || !c.pt || !d.pt) continue;
      const midH = (a.h + b.h + c.h + d.h) / 4;
      const slope = Math.abs(c.h - a.h) / Math.max(24, Math.abs(c.d - a.d)) + Math.abs(b.h - a.h) / 90;
      let col = terrainColor(midH, (a.x + c.x) / 2, (a.y + c.y) / 2, slope, pal, day, s.time);
      // Simple sun shading from the height gradient across the quad.
      const shade = clamp(1 + (b.h - a.h) * 0.0032 + (a.h - d.h) * 0.0022, 0.84, 1.14);
      col = [col[0] * shade, col[1] * shade, col[2] * shade];
      const fogT = 1 - Math.exp(-Math.max(0, a.d) / 7200);
      col = mix(col, pal.fog, fogT * 0.82);
      poly(ctx, [a.pt, b.pt, c.pt, d.pt], rgb(col));
    }
  }
  // Cloud shadows drifting over the sea.
  ctx.globalAlpha = 0.13;
  ctx.fillStyle = '#06263d';
  for (const c of CLOUDS) {
    const dx = c.x - cam.x, dy = c.y - cam.y;
    if (dx * dx + dy * dy > 7000 ** 2) continue;
    if (terrainHeight(c.x, c.y) > 2) continue;
    const pt = project(cam, c.x, c.y, 0.4);
    if (!pt) continue;
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y, c.s * 0.8 * pt.scale, c.s * 0.24 * pt.scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  void p;
}

// --- runways, gates, thermals ---------------------------------------------------
function drawRunways(ctx, s, cam, pal, W, H, day) {
  const dest = ISLANDS[s.leg];
  for (const isle of ISLANDS) {
    const dx = isle.x - cam.x, dy = isle.y - cam.y;
    if (dx * dx + dy * dy > 11000 ** 2) continue;
    const f = runwayFrame(isle);
    const half = isle.strip / 2, hw = 15;
    const corner = (along, across, z) => project(cam,
      isle.x + f.fx * along + f.rx * across,
      isle.y + f.fy * along + f.ry * across, z);
    const z = isle.elev + 0.35;
    // Apron of pale coral gravel, then the dark strip itself, drawn in segments
    // along its length so the near end still renders when the camera is over it
    // (a single polygon would be dropped when a corner falls behind the camera).
    const seg = (from, to, across, zz, fill) => {
      const p1 = corner(from, -across, zz), p2 = corner(from, across, zz);
      const p3 = corner(to, across, zz), p4 = corner(to, -across, zz);
      if (p1 && p2 && p3 && p4) poly(ctx, [p1, p2, p3, p4], fill);
    };
    for (let d = -half - 26; d < half + 26; d += 44) seg(d, Math.min(d + 44, half + 26), hw + 22, z - 0.12, 'rgba(216,196,158,0.9)');
    for (let d = -half; d < half; d += 40) seg(d, Math.min(d + 40, half), hw, z, isle === dest ? '#3d454e' : '#4a5058');
    const line = (p1, p2, width, style) => {
      if (!p1 || !p2) return;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y);
      ctx.lineWidth = Math.max(1, width * p1.scale); ctx.strokeStyle = style; ctx.stroke();
    };
    // Edge lines, threshold piano keys, centreline dashes, touchdown zone bars.
    line(corner(-half, -hw + 1, z + 0.1), corner(half, -hw + 1, z + 0.1), 0.7, 'rgba(245,248,250,0.9)');
    line(corner(-half, hw - 1, z + 0.1), corner(half, hw - 1, z + 0.1), 0.7, 'rgba(245,248,250,0.9)');
    for (let k = -2; k <= 2; k++) {
      line(corner(-half + 4, k * 5.2, z + 0.1), corner(-half + 30, k * 5.2, z + 0.1), 2.2, 'rgba(245,248,250,0.95)');
    }
    for (let d = -half + 55; d < half - 30; d += 46) {
      line(corner(d, 0, z + 0.1), corner(d + 24, 0, z + 0.1), 1.1, 'rgba(245,248,250,0.92)');
    }
    for (const zz of [-half + isle.strip * 0.16, -half + isle.strip * 0.27]) {
      line(corner(zz, -7.5, z + 0.1), corner(zz + 26, -7.5, z + 0.1), 2.6, 'rgba(255,214,90,0.95)');
      line(corner(zz, 7.5, z + 0.1), corner(zz + 26, 7.5, z + 0.1), 2.6, 'rgba(255,214,90,0.95)');
    }
    // Runway designator painted past the threshold.
    const numPt = corner(-half + 62, 0, z + 0.2);
    if (numPt && numPt.depth < 2600) {
      ctx.save();
      ctx.translate(numPt.x, numPt.y);
      ctx.font = `700 ${clamp(17 * numPt.scale, 7, 42)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(245,248,250,0.92)';
      ctx.fillText(String(Math.round(isle.runwayDeg / 10)).padStart(2, '0'), 0, 0);
      ctx.restore();
    }
    // Edge lights glow as the day fades; PAPI beside the threshold shows the glide.
    const dusk = clamp((day - 0.66) / 0.3, 0, 1);
    if (dusk > 0.08 || isle === dest) {
      for (let d = -half; d <= half; d += 52) {
        for (const side of [-hw - 2.5, hw + 2.5]) {
          const pt = corner(d, side, z + 0.8);
          if (!pt || pt.depth > 4200) continue;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, clamp(1.1 * pt.scale, 1, 4.5), 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255,196,92,${0.35 + dusk * 0.65})`;
          ctx.fill();
        }
      }
    }
    if (isle === dest) {
      // PAPI: two white / two red = on glidepath.
      const p = s.plane;
      const sc = stripCoords(isle, p.x, p.y);
      const ideal = isle.elev + Math.max(0, -sc.along - half) * 0.052;
      const err = p.z - ideal;
      const whites = p.ground ? 2 : err > 26 ? 4 : err > 9 ? 3 : err > -9 ? 2 : err > -26 ? 1 : 0;
      for (let k = 0; k < 4; k++) {
        const pt = corner(-half + 18, -hw - 9 - k * 4.2, z + 1.2);
        if (!pt || pt.depth > 3800) continue;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, clamp(1.5 * pt.scale, 1.4, 6), 0, Math.PI * 2);
        ctx.fillStyle = k < whites ? '#ffffff' : '#ff3b30';
        ctx.fill();
      }
      drawApproachGates(ctx, s, cam, isle, f);
      drawWindsock(ctx, s, cam, isle, f);
    }
  }
  void pal; void W; void H;
}

function drawApproachGates(ctx, s, cam, isle, f) {
  // Amber rings floating on the ideal glidepath: fly through them to the threshold.
  const half = isle.strip / 2;
  for (const [dist, radius] of [[1150, 36], [760, 30], [430, 24]]) {
    const cx = isle.x - f.fx * (half + dist);
    const cy = isle.y - f.fy * (half + dist);
    const cz = isle.elev + dist * 0.052 + 6;
    const centre = project(cam, cx, cy, cz);
    if (!centre || centre.depth > 5200 || centre.depth < 380) continue;
    const pulse = (0.65 + Math.sin(s.time * 2.4 - dist * 0.004) * 0.25) * clamp((centre.depth - 380) / 320, 0, 1);
    ctx.beginPath();
    ctx.ellipse(centre.x, centre.y, radius * centre.scale, radius * 0.82 * centre.scale, 0, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1.4, 1.6 * centre.scale);
    ctx.strokeStyle = `rgba(255,183,64,${pulse})`;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(centre.x, centre.y, radius * 0.86 * centre.scale, radius * 0.70 * centre.scale, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255,220,140,${pulse * 0.45})`;
    ctx.stroke();
  }
}

function drawWindsock(ctx, s, cam, isle, f) {
  const half = isle.strip / 2;
  const x = isle.x + f.fx * (-half + 70) + f.rx * 34;
  const y = isle.y + f.fy * (-half + 70) + f.ry * 34;
  const base = project(cam, x, y, isle.elev);
  const top = project(cam, x, y, isle.elev + 9);
  if (!base || !top || base.depth > 3600) return;
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y);
  ctx.lineWidth = Math.max(1, 0.35 * base.scale); ctx.strokeStyle = '#e8ecee'; ctx.stroke();
  const wind = windVector(s);
  const tip = project(cam, x + wind.x * 1.5, y + wind.y * 1.5, isle.elev + 8.4 - (16 - wind.kt) * 0.16);
  if (!tip) return;
  ctx.beginPath();
  ctx.moveTo(top.x, top.y - 2.2 * base.scale);
  ctx.lineTo(tip.x, tip.y);
  ctx.lineTo(top.x, top.y + 2.2 * base.scale);
  ctx.closePath();
  ctx.fillStyle = '#ff7a1a';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(lerp(top.x, tip.x, 0.45), lerp(top.y - 1.2 * base.scale, tip.y, 0.45));
  ctx.lineTo(lerp(top.x, tip.x, 0.7), lerp(top.y, tip.y, 0.7));
  ctx.lineTo(lerp(top.x, tip.x, 0.45), lerp(top.y + 1.2 * base.scale, tip.y, 0.45));
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
}

function drawThermals(ctx, s, cam) {
  for (const th of THERMALS) {
    const dx = th.x - cam.x, dy = th.y - cam.y;
    if (dx * dx + dy * dy > 7500 ** 2) continue;
    // Rising translucent rings + circling birds mark the lift.
    for (let i = 0; i < 5; i++) {
      const rise = ((s.time * 26 + i * 74) % 370);
      const pt = project(cam, th.x, th.y, 40 + rise);
      if (!pt || pt.depth < 750) continue;
      const r = th.r * (0.34 + rise / 900) * pt.scale;
      if (r < 4) continue;
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y, r, r * 0.24, 0, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1, 1.5 * pt.scale);
      ctx.strokeStyle = `rgba(190,240,255,${0.34 * (1 - rise / 400)})`;
      ctx.stroke();
    }
    for (let b = 0; b < 5; b++) {
      const ang = s.time * 0.55 + b * 1.26;
      const bx = th.x + Math.cos(ang) * th.r * 0.42;
      const by = th.y + Math.sin(ang) * th.r * 0.42;
      const bz = 190 + Math.sin(s.time * 0.8 + b) * 26 + b * 14;
      const pt = project(cam, bx, by, bz);
      if (!pt || pt.depth > 4200) continue;
      const w = clamp(3.4 * pt.scale, 2, 15);
      const flap = Math.sin(s.time * 7 + b * 2) * w * 0.42;
      ctx.beginPath();
      ctx.moveTo(pt.x - w, pt.y - flap);
      ctx.quadraticCurveTo(pt.x - w * 0.3, pt.y + w * 0.16, pt.x, pt.y);
      ctx.quadraticCurveTo(pt.x + w * 0.3, pt.y + w * 0.16, pt.x + w, pt.y - flap);
      ctx.lineWidth = Math.max(1, w * 0.14);
      ctx.strokeStyle = 'rgba(24,36,48,0.85)';
      ctx.stroke();
    }
  }
}

// --- billboard scenery ----------------------------------------------------------
function drawObjects(ctx, s, cam, W, H, day) {
  const items = [];
  const push = (kind, o, maxD) => {
    const dx = o.x - cam.x, dy = o.y - cam.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < maxD * maxD) items.push({ kind, o, d2 });
  };
  for (const palm of PALMS) push('palm', palm, 5200);
  for (const house of HOUSES) push('house', house, 6200);
  for (const boat of BOATS) push('boat', boat, 7000);
  items.sort((a, b) => b.d2 - a.d2);
  const dusk = clamp((day - 0.64) / 0.3, 0, 1);
  for (const { kind, o } of items) {
    if (kind === 'palm') drawPalm(ctx, cam, o);
    else if (kind === 'house') drawHouse(ctx, cam, o, dusk);
    else drawBoat(ctx, s, cam, o);
  }
  // Lighthouse on Senja Light, beam sweeping once dusk falls.
  const senja = ISLANDS[ISLANDS.length - 1];
  const lx = senja.x + 620, ly = senja.y - 480;
  const lz = Math.max(2, terrainHeight(lx, ly));
  const base = project(cam, lx, ly, lz);
  const top = project(cam, lx, ly, lz + 34);
  if (base && top && base.depth < 12000) {
    const w = Math.max(1.5, 5.2 * base.scale);
    for (let i = 0; i < 4; i++) {
      const y1 = lerp(base.y, top.y, i / 4);
      const y2 = lerp(base.y, top.y, (i + 1) / 4);
      const w1 = w * (1 - i * 0.13), w2 = w * (1 - (i + 1) * 0.13);
      poly(ctx, [
        { x: base.x - w1, y: y1 }, { x: base.x + w1, y: y1 },
        { x: base.x + w2, y: y2 }, { x: base.x - w2, y: y2 },
      ], i % 2 ? '#e8452c' : '#f4f1e8');
    }
    ctx.beginPath();
    ctx.arc(top.x, top.y - w * 0.5, Math.max(2, w * 0.62), 0, Math.PI * 2);
    ctx.fillStyle = dusk > 0.25 ? '#ffe9a8' : '#33424f';
    ctx.fill();
    if (dusk > 0.2) {
      const ang = s.time * 0.5;
      const beamEnd = project(cam, lx + Math.cos(ang) * 1500, ly + Math.sin(ang) * 1500, lz + 26);
      if (beamEnd) {
        const grad = ctx.createLinearGradient(top.x, top.y, beamEnd.x, beamEnd.y);
        grad.addColorStop(0, `rgba(255,236,170,${0.5 * dusk})`);
        grad.addColorStop(1, 'rgba(255,236,170,0)');
        ctx.beginPath();
        ctx.moveTo(top.x, top.y - w * 0.5);
        ctx.lineTo(beamEnd.x, beamEnd.y - 26 * beamEnd.scale);
        ctx.lineTo(beamEnd.x, beamEnd.y + 26 * beamEnd.scale);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }
    }
  }
  void W; void H;
}

function drawPalm(ctx, cam, palm) {
  const base = project(cam, palm.x, palm.y, palm.z);
  if (!base || base.depth > 5200) return;
  const hgt = 13 * palm.s * base.scale;
  if (hgt < 3) return;
  const leanX = palm.lean * hgt;
  const topX = base.x + leanX, topY = base.y - hgt;
  ctx.beginPath();
  ctx.moveTo(base.x, base.y);
  ctx.quadraticCurveTo(base.x + leanX * 0.3, base.y - hgt * 0.6, topX, topY);
  ctx.lineWidth = Math.max(1, hgt * 0.055);
  ctx.strokeStyle = '#7a5c3d';
  ctx.stroke();
  ctx.lineWidth = Math.max(1, hgt * 0.045);
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2 + palm.seed;
    const fx = Math.cos(ang) * hgt * 0.46;
    const fy = Math.sin(ang) * hgt * 0.14 - hgt * 0.16;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(topX + fx * 0.6, topY + fy - hgt * 0.13, topX + fx, topY + fy + hgt * 0.16);
    ctx.strokeStyle = i % 2 ? '#2e8b4f' : '#3aa35c';
    ctx.stroke();
  }
  // Coconuts.
  ctx.beginPath();
  ctx.arc(topX, topY + hgt * 0.05, Math.max(1, hgt * 0.05), 0, Math.PI * 2);
  ctx.fillStyle = '#8a6b35';
  ctx.fill();
}

function drawHouse(ctx, cam, house, dusk) {
  const base = project(cam, house.x, house.y, house.z);
  if (!base || base.depth > 6200) return;
  const w = 11 * house.s * base.scale;
  const h = 6.4 * house.s * base.scale;
  if (w < 2.5) return;
  const wall = ['#f2e4c8', '#e8d9b8', '#dfe9e4', '#f4dcc4'][Math.floor(house.seed) % 4];
  ctx.fillStyle = wall;
  ctx.fillRect(base.x - w / 2, base.y - h, w, h);
  const roofCol = house.roof < 0.45 ? '#b5502e' : house.roof < 0.75 ? '#7d8a92' : '#8c4a32';
  poly(ctx, [
    { x: base.x - w * 0.62, y: base.y - h },
    { x: base.x, y: base.y - h - w * 0.34 },
    { x: base.x + w * 0.62, y: base.y - h },
  ], roofCol);
  if (w > 9) {
    // Door and windows; windows glow amber after dusk.
    ctx.fillStyle = '#5b4230';
    ctx.fillRect(base.x - w * 0.09, base.y - h * 0.62, w * 0.18, h * 0.62);
    ctx.fillStyle = dusk > 0.3 ? '#ffd98a' : '#3d5a6b';
    ctx.fillRect(base.x - w * 0.38, base.y - h * 0.72, w * 0.17, h * 0.3);
    ctx.fillRect(base.x + w * 0.21, base.y - h * 0.72, w * 0.17, h * 0.3);
  }
}

function drawBoat(ctx, s, cam, boat) {
  const bob = Math.sin(s.time * 0.9 + boat.seed) * 0.5;
  const base = project(cam, boat.x, boat.y, 0.6 + bob);
  if (!base || base.depth > 7000) return;
  const w = 15 * base.scale;
  if (w < 3) return;
  // Hull, mast and a white lateen sail; wake trailing behind.
  ctx.beginPath();
  ctx.moveTo(base.x - w * 0.5, base.y);
  ctx.lineTo(base.x + w * 0.5, base.y);
  ctx.lineTo(base.x + w * 0.34, base.y + w * 0.13);
  ctx.lineTo(base.x - w * 0.34, base.y + w * 0.13);
  ctx.closePath();
  ctx.fillStyle = '#8c4a32';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(base.x, base.y);
  ctx.lineTo(base.x, base.y - w * 0.95);
  ctx.lineWidth = Math.max(1, w * 0.045);
  ctx.strokeStyle = '#5b4230';
  ctx.stroke();
  poly(ctx, [
    { x: base.x, y: base.y - w * 0.95 },
    { x: base.x + w * 0.52, y: base.y - w * 0.08 },
    { x: base.x, y: base.y - w * 0.08 },
  ], 'rgba(250,247,238,0.96)');
  ctx.globalAlpha = 0.3;
  ctx.beginPath();
  ctx.ellipse(base.x, base.y + w * 0.2, w * 0.85, w * 0.1, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.globalAlpha = 1;
}

// --- the mail plane (chase view) --------------------------------------------------
function drawPlane(ctx, s, ui, W, H) {
  const p = s.plane;
  const u = Math.min(W / 1280, H / 720);
  const cx = W / 2 + Math.sin(p.bank) * 26 * u;
  const cy = H * 0.665 - p.pitch * 150 * u;
  const span = 430 * u; // wingspan on screen
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(p.bank * 0.92);
  const body = '#f4f6f8';
  const accent = '#e8452c';
  const stripe = '#17617d';
  const shade = '#c9d4dc';

  // Soft shadow blob is drawn on the ground separately; here the airframe.
  // Main wing (high wing, slight dihedral, tapered tips, ailerons deflect with roll).
  const wingY = -span * 0.055;
  const tipY = wingY - span * 0.045;
  const aileron = ui.inputRoll * span * 0.02;
  for (const side of [-1, 1]) {
    poly(ctx, [
      { x: side * span * 0.045, y: wingY - span * 0.058 },
      { x: side * span * 0.5, y: tipY - span * 0.032 },
      { x: side * span * 0.5, y: tipY + span * 0.04 + side * aileron },
      { x: side * span * 0.045, y: wingY + span * 0.068 },
    ], side < 0 ? '#eef2f5' : '#e2e9ee');
    // Panel line along the wing spar.
    ctx.beginPath();
    ctx.moveTo(side * span * 0.06, wingY - span * 0.01);
    ctx.lineTo(side * span * 0.49, tipY + span * 0.002);
    ctx.lineWidth = 1.6 * u;
    ctx.strokeStyle = 'rgba(120,145,160,0.55)';
    ctx.stroke();
    // Red wingtip + navigation light.
    poly(ctx, [
      { x: side * span * 0.44, y: tipY - span * 0.024 },
      { x: side * span * 0.5, y: tipY - span * 0.02 },
      { x: side * span * 0.5, y: tipY + span * 0.026 + side * aileron },
      { x: side * span * 0.44, y: tipY + span * 0.03 },
    ], accent);
    ctx.beginPath();
    ctx.arc(side * span * 0.5, tipY + span * 0.004, 3.4 * u + 1, 0, Math.PI * 2);
    ctx.fillStyle = side < 0 ? '#ff3b30' : '#2ee66b';
    ctx.fill();
    // Wing strut down to the fuselage.
    ctx.beginPath();
    ctx.moveTo(side * span * 0.21, wingY + span * 0.028);
    ctx.lineTo(side * span * 0.052, span * 0.085);
    ctx.lineWidth = 4.4 * u + 1;
    ctx.strokeStyle = shade;
    ctx.stroke();
  }
  // Fuselage: tail near the camera at the bottom, nose away at the top.
  const fus = ctx.createLinearGradient(-span * 0.07, 0, span * 0.07, 0);
  fus.addColorStop(0, shade);
  fus.addColorStop(0.42, body);
  fus.addColorStop(0.62, '#ffffff');
  fus.addColorStop(1, shade);
  ctx.beginPath();
  ctx.moveTo(-span * 0.028, -span * 0.30); // nose top
  ctx.quadraticCurveTo(-span * 0.075, -span * 0.16, -span * 0.082, -span * 0.02);
  ctx.quadraticCurveTo(-span * 0.078, span * 0.13, -span * 0.045, span * 0.24);
  ctx.quadraticCurveTo(-span * 0.02, span * 0.30, 0, span * 0.305);
  ctx.quadraticCurveTo(span * 0.02, span * 0.30, span * 0.045, span * 0.24);
  ctx.quadraticCurveTo(span * 0.078, span * 0.13, span * 0.082, -span * 0.02);
  ctx.quadraticCurveTo(span * 0.075, -span * 0.16, span * 0.028, -span * 0.30);
  ctx.quadraticCurveTo(0, -span * 0.335, -span * 0.028, -span * 0.30);
  ctx.closePath();
  ctx.fillStyle = fus;
  ctx.fill();
  // Cheatline stripes running the length of the cabin.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * span * 0.068, -span * 0.13);
    ctx.quadraticCurveTo(side * span * 0.08, span * 0.02, side * span * 0.052, span * 0.22);
    ctx.lineWidth = span * 0.016;
    ctx.strokeStyle = stripe;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(side * span * 0.058, -span * 0.13);
    ctx.quadraticCurveTo(side * span * 0.07, span * 0.02, side * span * 0.044, span * 0.22);
    ctx.lineWidth = span * 0.008;
    ctx.strokeStyle = accent;
    ctx.stroke();
  }
  // Cabin windows and the mail door with sacks visible.
  ctx.fillStyle = '#17384a';
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const wy = -span * 0.10 + i * span * 0.075;
      ctx.beginPath();
      ctx.ellipse(side * span * 0.062, wy, span * 0.013, span * 0.026, side * 0.18, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = 'rgba(23,56,74,0.92)';
  ctx.beginPath();
  ctx.ellipse(0, -span * 0.155, span * 0.052, span * 0.045, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(170,220,240,0.75)';
  ctx.beginPath();
  ctx.ellipse(-span * 0.018, -span * 0.17, span * 0.02, span * 0.016, -0.5, 0, Math.PI * 2);
  ctx.fill();
  // Registration on the rear fuselage.
  ctx.save();
  ctx.translate(0, span * 0.098);
  ctx.font = `700 ${Math.max(8, span * 0.027)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = stripe;
  ctx.fillText('PK-MLR', 0, 0);
  ctx.restore();
  // Propeller blur disc at the nose + spinner.
  const propR = span * 0.115;
  ctx.beginPath();
  ctx.ellipse(0, -span * 0.315, propR, propR * 0.30, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(30,40,50,${0.10 + p.rpm * 0.16})`;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -span * 0.315, propR, propR * 0.30, 0, 0, Math.PI * 2);
  ctx.lineWidth = 2 * u + 0.6;
  ctx.strokeStyle = `rgba(30,40,50,${0.25 + p.rpm * 0.3})`;
  ctx.stroke();
  for (let i = 0; i < 2; i++) {
    const a = p.propAngle + i * Math.PI;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * propR * 0.12, -span * 0.315 + Math.sin(a) * propR * 0.035);
    ctx.lineTo(Math.cos(a) * propR, -span * 0.315 + Math.sin(a) * propR * 0.30);
    ctx.lineWidth = span * 0.014;
    ctx.strokeStyle = `rgba(24,32,40,${0.55 - p.rpm * 0.3})`;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(0, -span * 0.315, span * 0.02, span * 0.016, 0, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();
  // Tailplane and fin, elevator deflects with pitch input.
  const tailY = span * 0.265;
  const elev = ui.inputPitch * span * 0.016;
  for (const side of [-1, 1]) {
    poly(ctx, [
      { x: side * span * 0.03, y: tailY - span * 0.02 },
      { x: side * span * 0.20, y: tailY - span * 0.012 },
      { x: side * span * 0.20, y: tailY + span * 0.03 + elev },
      { x: side * span * 0.03, y: tailY + span * 0.038 },
    ], '#e8eef2');
    poly(ctx, [
      { x: side * span * 0.165, y: tailY - span * 0.014 },
      { x: side * span * 0.20, y: tailY - span * 0.012 },
      { x: side * span * 0.20, y: tailY + span * 0.03 + elev },
      { x: side * span * 0.165, y: tailY + span * 0.028 },
    ], accent);
  }
  poly(ctx, [
    { x: -span * 0.012, y: tailY + span * 0.02 },
    { x: -span * 0.010, y: tailY - span * 0.13 },
    { x: span * 0.028, y: tailY - span * 0.155 },
    { x: span * 0.038, y: tailY + span * 0.02 },
  ], accent);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.max(8, span * 0.036)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('✉', span * 0.013, tailY - span * 0.075);
  // Fixed gear with wheel spats; dust puffs while rolling fast on the strip.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * span * 0.045, span * 0.07);
    ctx.lineTo(side * span * 0.085, span * 0.145);
    ctx.lineWidth = span * 0.013;
    ctx.strokeStyle = '#5a6a75';
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(side * span * 0.09, span * 0.155, span * 0.02, span * 0.03, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#222a30';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(side * span * 0.09, span * 0.155, span * 0.009, span * 0.015, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#9fb2bd';
    ctx.fill();
  }
  ctx.restore();
  // Ground shadow: an ellipse on the surface below, shrinking with height.
  const groundH = Math.max(0, terrainHeight(p.x, p.y));
  const agl = p.z - groundH;
  if (agl < 260 && !p.ground) {
    ctx.save();
    ctx.globalAlpha = clamp(0.34 - agl / 900, 0.05, 0.34);
    ctx.beginPath();
    ctx.ellipse(cx + agl * 0.35 * u, cy + span * 0.34 + agl * 0.55 * u, span * 0.42, span * 0.07, p.bank * 0.5, 0, Math.PI * 2);
    ctx.fillStyle = '#04222e';
    ctx.fill();
    ctx.restore();
  }
}

function drawCockpit(ctx, s, ui, W, H) {
  const p = s.plane;
  const u = Math.min(W / 1280, H / 720);
  // Nose and prop ahead, glareshield and panel below.
  ctx.beginPath();
  ctx.ellipse(W / 2, H * 0.62, 120 * u, 46 * u, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(30,40,50,${0.10 + p.rpm * 0.14})`;
  ctx.fill();
  poly(ctx, [
    { x: W / 2 - 95 * u, y: H }, { x: W / 2 - 52 * u, y: H * 0.66 },
    { x: W / 2 + 52 * u, y: H * 0.66 }, { x: W / 2 + 95 * u, y: H },
  ], '#e8eef2');
  poly(ctx, [
    { x: W / 2 - 95 * u, y: H }, { x: W / 2 - 52 * u, y: H * 0.66 },
    { x: W / 2 - 30 * u, y: H * 0.66 }, { x: W / 2 - 55 * u, y: H },
  ], '#17617d');
  const panelY = H - 148 * u;
  ctx.fillStyle = '#141e28';
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, panelY + 40 * u);
  ctx.quadraticCurveTo(W / 2, panelY - 34 * u, W, panelY + 40 * u);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,190,215,0.35)';
  ctx.lineWidth = 2 * u;
  ctx.stroke();
  // Yoke that moves with the controls.
  const yokeX = W / 2 + ui.inputRoll * 60 * u;
  const yokeY = H - 62 * u - ui.inputPitch * 26 * u;
  ctx.beginPath();
  ctx.moveTo(W / 2, H - 6 * u);
  ctx.lineTo(yokeX, yokeY);
  ctx.lineWidth = 13 * u;
  ctx.strokeStyle = '#2b3947';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(yokeX, yokeY, 44 * u, Math.PI * 1.08, Math.PI * 1.92);
  ctx.lineWidth = 13 * u;
  ctx.strokeStyle = '#33465a';
  ctx.stroke();
  ctx.fillStyle = '#e8452c';
  ctx.beginPath();
  ctx.arc(yokeX, yokeY - 40 * u, 9 * u, 0, Math.PI * 2);
  ctx.fill();
}

// --- HUD ------------------------------------------------------------------------
function panel(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(8,22,34,0.62)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(150,205,230,0.38)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}
function text(ctx, str, x, y, size, color, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function dial(ctx, cx, cy, r, frac, label, value, unit, color, redFrom) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10,26,40,0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(150,205,230,0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  const a0 = Math.PI * 0.75, sweep = Math.PI * 1.5;
  // Tick marks and the red arc near the limit.
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (i / 10) * sweep;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82);
    ctx.lineTo(cx + Math.cos(a) * r * 0.94, cy + Math.sin(a) * r * 0.94);
    ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.2;
    ctx.strokeStyle = 'rgba(220,240,250,0.8)';
    ctx.stroke();
  }
  if (redFrom !== undefined) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.88, a0 + redFrom * sweep, a0 + sweep);
    ctx.lineWidth = r * 0.09;
    ctx.strokeStyle = 'rgba(255,70,50,0.85)';
    ctx.stroke();
  }
  const a = a0 + clamp(frac, 0, 1) * sweep;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
  ctx.fillStyle = '#dfeef6';
  ctx.fill();
  text(ctx, label, cx, cy + r * 0.46, r * 0.24, '#9fc6da', 'center', 700);
  text(ctx, value, cx, cy + r * 0.72, r * 0.34, '#ffffff', 'center', 800);
  if (unit) text(ctx, unit, cx + r * 0.52, cy + r * 0.72, r * 0.2, '#9fc6da', 'left', 600);
}
function bar(ctx, x, y, w, h, frac, color, label, value) {
  text(ctx, label, x, y - h * 0.72, h * 0.95, '#9fc6da', 'left', 700);
  text(ctx, value, x + w, y - h * 0.72, h * 0.95, '#ffffff', 'right', 700);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  if (frac > 0.005) {
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(h, w * clamp(frac, 0, 1)), h, h / 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

function drawHUD(ctx, s, ui, W, H) {
  const p = s.plane;
  const u = Math.min(W / 1280, H / 720);
  const route = routeInfo(s);
  const wind = windVector(s);
  const speedKt = p.speed * KT;
  const stallKt = stallSpeed(p) * KT;
  const altFt = Math.max(0, p.z) * FT;
  const aglFt = Math.max(0, p.z - Math.max(0, terrainHeight(p.x, p.y))) * FT;
  ui.buttons = [];

  // Objective panel, top-left: route, distance, ETA, score.
  panel(ctx, 16 * u, 14 * u, 318 * u, 104 * u, 12 * u);
  text(ctx, `✉ LEG ${s.leg}/${ISLANDS.length - 1}  →  ${route.dest.name.toUpperCase()}`, 30 * u, 36 * u, 17 * u, '#ffd98a', 'left', 800);
  const distNm = route.dist / 1852;
  const eta = `${Math.floor(route.etaSec / 60)}:${String(Math.floor(route.etaSec % 60)).padStart(2, '0')}`;
  text(ctx, `${distNm.toFixed(1)} nm   bearing ${String(Math.round(route.bearingDeg)).padStart(3, '0')}°   ETA ${eta}`, 30 * u, 62 * u, 15.5 * u, '#eaf6fc');
  text(ctx, `strip ${route.dest.strip} m · cargo ${p.cargo} kg · score ${s.score}`, 30 * u, 86 * u, 14.5 * u, '#b9d9ea');
  text(ctx, `delivered ${s.deliveries}/${ISLANDS.length - 1}${s.bestLanding ? ` · best landing ${s.bestLanding}` : ''}`, 30 * u, 107 * u, 13.5 * u, '#8fb8cc');

  // Compass tape, top-centre, with destination bug and wind arrow.
  const cw = 430 * u, cx0 = W / 2 - cw / 2, cy0 = 14 * u;
  panel(ctx, cx0, cy0, cw, 52 * u, 12 * u);
  const hdg = route.headingDeg;
  for (let d = -60; d <= 60; d += 5) {
    let deg = Math.round((hdg + d) / 5) * 5;
    const off = wrapAngle(((deg - hdg) * Math.PI) / 180) * 180 / Math.PI;
    if (Math.abs(off) > 58) continue;
    const x = W / 2 + off * (cw / 124);
    deg = ((deg % 360) + 360) % 360;
    const cardinal = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[deg];
    if (cardinal) text(ctx, cardinal, x, cy0 + 20 * u, 16 * u, cardinal === 'N' ? '#ffd98a' : '#eaf6fc', 'center', 800);
    else if (deg % 30 === 0) text(ctx, String(deg / 10).padStart(2, '0'), x, cy0 + 20 * u, 13 * u, '#9fc6da', 'center', 700);
    ctx.beginPath();
    ctx.moveTo(x, cy0 + 34 * u);
    ctx.lineTo(x, cy0 + (deg % 30 === 0 ? 44 : 39) * u);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(220,240,250,0.75)';
    ctx.stroke();
  }
  // Destination bug (amber diamond) and wind-from arrow (cyan).
  const bugOff = wrapAngle(((route.bearingDeg - hdg) * Math.PI) / 180) * 180 / Math.PI;
  if (Math.abs(bugOff) <= 58) {
    const bx = W / 2 + bugOff * (cw / 124);
    ctx.beginPath();
    ctx.moveTo(bx, cy0 + 40 * u); ctx.lineTo(bx - 6 * u, cy0 + 50 * u); ctx.lineTo(bx + 6 * u, cy0 + 50 * u);
    ctx.closePath();
    ctx.fillStyle = '#ffb740';
    ctx.fill();
  }
  const windOff = wrapAngle(((wind.fromDeg - hdg) * Math.PI) / 180) * 180 / Math.PI;
  if (Math.abs(windOff) <= 58) {
    const wx = W / 2 + windOff * (cw / 124);
    text(ctx, '▼', wx, cy0 + 9 * u, 11 * u, '#57d7f2', 'center', 800);
  }
  ctx.beginPath();
  ctx.moveTo(W / 2, cy0 + 30 * u); ctx.lineTo(W / 2 - 7 * u, cy0 + 44 * u); ctx.lineTo(W / 2 + 7 * u, cy0 + 44 * u);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  text(ctx, String(Math.round(hdg)).padStart(3, '0') + '°', W / 2, cy0 + 62 * u, 15 * u, '#ffffff', 'center', 800);

  // Minimap / route chart, top-right, with wind readout under it.
  const mw = 196 * u, mh = 196 * u, mx = W - mw - 16 * u, my = 14 * u;
  panel(ctx, mx, my, mw, mh + 40 * u, 12 * u);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(mx + 6 * u, my + 6 * u, mw - 12 * u, mh - 12 * u, 8 * u);
  ctx.clip();
  ctx.fillStyle = '#0d3d5c';
  ctx.fillRect(mx, my, mw, mh);
  const mapScale = (mh - 16 * u) / 27000;
  const toMap = (x, y) => ({
    x: mx + mw / 2 + (x - 200) * mapScale * 1.5,
    y: my + mh - 14 * u - (y + 1400) * mapScale,
  });
  // Route line through the islands.
  ctx.beginPath();
  ISLANDS.forEach((isle, i) => {
    const pt = toMap(isle.x, isle.y);
    if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
  });
  ctx.lineWidth = 1.6 * u;
  ctx.setLineDash([5 * u, 4 * u]);
  ctx.strokeStyle = 'rgba(255,183,64,0.75)';
  ctx.stroke();
  ctx.setLineDash([]);
  ISLANDS.forEach((isle, i) => {
    const pt = toMap(isle.x, isle.y);
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y, isle.r * mapScale * 1.5, isle.r * mapScale, 0, 0, Math.PI * 2);
    ctx.fillStyle = i === s.leg ? '#7fc46a' : i < s.leg ? '#4d8a5c' : '#5da05e';
    ctx.fill();
    ctx.strokeStyle = 'rgba(238,220,168,0.9)';
    ctx.lineWidth = 1.4 * u;
    ctx.stroke();
    if (i === s.leg) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 9 * u + Math.sin(s.time * 3) * 2 * u, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffb740';
      ctx.lineWidth = 2 * u;
      ctx.stroke();
    }
    const labelRight = pt.x > mx + mw - 76 * u;
    text(ctx, isle.name.split(' ')[0], pt.x + (labelRight ? -8 * u : 8 * u), pt.y, 10.5 * u, '#eaf6fc', labelRight ? 'right' : 'left', 700);
  });
  // Thermals as cyan spirals on the chart.
  for (const th of THERMALS) {
    const pt = toMap(th.x, th.y);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4.5 * u, s.time, s.time + Math.PI * 1.5);
    ctx.strokeStyle = 'rgba(87,215,242,0.9)';
    ctx.lineWidth = 1.6 * u;
    ctx.stroke();
  }
  // Own ship: a plane glyph rotated to heading.
  const own = toMap(p.x, p.y);
  ctx.save();
  ctx.translate(own.x, own.y);
  ctx.rotate(p.heading);
  ctx.beginPath();
  ctx.moveTo(0, -9 * u); ctx.lineTo(6 * u, 7 * u); ctx.lineTo(0, 3.4 * u); ctx.lineTo(-6 * u, 7 * u);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#17617d';
  ctx.lineWidth = 1.2 * u;
  ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
  // Wind arrow + numbers under the chart.
  const wcx = mx + 30 * u, wcy = my + mh + 19 * u;
  ctx.save();
  ctx.translate(wcx, wcy);
  ctx.rotate(((wind.fromDeg + 180) * Math.PI) / 180);
  ctx.beginPath();
  ctx.moveTo(0, -11 * u); ctx.lineTo(5 * u, 4 * u); ctx.lineTo(0, 0); ctx.lineTo(-5 * u, 4 * u);
  ctx.closePath();
  ctx.fillStyle = '#57d7f2';
  ctx.fill();
  ctx.restore();
  text(ctx, `WIND ${String(wind.fromDeg).padStart(3, '0')}°/${Math.round(wind.kt)} kt`, mx + 50 * u, wcy - 7 * u, 14 * u, '#eaf6fc', 'left', 800);
  text(ctx, `x-wind ${route.crosswindKt.toFixed(0)} kt · drift ${(Math.hypot(wind.x, wind.y) * KT).toFixed(0)} kt`, mx + 50 * u, wcy + 12 * u, 12 * u, '#9fc6da');

  // Flight instruments, bottom-left: airspeed (stall arc), altitude, VSI.
  const gy = H - 108 * u;
  panel(ctx, 16 * u, gy - 76 * u, 316 * u, 168 * u, 14 * u);
  dial(ctx, 92 * u, gy, 62 * u, speedKt / 160, 'AIRSPEED', String(Math.round(speedKt)), 'kt',
    s.stall ? '#ff5040' : '#57d7f2', stallKt / 160);
  // Stall marker label under the speed dial.
  text(ctx, `STALL ${Math.round(stallKt)} kt`, 92 * u, gy + 76 * u, 12.5 * u, s.stall ? '#ff7a6b' : '#ffb740', 'center', 800);
  dial(ctx, 232 * u, gy - 8 * u, 52 * u, (altFt % 10000) / 10000, 'ALTITUDE', String(Math.round(altFt)), 'ft', '#ffd98a');
  text(ctx, `AGL ${Math.round(aglFt)} ft`, 232 * u, gy + 62 * u, 12.5 * u, aglFt < 220 && !p.ground ? '#ffb740' : '#9fc6da', 'center', 800);
  // VSI tape on the right edge of the instrument panel.
  const vx = 308 * u, vTop = gy - 50 * u, vH = 108 * u;
  ctx.beginPath();
  ctx.roundRect(vx - 9 * u, vTop, 18 * u, vH, 6 * u);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fill();
  const vFrac = clamp(p.vspeed / 9, -1, 1);
  ctx.beginPath();
  ctx.roundRect(vx - 9 * u, vTop + vH / 2 - Math.max(0, vFrac) * vH / 2, 18 * u, Math.abs(vFrac) * vH / 2, 5 * u);
  ctx.fillStyle = p.vspeed >= 0 ? '#2ee66b' : '#ffb740';
  ctx.fill();
  text(ctx, 'VSI', vx, vTop - 12 * u, 11 * u, '#9fc6da', 'center', 800);
  text(ctx, `${p.vspeed >= 0 ? '+' : ''}${Math.round(p.vspeed * FT * 60 / 10) * 10}`, vx, vTop + vH + 14 * u, 11.5 * u, '#ffffff', 'center', 700);

  // Engine / airframe systems, bottom-right: throttle, RPM, fuel, cargo, flaps, lift.
  const sx0 = W - 252 * u, sy0 = H - 208 * u;
  panel(ctx, sx0, sy0, 236 * u, 192 * u, 14 * u);
  bar(ctx, sx0 + 18 * u, sy0 + 34 * u, 150 * u, 13 * u, p.throttle, '#ffb740', 'THROTTLE', `${Math.round(p.throttle * 100)}%`);
  text(ctx, `RPM ${Math.round(650 + p.rpm * 1850)}`, sx0 + 218 * u, sy0 + 42 * u, 11 * u, '#9fc6da', 'right', 700);
  bar(ctx, sx0 + 18 * u, sy0 + 76 * u, 200 * u, 13 * u, p.fuel / 100,
    p.fuel < 18 ? '#ff5040' : '#2ee66b', 'FUEL', `${Math.round(p.fuel)}%`);
  bar(ctx, sx0 + 18 * u, sy0 + 118 * u, 200 * u, 13 * u, p.cargo / 450, '#c792ff', 'MAIL CARGO', `${p.cargo} kg`);
  // Flaps indicator + thermal lift meter.
  text(ctx, 'FLAPS', sx0 + 18 * u, sy0 + 148 * u, 12.5 * u, '#9fc6da', 'left', 700);
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.roundRect(sx0 + (72 + i * 30) * u, sy0 + 139 * u, 24 * u, 16 * u, 4 * u);
    ctx.fillStyle = i <= p.flaps ? (p.flaps ? '#57d7f2' : 'rgba(255,255,255,0.22)') : 'rgba(255,255,255,0.10)';
    ctx.fill();
    text(ctx, ['UP', 'T/O', 'LDG'][i], sx0 + (84 + i * 30) * u, sy0 + 147 * u, 10 * u, i <= p.flaps && p.flaps ? '#06222e' : '#9fc6da', 'center', 800);
  }
  const lift = s.thermalLift;
  text(ctx, 'THERMAL', sx0 + 18 * u, sy0 + 170 * u, 12.5 * u, '#9fc6da', 'left', 700);
  ctx.beginPath();
  ctx.roundRect(sx0 + 92 * u, sy0 + 163 * u, 86 * u, 13 * u, 6 * u);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fill();
  if (lift > 0.05) {
    ctx.beginPath();
    ctx.roundRect(sx0 + 92 * u, sy0 + 163 * u, Math.max(10 * u, 86 * u * clamp(lift / 4.4, 0, 1)), 13 * u, 6 * u);
    ctx.fillStyle = '#57d7f2';
    ctx.fill();
  }
  text(ctx, lift > 0.05 ? `+${lift.toFixed(1)} m/s` : '—', sx0 + 218 * u, sy0 + 170 * u, 12.5 * u, lift > 0.05 ? '#57d7f2' : '#9fc6da', 'right', 800);

  // Throttle slider (mouse-draggable) on the far right edge.
  const tx = W - 44 * u, tTop = H * 0.405, tH = H * 0.235;
  panel(ctx, tx - 14 * u, tTop - 26 * u, 40 * u, tH + 52 * u, 12 * u);
  text(ctx, 'THR', tx + 6 * u, tTop - 13 * u, 11 * u, '#9fc6da', 'center', 800);
  ctx.beginPath();
  ctx.roundRect(tx, tTop, 12 * u, tH, 6 * u);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(tx, tTop + tH * (1 - p.throttle), 12 * u, tH * p.throttle, 6 * u);
  ctx.fillStyle = '#ffb740';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(tx + 6 * u, tTop + tH * (1 - p.throttle), 11 * u, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#17617d';
  ctx.lineWidth = 2 * u;
  ctx.stroke();
  ui.throttleTrack = { x: tx - 14 * u, y: tTop, w: 40 * u, h: tH };

  // Centre flight-path marker and pitch ladder.
  const fpmY = H * 0.455 - p.pitch * 320 * u;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2 * u;
  ctx.beginPath();
  ctx.arc(W / 2, fpmY, 13 * u, 0, Math.PI * 2);
  ctx.moveTo(W / 2 - 34 * u, fpmY); ctx.lineTo(W / 2 - 14 * u, fpmY);
  ctx.moveTo(W / 2 + 14 * u, fpmY); ctx.lineTo(W / 2 + 34 * u, fpmY);
  ctx.moveTo(W / 2, fpmY - 20 * u); ctx.lineTo(W / 2, fpmY - 14 * u);
  ctx.stroke();
  for (const deg of [-10, -5, 5, 10]) {
    const y = H * 0.455 - (p.pitch + deg * Math.PI / 180) * 320 * u;
    if (Math.abs(y - H * 0.455) > H * 0.2) continue;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 52 * u, y); ctx.lineTo(W / 2 - 22 * u, y);
    ctx.moveTo(W / 2 + 22 * u, y); ctx.lineTo(W / 2 + 52 * u, y);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1.4 * u;
    ctx.stroke();
    text(ctx, String(Math.abs(deg)), W / 2 - 62 * u, y, 11 * u, 'rgba(255,255,255,0.65)', 'right', 700);
  }
  // Bank pointer arc above the marker.
  ctx.beginPath();
  ctx.arc(W / 2, H * 0.455, 86 * u, Math.PI * 1.28, Math.PI * 1.72);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.6 * u;
  ctx.stroke();
  const bankA = -Math.PI / 2 + p.bank;
  ctx.beginPath();
  ctx.moveTo(W / 2 + Math.cos(bankA) * 78 * u, H * 0.455 + Math.sin(bankA) * 78 * u);
  ctx.lineTo(W / 2 + Math.cos(bankA) * 94 * u, H * 0.455 + Math.sin(bankA) * 94 * u);
  ctx.strokeStyle = '#ffb740';
  ctx.lineWidth = 3 * u;
  ctx.stroke();

  // Warnings.
  let warnY = 96 * u;
  const warn = (str, color) => {
    panel(ctx, W / 2 - 130 * u, warnY, 260 * u, 34 * u, 9 * u);
    text(ctx, str, W / 2, warnY + 17 * u, 16 * u, color, 'center', 800);
    warnY += 42 * u;
  };
  if (s.stall && Math.sin(s.time * 9) > -0.35) warn(s.spin > 0.25 ? '⚠ SPIN — opposite rudder, nose down' : '⚠ STALL', '#ff6b5a');
  if (p.fuel < 15 && p.fuel > 0) warn('⚠ LOW FUEL', '#ffb740');
  if (p.fuel <= 0 && !p.ground) warn('⚠ ENGINE OUT — glide to the strip', '#ff6b5a');
  if (!p.ground && aglFt < 160 && speedKt > stallKt * 1.5 && route.dist > 900) warn('⚠ LOW — climb or land', '#ffb740');

  // Message toast, bottom-centre.
  if (s.messageT > 0 && s.message) {
    ctx.font = `700 ${15.5 * u}px system-ui, sans-serif`;
    const w = Math.min(W * 0.56, ctx.measureText(s.message).width + 44 * u);
    panel(ctx, W / 2 - w / 2, H - 108 * u, w, 38 * u, 11 * u);
    text(ctx, s.message, W / 2, H - 89 * u, 15.5 * u, '#ffffff', 'center', 700);
  }
  // Landing score breakdown while rolling out / parked after a delivery.
  if (s.lastLanding && (s.phase === 'rollout' || s.phase === 'parked') && s.messageT > 0) {
    const L = s.lastLanding;
    // Card sits left of the THR slider (whose panel starts at W - 58u) with a
    // clear margin, so no line of the breakdown runs under the slider.
    const bx = W - 326 * u, by = H - 344 * u;
    panel(ctx, bx, by, 252 * u, 118 * u, 14 * u);
    text(ctx, `LANDING ${L.total}/100`, bx + 18 * u, by + 24 * u, 15 * u, '#ffd98a', 'left', 800);
    text(ctx, L.grade, bx + 234 * u, by + 24 * u, 11.5 * u, '#57d7f2', 'right', 800);
    text(ctx, `touchdown ${Math.round(L.speedKt)} kt · sink ${L.sink.toFixed(1)} m/s`, bx + 18 * u, by + 52 * u, 13 * u, '#eaf6fc');
    text(ctx, `zone ${Math.round(L.zonePos * 100)}% of strip · ${Math.abs(L.across).toFixed(0)} m off centre`, bx + 18 * u, by + 76 * u, 13 * u, '#b9d9ea');
    text(ctx, `+${L.total * 10} pts landing bonus`, bx + 18 * u, by + 100 * u, 13 * u, '#8fb8cc');
  }
  // Clickable buttons, bottom-centre-right.
  const buttons = [
    { id: 'camera', label: ui.camera === 'cockpit' ? 'CHASE' : 'COCKPIT' },
    { id: 'pause', label: ui.paused ? 'RESUME' : 'PAUSE' },
    { id: 'help', label: 'HELP' },
    { id: 'mute', label: ui.muted ? 'SOUND ON' : 'MUTE' },
  ];
  let bx = W / 2 - 164 * u;
  for (const b of buttons) {
    const bw = 74 * u, bh = 30 * u, by = H - 56 * u;
    panel(ctx, bx, by, bw, bh, 9 * u);
    text(ctx, b.label, bx + bw / 2, by + bh / 2, 11.5 * u, '#d9eef8', 'center', 800);
    ui.buttons.push({ id: b.id, x: bx, y: by, w: bw, h: bh });
    bx += bw + 8 * u;
  }
  // Controls hint centred under the button row, raised clear of the frame's
  // bottom edge (and clear of the instrument panel it used to sit under).
  const hint = 'Arrows/WASD fly · Shift/Ctrl throttle · F flaps · Space brake · C camera · H help';
  text(ctx, hint, W / 2 + u, H - 21 * u, 11.5 * u, 'rgba(4,24,36,0.55)', 'center', 600);
  text(ctx, hint, W / 2, H - 22 * u, 11.5 * u, 'rgba(220,240,250,0.92)', 'center', 600);
}

function drawOverlay(ctx, s, ui, W, H) {
  const u = Math.min(W / 1280, H / 720);
  const dim = (alpha) => { ctx.fillStyle = `rgba(4,14,24,${alpha})`; ctx.fillRect(0, 0, W, H); };
  if (ui.help) {
    dim(0.62);
    const w = 640 * u, h = 520 * u, x = W / 2 - w / 2, y = H / 2 - h / 2;
    panel(ctx, x, y, w, h, 18 * u);
    text(ctx, 'NUSANTARA MAIL RUN', W / 2, y + 44 * u, 30 * u, '#ffd98a', 'center', 800);
    text(ctx, 'Fly the mail between five island strips before dark.', W / 2, y + 78 * u, 16 * u, '#eaf6fc', 'center');
    const lines = [
      ['↑ / ↓  or  W / S', 'pitch (nose down / up)'],
      ['← / →  or  A / D', 'bank and turn'],
      ['Shift / Ctrl  or  + / −', 'throttle up / down (or drag THR, mouse wheel)'],
      ['Mouse', 'hold and move to steer'],
      ['F', 'flaps UP → T/O → LDG (lower stall, more drag)'],
      ['Space', 'wheel brakes on the strip'],
      ['C', 'chase / cockpit camera'],
      ['P · M · R', 'pause · mute · restart leg'],
      ['', ''],
      ['Watch the systems', 'cargo raises stall speed; crosswind drifts you off'],
      ['', 'the centreline; thermals (birds + rings) give free lift;'],
      ['', 'fuel burns faster at full throttle with a heavy load.'],
      ['Landing score', 'touchdown zone, sink rate, speed, centreline, alignment.'],
      ['PAPI lights', '2 white + 2 red beside the threshold = on glidepath.'],
    ];
    lines.forEach(([k, v], i) => {
      const ly = y + 122 * u + i * 27 * u;
      text(ctx, k, x + 36 * u, ly, 15 * u, '#57d7f2', 'left', 800);
      text(ctx, v, x + 252 * u, ly, 15 * u, '#eaf6fc', 'left');
    });
    text(ctx, 'Press H or click HELP to return to the sky', W / 2, y + h - 30 * u, 14 * u, '#9fc6da', 'center', 700);
    return;
  }
  if (ui.paused) {
    dim(0.45);
    text(ctx, 'PAUSED', W / 2, H / 2 - 16 * u, 44 * u, '#ffffff', 'center', 800);
    text(ctx, 'P to resume · H for help · R to restart the leg', W / 2, H / 2 + 26 * u, 16 * u, '#b9d9ea', 'center');
    return;
  }
  if (s.phase === 'crashed') {
    dim(0.5);
    text(ctx, '✉ MAIL DELAYED', W / 2, H / 2 - 58 * u, 40 * u, '#ff8a76', 'center', 800);
    text(ctx, s.message, W / 2, H / 2 - 12 * u, 17 * u, '#ffffff', 'center', 700);
    text(ctx, `Score ${s.score} · deliveries ${s.deliveries}/${ISLANDS.length - 1}`, W / 2, H / 2 + 24 * u, 16 * u, '#b9d9ea', 'center');
    text(ctx, 'Press R to fly this leg again', W / 2, H / 2 + 58 * u, 17 * u, '#ffd98a', 'center', 800);
    return;
  }
  if (s.phase === 'done') {
    dim(0.42);
    text(ctx, '🌅 ALL MAIL DELIVERED', W / 2, H / 2 - 70 * u, 40 * u, '#ffd98a', 'center', 800);
    text(ctx, `Final score ${s.score} · best landing ${s.bestLanding}/100`, W / 2, H / 2 - 22 * u, 19 * u, '#ffffff', 'center', 800);
    text(ctx, 'Five strips, one sunset, no soggy letters.', W / 2, H / 2 + 12 * u, 16 * u, '#b9d9ea', 'center');
    text(ctx, 'Press R to fly the route again from Port Laras', W / 2, H / 2 + 52 * u, 16 * u, '#ffd98a', 'center', 800);
  }
}

// --- frame ------------------------------------------------------------------------
export function draw(ctx, s, ui, W, H) {
  const dest = ISLANDS[s.leg];
  const day = ui.dayOverride !== null && ui.dayOverride !== undefined ? ui.dayOverride : dest.day;
  const pal = palette(day);
  const cam = makeCamera(s, ui, W, H);
  drawSky(ctx, s, cam, pal, W, H, day);
  drawTerrain(ctx, s, cam, pal, W, H, day);
  drawThermals(ctx, s, cam);
  drawRunways(ctx, s, cam, pal, W, H, day);
  drawObjects(ctx, s, cam, W, H, day);
  if (cam.cockpit) drawCockpit(ctx, s, ui, W, H);
  else drawPlane(ctx, s, ui, W, H);
  // Vignette to seat the scene.
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(2,10,18,0.34)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  drawHUD(ctx, s, ui, W, H);
  drawOverlay(ctx, s, ui, W, H);
}
