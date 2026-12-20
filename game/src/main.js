// Nusantara Mail Run — boot, input and the fixed-timestep loop.
// Fly a high-wing mail plane between five archipelago strips before dark:
// manage airspeed vs a cargo-shifted stall, crosswind drift, thermal lift,
// fuel burn and flap settings, then grease the landing for score.
// ?seed=N fixes the world. ?shot=cover|approach|landing|dusk stages a real
// gameplay state (same sim, same renderer, HUD on, no overlays) for screenshots.
import { createState, resetLeg, step, ISLANDS, runwayFrame, clamp } from './world.js';
import { draw } from './render.js';
import { Sound } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || 20261220;
const shot = params.get('shot');

const state = createState(seed);
const sound = new Sound();
const ui = {
  camera: 'chase',
  paused: false,
  help: false,
  muted: false,
  inputPitch: 0,
  inputRoll: 0,
  buttons: [],
  throttleTrack: null,
  dayOverride: null,
  frozen: false,
};

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

// --- screenshot staging: real states, held pose, live HUD ---------------------
function stageShot(name) {
  const place = (leg, distBefore, altAbove, opts = {}) => {
    state.leg = leg;
    resetLeg(state, true);
    const dest = ISLANDS[leg];
    const f = runwayFrame(dest);
    const p = state.plane;
    const lateral = opts.lateral || 0;
    p.x = dest.x - f.fx * (dest.strip / 2 + distBefore) + f.rx * lateral;
    p.y = dest.y - f.fy * (dest.strip / 2 + distBefore) + f.ry * lateral;
    p.z = dest.elev + altAbove;
    p.heading = f.h + (opts.headingOff || 0);
    p.pitch = opts.pitch ?? -0.05;
    p.bank = opts.bank || 0;
    p.speed = opts.speed ?? 47;
    p.throttle = opts.throttle ?? 0.64;
    p.rpm = p.throttle;
    p.fuel = opts.fuel ?? 76;
    p.flaps = opts.flaps ?? 0;
    p.vspeed = Math.sin(p.pitch) * p.speed;
    p.ground = false;
    state.phase = 'fly';
    state.time = opts.time ?? 42;
    state.score = opts.score ?? 0;
    state.deliveries = leg - 1;
    state.message = opts.message || state.message;
    state.messageT = 60;
    ui.dayOverride = opts.day ?? null;
    ui.frozen = true;
    return p;
  };
  if (name === 'cover') {
    // Batu Api: volcano island, strip and approach gates ahead, thermal birds
    // off the wing, cargo aboard, golden light.
    place(3, 1240, 196, {
      lateral: 230, headingOff: -0.1, bank: 0.17, speed: 49, throttle: 0.68,
      fuel: 71, flaps: 1, score: 1840, day: 0.62, time: 47,
      message: 'Deliver 260 kg of mail to Batu Api — ride the thermal, land on the strip',
    });
  } else if (name === 'approach') {
    // Seroja final: flaps down, PAPI and windsock in view, crosswind working.
    place(4, 880, 96, {
      lateral: 26, headingOff: 0.045, bank: -0.06, speed: 33.5, throttle: 0.46,
      fuel: 54, flaps: 2, score: 3260, day: 0.74, time: 63,
      pitch: -0.062,
      message: 'Final at Seroja — 370 m strip, 15 kt crosswind. Two white, two red',
    });
  } else if (name === 'landing') {
    // Mutiara rollout just after a greased touchdown, score breakdown up.
    const p = place(1, 0, 0, {
      speed: 17, throttle: 0.08, fuel: 88, flaps: 2, score: 512, day: 0.38, time: 28,
      pitch: 0, message: 'GREASED IT — landing 91/100 at Mutiara. Brake to a stop',
    });
    const dest = ISLANDS[1];
    const f = runwayFrame(dest);
    p.x = dest.x + f.fx * -60 + f.rx * 2;
    p.y = dest.y + f.fy * -60 + f.ry * 2;
    p.z = dest.elev + 2.2;
    p.heading = f.h;
    p.bank = 0;
    p.vspeed = 0;
    p.ground = true;
    state.phase = 'rollout';
    state.lastLanding = { total: 91, grade: 'GREASED IT', zonePos: 0.21, sink: 0.8, speedKt: 57, across: 2 };
    state.bestLanding = 91;
  } else if (name === 'dusk') {
    // Senja Light at last light: edge lights, lighthouse, village windows.
    place(5, 1480, 185, {
      lateral: -90, headingOff: 0.05, bank: -0.11, speed: 44, throttle: 0.6,
      fuel: 38, flaps: 1, score: 4890, day: 0.92, time: 81,
      message: 'Last light at Senja Light — 330 m of strip and the whole route behind you',
    });
  } else {
    ui.frozen = false;
  }
}
if (shot) stageShot(shot);

// --- input ----------------------------------------------------------------------
const keys = new Set();
let mouseSteer = null;
let draggingThrottle = false;

function restart() {
  if (state.phase === 'done') {
    state.leg = 1;
    state.deliveries = 0;
    state.score = 0;
    state.bestLanding = 0;
    state.lastLanding = null;
  }
  resetLeg(state, true);
  ui.paused = false;
  ui.help = false;
}

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  sound.start();
  if (e.repeat) { keys.add(k); return; }
  keys.add(k);
  if (k === 'f') {
    state.plane.flaps = (state.plane.flaps + 1) % 3;
    sound.click();
  } else if (k === 'c') {
    ui.camera = ui.camera === 'chase' ? 'cockpit' : 'chase';
  } else if (k === 'p') {
    ui.paused = !ui.paused;
  } else if (k === 'h') {
    ui.help = !ui.help;
  } else if (k === 'm') {
    ui.muted = !ui.muted;
    sound.muted = ui.muted;
  } else if (k === 'r') {
    restart();
  } else if (k === 'enter' && state.phase === 'parked') {
    state.plane.throttle = Math.max(state.plane.throttle, 0.85);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

function canvasPos(e) {
  const rect = canvas.getBoundingClientRect();
  const dpr = canvas.width / rect.width;
  return { x: (e.clientX - rect.left) * dpr, y: (e.clientY - rect.top) * dpr };
}
canvas.addEventListener('pointerdown', (e) => {
  sound.start();
  const pos = canvasPos(e);
  for (const b of ui.buttons) {
    if (pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h) {
      if (b.id === 'camera') ui.camera = ui.camera === 'chase' ? 'cockpit' : 'chase';
      if (b.id === 'pause') ui.paused = !ui.paused;
      if (b.id === 'help') ui.help = !ui.help;
      if (b.id === 'mute') { ui.muted = !ui.muted; sound.muted = ui.muted; }
      sound.click();
      return;
    }
  }
  const track = ui.throttleTrack;
  if (track && pos.x >= track.x && pos.x <= track.x + track.w && pos.y >= track.y - 16 && pos.y <= track.y + track.h + 16) {
    draggingThrottle = true;
    state.plane.throttle = clamp(1 - (pos.y - track.y) / track.h, 0, 1);
    return;
  }
  mouseSteer = pos;
});
canvas.addEventListener('pointermove', (e) => {
  const pos = canvasPos(e);
  if (draggingThrottle && ui.throttleTrack) {
    state.plane.throttle = clamp(1 - (pos.y - ui.throttleTrack.y) / ui.throttleTrack.h, 0, 1);
  } else if (mouseSteer) {
    mouseSteer = pos;
  }
});
window.addEventListener('pointerup', () => { mouseSteer = null; draggingThrottle = false; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  sound.start();
  state.plane.throttle = clamp(state.plane.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
}, { passive: false });

function readInput() {
  let pitch = 0, roll = 0, throttleDelta = 0;
  if (keys.has('arrowup') || keys.has('w')) pitch -= 1;
  if (keys.has('arrowdown') || keys.has('s')) pitch += 1;
  if (keys.has('arrowleft') || keys.has('a')) roll -= 1;
  if (keys.has('arrowright') || keys.has('d')) roll += 1;
  if (keys.has('shift') || keys.has('+') || keys.has('=')) throttleDelta += 0.55;
  if (keys.has('control') || keys.has('-') || keys.has('_')) throttleDelta -= 0.55;
  if (mouseSteer) {
    roll += clamp((mouseSteer.x / canvas.width - 0.5) * 3.2, -1, 1);
    pitch += clamp((0.46 - mouseSteer.y / canvas.height) * 3.0, -1, 1);
  }
  ui.inputPitch = clamp(pitch, -1, 1);
  ui.inputRoll = clamp(roll, -1, 1);
  return {
    pitch: ui.inputPitch,
    roll: ui.inputRoll,
    throttleDelta,
    brake: keys.has(' '),
  };
}

// --- loop: fixed 1/60 sim steps, render every animation frame ------------------
let last = performance.now();
let accumulator = 0;
let lastPhase = state.phase;
let lastDeliveries = state.deliveries;
let statusTimer = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dtReal = Math.min(0.1, (now - last) / 1000);
  last = now;
  const input = readInput();
  if (!ui.paused && !ui.help) {
    if (ui.frozen) {
      // Screenshot staging holds the pose but keeps prop, birds and water alive.
      state.time += dtReal;
      state.plane.propAngle += dtReal * (4 + state.plane.rpm * 46);
      if (state.messageT < 30) state.messageT = 30;
    } else {
      accumulator += dtReal;
      const h = 1 / 60;
      let guard = 0;
      while (accumulator >= h && guard < 6) {
        step(state, input, h);
        accumulator -= h;
        guard++;
      }
      if (guard >= 6) accumulator = 0;
    }
  }
  // Sound cues on state transitions.
  if (state.phase === 'rollout' && lastPhase !== 'rollout') sound.thump();
  if (state.deliveries > lastDeliveries) sound.chime();
  lastPhase = state.phase;
  lastDeliveries = state.deliveries;
  sound.update(state);
  draw(ctx, state, ui, canvas.width, canvas.height);
  statusTimer -= dtReal;
  if (statusTimer <= 0) {
    statusTimer = 2;
    const p = state.plane;
    statusEl.textContent = `${state.message} Speed ${Math.round(p.speed * 1.94384)} knots, altitude ${Math.round(p.z * 3.28084)} feet, fuel ${Math.round(p.fuel)} percent.`;
  }
}
requestAnimationFrame(frame);

// Debug/testing hook: lets headless checks drive the real sim and read state.
window.__game = {
  state,
  ui,
  step: (input, dt) => step(state, input, dt),
  resetLeg,
  stageShot,
  ISLANDS,
};
