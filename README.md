# Nusantara Mail Run

[![make.fun competition](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200) [![rank](https://make.fun/badge/best-flight-game-20261219-1200/joyrichh/makefun-best-flight-game-20261219-1200/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard) [![reward](https://make.fun/badge/best-flight-game-20261219-1200/joyrichh/makefun-best-flight-game-20261219-1200/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)

Bounty: https://make.fun/bounty/best-flight-game-20261219-1200

1. **The route** — five mail legs across an archipelago before dark: Port Laras → Mutiara → Cemara → Batu Api (volcano) → Seroja → Senja Light (lighthouse), each strip shorter, each load heavier, the light later.
2. **The plane** — a high-wing mail plane (PK-MLR) in chase view or cockpit view, with deflecting ailerons/elevator, prop blur, nav lights and a ground shadow.
3. **Airspeed vs stall** — the speed dial carries a live stall arc; stall speed rises with cargo weight and bank load factor and falls with flaps. Stall too deep in a bank and she spins.
4. **Wind and drift** — per-leg wind with gusts, shown on the compass tape, the route chart and a windsock by the threshold; crosswind pushes you off the centreline unless you crab.
5. **Thermals** — warm columns over sunlit slopes and the volcano crater, marked by rising rings and circling birds, give free lift on the thermal meter.
6. **Fuel and cargo** — fuel burns with throttle and load; mail cargo (140–390 kg) makes the plane heavier, thirstier and faster-stalling.
7. **Throttle, RPM, flaps** — throttle slider, wheel and keys; three flap settings trade stall speed against drag; wheel brakes for the rollout.
8. **Route chart** — live minimap with islands, route line, thermals, own-ship heading, plus distance, bearing and ETA to the strip.
9. **Landing score** — every touchdown is graded on zone, sink rate, speed, centreline and alignment, with PAPI lights and approach gates to fly you in.
10. **The world** — hand-rolled pseudo-3D canvas: terrain mesh islands with beaches, rainforest, villages, palms, sailboats, clouds with sea shadows, a sweeping lighthouse beam and dusk edge lights. Procedural WebAudio engine and wind; no libraries, no network, plays offline.

## Controls

- **↑ / ↓ or W / S** — pitch · **← / → or A / D** — bank and turn · hold mouse and move to steer
- **Shift / Ctrl or + / −** — throttle (also mouse wheel, or drag the THR slider)
- **F** — flaps UP → T/O → LDG · **Space** — wheel brakes · **C** — chase/cockpit camera
- **P** — pause · **H** — help · **M** — mute · **R** — restart leg

Land on the strip, brake to a stop to deliver, then throttle up and rotate at 55 kt for the next island. Press R after a crash to refly the leg.

## Run it

```sh
node serve.ts          # serves game/ at http://localhost:8080
```

Hand in / build the dossier (Node 22+, standard library only):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshots are staged from real gameplay states: `game/index.html?shot=cover|approach|landing|dusk&seed=20261220` (see `shots.json`). The world is deterministic for a given `?seed=`.

## Layout

- `game/index.html` — page shell; `game/src/world.js` — archipelago, flight model, delivery chain; `game/src/render.js` — pseudo-3D renderer and instrument HUD; `game/src/main.js` — input, fixed-timestep loop, screenshot staging; `game/src/audio.js` — procedural WebAudio.
- `main.ts` — copies `game/` and `screenshots/` to the output directory and writes `dossier.json` via the vendored make.fun library in `vendor/`.
- `screenshots/` — 1-cover (Batu Api final), 2-approach (Seroja crosswind final), 3-landing (Mutiara rollout, score breakdown), 4-dusk (Senja Light at last light).

MIT licensed; see `LICENSE`.
