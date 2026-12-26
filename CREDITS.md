# Credits, Provenance & Licensing

This project maintains strict open-source / public-domain provenance for every asset and module.

## Original Game Code, Procedural Shaders, PBR Textures & UI Artwork (MIT License)
- **Game engine, 240Hz vehicle physics with electronic ABS, 3D city collision, camera rig, bespoke 1st-person dashboards, campus missions & GPS router, keyboard/gamepad/mobile input, procedural PBR textures & Scharr normal maps (`src/graphics/pbrTextures.js`), post-processing shaders, particle/skid-mark FX, Web Audio synth, and original cel-shaded title screen cover artwork** (`src/`, `index.html`, `serve.py`, `assets/ui/title-art.jpg`): Original code and artwork authored for **Cambridge Driving School (CDS)**, licensed under the MIT License.

## Third-Party 3D Vehicle & Drone Models (100% CC0 1.0 Public Domain)
All seven playable vehicle `.glb` meshes are released under **[CC0 1.0 Universal (Public Domain Dedication)](https://creativecommons.org/publicdomain/zero/1.0/)**:

1. **Sports Fastback (`open-cambridge/tour/traffic/fastback24.glb`)** and **City SUV (`open-cambridge/tour/traffic/suv90.glb`)**:
   - **License:** CC0 1.0 Universal
   - **Source:** Exports of [Mike C. Fletcher's `blender-vehicles`](https://github.com/mcfletch/blender-vehicles/tree/729850699941bc641c798d1437df8554d34609e1#licences) (upstream Blender generator scripts are GPL and are not included; only the CC0 1.0 exported GLB meshes are used), bundled via [Open Cambridge](https://github.com/burhanazeem/open-cambridge/blob/main/tour/traffic/README.md).

2. **FPV Quadcopter (`assets/vehicles/drone.glb`)** — *Quadcopter Camera Drone*
3. **Delivery Van (`assets/vehicles/van.glb`)** — *White Delivery Van*
4. **Box Truck (`assets/vehicles/truck.glb`)** — *White Box Truck*
5. **EMS Ambulance (`assets/vehicles/ambulance.glb`)** — *Box Ambulance Truck*
6. **Cambridge Fire Engine (`assets/vehicles/firetruck.glb`)** — *Aerial Ladder Fire Truck*
7. **AI Traffic Variety (`assets/traffic/`):** `taxi.glb` (*Yellow Taxi Cab*), `bus.glb` (*City Transit Bus*), `police.glb` (*Police SUV*), `hatchback.glb` (*Hybrid Hatchback Car*), `pickup.glb` (*Electric Pickup Truck*)
   - **License:** CC0 1.0 Universal (`LICENSE` verified in [`mintdotgg/free-3d-models`](https://github.com/mintdotgg/free-3d-models/blob/main/LICENSE))
   - **Source:** [`mintdotgg/free-3d-models`](https://github.com/mintdotgg/free-3d-models) (`catalog.json`, realistic PBR `.glb` collection).

## Animated Pedestrians, Cyclists & Traffic Data Sources
- **Animated Walking Pedestrians & Cyclists** (`open-cambridge/viewer/vehicles.js`): **MIT License** (from Open Cambridge).
- **Cambridge Empirical Traffic & Pedestrian Demand Model** (`src/traffic/demand.js`): Calibrated to public Open Cambridge intersection counts (`open-cambridge/walk/counts.json`, Hampshire St @ Prospect St), City of Cambridge Open Data (`data.cambridgema.gov`), and MassDOT urban arterial seasonal/hourly profiles.

## City Data & World Rendering Modules
- **[Open Cambridge](https://github.com/burhanazeem/open-cambridge):**
  - Original viewer/city-streaming JavaScript code: **MIT License**.
  - Seven original atlas data layers: **Open Data Commons PDDL 1.0**.
  - Municipal 3D building meshes (`open-cambridge/walk/tiles/`): Derived from the City of Cambridge, Massachusetts GIS 3D data collection (including CyberCity 3D and Harvard Planning credits; see `open-cambridge/walk/MESHES.md` and `open-cambridge/walk/tiles/models.csv` for full per-model attribution).

## Open-Source Libraries
- **Three.js** (`three`, including `GLTFLoader`, `MeshoptDecoder`, `RoundedBoxGeometry`, `EffectComposer`, `UnrealBloomPass`): **MIT License**.
- **Earcut** (`earcut`): **ISC License**.
- **esbuild** (`esbuild`): **MIT License**.
