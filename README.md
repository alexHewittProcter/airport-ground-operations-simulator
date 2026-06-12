# Airport Ground Operations Simulator

A 3D browser-based **airport ramp logistics simulation**. You run the ground operation of an airport for a day: assign arriving aircraft to compatible gates, dispatch fuel trucks, baggage carts, catering, cleaning, maintenance and pushback tugs, keep the turnaround task chain moving, and get every flight off the ground on time.

Every aircraft, vehicle, gate and task physically exists in the 3D world. Vehicles drive the service-road network, aircraft taxi the taxiway network, nothing teleports, and every delay emerges from the simulation itself.

Built with **Node.js, Vite, Three.js and plain JavaScript** — procedural geometry only, no external assets, sounds generated with the Web Audio API.

## Install

```bash
npm install
```

## Run locally

```bash
npm run dev
```

Open the printed URL (usually `http://localhost:5173`).

## Build

```bash
npm run build
```

The production build is written to `dist/`.

## Preview build

```bash
npm run preview
```

## Git setup

```bash
git init
git add .
git commit -m "Initial Airport Ground Operations Simulator"
```

## Create GitHub repository

Create a new repository called `airport-ground-operations-simulator` on GitHub (no README/.gitignore — the project already has them).

## Push to GitHub

```bash
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/airport-ground-operations-simulator.git
git push -u origin main
```

## GitHub Pages

1. Push to `main` (above).
2. On GitHub open **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. The included workflow (`.github/workflows/deploy.yml`) builds the Vite project and deploys `dist/` automatically on every push to `main`.
5. Your game goes live at `https://YOUR_USERNAME.github.io/airport-ground-operations-simulator/`.

## Controls

### Desktop

| Input | Action |
| --- | --- |
| Left-click | Select aircraft, vehicle, gate or depot |
| Left-drag | Pan camera |
| Mouse wheel | Zoom |
| Right-drag / middle-drag | Rotate & tilt camera |
| `Space` | Pause / resume |
| `1` / `2` / `3` / `4` | 1x / 2x / 5x / 10x speed |
| `H` | Cycle overlays (off → gate utilization → vehicle traffic → delay map) |
| `Esc` | Deselect |

### Mobile

- **Tap** to select.
- **One-finger drag** to pan.
- **Pinch** to zoom.
- Use the **☰ Ops** and **ℹ Detail** buttons to open/close the panels; all buttons are touch-sized.

## Gameplay

### The day

Pick a scenario, and flights start arriving on a generated schedule (shown in the Flights tab). The day lasts 8 game hours. You **win** by reaching the end of day with the required number of flights handled and reputation above the scenario minimum. You **lose** if reputation hits zero or the airport goes irrecoverably bankrupt. At 5x speed the clock runs at the design baseline of 5 game minutes per real second; 1x is slower so you can read the ramp.

### Aircraft & gates

Four aircraft classes — **Regional Jet (Small)**, **Narrow Body (Medium)**, **Wide Body (Large)** and **Cargo Freighter** — land, roll out, and need a gate:

- Small gates take regional jets only; Medium gates add narrow-bodies; Large gates take everything passenger-sized; Cargo stands take freighters.
- One aircraft per gate. Aircraft without a gate hold on the apron pads — wait too long and the flight **cancels**, hammering reputation and airline satisfaction.
- Select a waiting aircraft and pick a gate (or hit **Best gate**), or select a gate and assign a waiting aircraft to it.

### Turnaround tasks

Each docked aircraft generates an ordered task chain (disembark → cleaning → boarding, baggage unload → load, fuel, catering, maintenance, then **pushback** once everything else is complete). Tasks need:

- a **vehicle** (fuel truck, baggage cart, catering truck, cleaning van, maintenance van, cargo loader, pushback tug) which must drive to its depot for supplies when needed, then to the stand, and
- **staff** (ground crew, cleaners, engineers — supervisors raise how many staffed tasks can run at once).

Assign vehicles per task from the aircraft panel, or use the **⚡ Auto** buttons / **Auto-assign everything**. Manual control always remains available — the Technology upgrades only add the automation if you buy them.

### Delays, money, reputation

Every flight has a scheduled departure. Lateness costs $150/minute, shrinks the revenue multiplier, drops airline satisfaction and airport reputation, and keeps the gate blocked. On-time departures earn full revenue and boost both. Airlines whose satisfaction collapses pull flights from your schedule.

### Emergencies

Random events keep the ramp honest: vehicle breakdowns (task interrupted — reassign!), storms (slow vehicles, longer tasks, late arrivals), medical emergencies and bird strikes (extra tasks before departure), baggage system failures, and diversions that force gate conflicts.

### Upgrades

Spend profit on new gates and cargo stands, gate size upgrades, more vehicles, vehicle speed/capacity/reliability, staff hires and training, depot/taxiway/road improvements, and technologies (auto-dispatch, smart gate assignment, predictive delay warnings, priority handling, optimized routing). Purchased technologies persist between scenarios via the save system.

### Overlays & KPIs

Press `H` to cycle the **gate utilization heatmap**, the **vehicle traffic map** (green→red by route usage) and the **delay map**. The KPI tab tracks on-time %, average delay and turnaround, gate/vehicle utilization, profit, reputation, cancellations, emergencies and live bottleneck warnings.

### Scenarios

1. **Small Regional Airport** — 2 gates, 30 mostly-regional flights. Learn the flow.
2. **International Morning Rush** — 5 gates, dense narrow-body bank plus wide-bodies.
3. **Cargo Hub Night Shift** — freighters all night; cargo loaders are the bottleneck.
4. **Weather Chaos** — a parked storm front, constant emergencies, survival mode.

## Tech Stack

Node.js, Vite, Three.js, plain JavaScript, HTML, CSS, Web Audio API.

## Notes

No external paid assets. Procedural geometry only. Sounds are synthesized at runtime. Progress (best scores, completed scenarios, unlocked technology, settings) is stored in `localStorage`.
