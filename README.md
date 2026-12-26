# Cambridge Drive & Fly

A 3D vehicle-driving and FPV quadcopter flight game built on top of [Open Cambridge](https://github.com/burhanazeem/open-cambridge) (Cambridge, Massachusetts). Runs 100% client-side in the browser (no backend required).

**Play online:** https://justinb4003.github.io/cambridge/

## Play Locally (Desktop & Mobile)

```sh
git clone --depth 1 https://github.com/burhanazeem/open-cambridge.git
npm install
npm run build
python3 serve.py --bind 0.0.0.0 --port 8080
```

- **Desktop:** Open `http://127.0.0.1:8080/`
- **Phone / Tablet (same Wi-Fi):** Open `http://<your-computer-ip>:8080/` — multi-touch controls (Mode-2 dual virtual sticks for the drone, steering stick + gas/brake/handbrake pedals for wheeled vehicles) enable automatically, and you can also connect a Bluetooth Xbox/PlayStation controller or add the page to your Home Screen.

## Vehicles (`1`–`7` or `LB`/`RB`)

1. **FPV Quadcopter** — Stabilized hover mode + full 6-DOF Acro FPV mode (`F` / `X`), nose FPV camera with artificial horizon OSD, aviation nav lights, and 3D rooftop landings.
2. **Sports Sedan** — Nimble RWD fastback with multi-gear transmission, suspension physics, and handbrake slides.
3. **City SUV** — Balanced all-weather cruiser.
4. **Delivery Van** — High-roof utility van.
5. **Box Truck** — Heavy diesel freight truck with wide turning radius and deep air horn.
6. **EMS Ambulance** — Fast emergency response vehicle with flashing red/blue/white LED lightbars and synthesized EMS siren (`E` / `X`).
7. **Cambridge Fire Engine** — Long-wheelbase ladder engine with flashing lightbars, fire siren (`E` / `X`), and dual-chime air horn (`G` / `D-Pad Down`).

## Features & Controls

- **Live Cambridge Traffic & Pedestrians:** Toggleable vehicle, bicycle, and pedestrian traffic modeled on empirical Cambridge time-of-day, day-of-week, and neighborhood demand (defaults to current time, with date/time picker and presets).
- **Switch Camera (1st-Person Cockpit/FPV ↔ 3rd-Person Chase):** `C` or Gamepad `Y`/`△`
- **Wheeled (Keyboard / Gamepad):** `WASD` or Arrows (`RT`/`LT` + Left Stick), `Space`/`A` Rear Handbrake, `E`/`X` Siren/Lights, `H` Headlights, `G`/`D-Pad Down` Horn
- **Quadcopter (Keyboard / Gamepad Mode 2):** `WASD` Pitch/Roll (Right Stick), `Q`/`E` or `←`/`→` Yaw (Left Stick X), `Space`/`Shift` or `↑`/`↓` Ascend/Descend (Left Stick Y), `F`/`X` Stabilized ↔ Acro FPV
- **World:** `T` Teleport (Central Sq, Harvard Sq, MIT, Kendall Sq, Hampshire St, Porter Sq, Alewife), `L` Cycle Time of Day/Weather, `R`/`Start` Reset onto nearest street

## Tests & Static Build

```sh
npm test
npm run build:pages   # assembles self-contained static site in ./_site/
```

## Credits & Licensing

Built using 3D building meshes, street geometry, and rendering modules from [burhanazeem/open-cambridge](https://github.com/burhanazeem/open-cambridge) (MIT code; Open Data Commons PDDL 1.0 atlas layers; City of Cambridge GIS 3D collection) and CC0 1.0 vehicle meshes. See [CREDITS.md](CREDITS.md) for full asset provenance.
