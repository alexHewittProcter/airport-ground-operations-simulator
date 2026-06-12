// All balance data, enums, layout constants and scenario definitions.

export const GAME = {
  // Base accelerated clock. At the 5x speed setting the simulation runs at
  // 5 game minutes per real second (the design baseline); 1x is kept slower
  // so individual turnarounds remain readable and manageable.
  BASE_MINUTES_PER_SECOND: 1,
  SPEED_STEPS: [1, 2, 5, 10],

  // World layout (XZ plane, +Y up). Terminal sits north (-Z), runway south (+Z).
  APRON_Z: -2,          // apron taxilane in front of the stands
  STAND_Z: -18,         // aircraft stand centerline
  ROAD_Z: -32,          // main service road
  DEPOT_Z: -44,         // depot building row
  RUNWAY_Z: 42,
  RUNWAY_ENTRY_X: -120,
  RUNWAY_EXIT_X: 130,
  WORLD_X: 150,

  PENALTY_PER_MINUTE: 150,
  ONTIME_GRACE: 5,            // minutes of delay still counted as on-time
  WAIT_CANCEL_MINUTES: 100,   // waiting for a gate longer than this cancels the flight
  CANCEL_FEE: 2500,
  DEPOT_LOAD_TIME: 1.5,       // game minutes to load supplies at a depot
  PUSHBACK_ATTACH_TIME: 1.5,  // first part of the pushback task is tug hookup
  BANKRUPT_LIMIT: -20000,
  LANDING_SPEED: 240,         // units per game minute on final / rollout
  TAXI_SPEED: 95,
  PUSH_SPEED: 7,              // units per game minute while being pushed
};

export const AC_STATUS = {
  INBOUND: 'Inbound',
  WAITING: 'Waiting For Gate',
  TAXI_IN: 'Taxiing To Gate',
  DOCKING: 'Docking',
  AT_GATE: 'At Gate',
  SERVICING: 'Servicing',
  READY: 'Ready For Pushback',
  PUSHBACK: 'Pushing Back',
  TAXI_OUT: 'Taxiing To Runway',
  DEPARTED: 'Departed',
  DELAYED: 'Delayed',
  CANCELLED: 'Cancelled',
};

export const TASK_STATUS = {
  PENDING: 'Pending',
  WAITING: 'Waiting For Resource',
  EN_ROUTE: 'Vehicle En Route',
  IN_PROGRESS: 'In Progress',
  COMPLETE: 'Complete',
  FAILED: 'Failed',
};

export const VEH_STATUS = {
  IDLE: 'Idle',
  TO_DEPOT: 'Driving To Depot',
  LOADING: 'Loading',
  TO_AIRCRAFT: 'Driving To Aircraft',
  SERVICING: 'Servicing',
  RETURNING: 'Returning To Depot',
  BROKEN: 'Broken Down',
};

// Aircraft size -> gate sizes that can take it.
export const SIZE_COMPAT = {
  Small: ['Small', 'Medium', 'Large'],
  Medium: ['Medium', 'Large'],
  Large: ['Large'],
  Cargo: ['Cargo'],
};

export const TASK_DEFS = {
  disembark:     { name: 'Passenger Disembark',    icon: '🚶', duration: 5,  vehicle: null,             staff: { groundCrew: 2 } },
  boarding:      { name: 'Passenger Boarding',     icon: '🧳', duration: 8,  vehicle: null,             staff: { groundCrew: 2 } },
  fuel:          { name: 'Refueling',              icon: '⛽', duration: 10, vehicle: 'fuelTruck',      staff: {},
                   durationBySize: { Small: 6, Medium: 10, Large: 18, Cargo: 16 } },
  baggageUnload: { name: 'Baggage Unload',         icon: '📦', duration: 6,  vehicle: 'baggageCart',    staff: { groundCrew: 1 } },
  baggageLoad:   { name: 'Baggage Load',           icon: '📦', duration: 7,  vehicle: 'baggageCart',    staff: { groundCrew: 1 } },
  cargoUnload:   { name: 'Cargo Unload',           icon: '🏗️', duration: 12, vehicle: 'cargoLoader',    staff: { groundCrew: 2 } },
  cargoLoad:     { name: 'Cargo Load',             icon: '🏗️', duration: 14, vehicle: 'cargoLoader',    staff: { groundCrew: 2 } },
  catering:      { name: 'Catering',               icon: '🍱', duration: 8,  vehicle: 'cateringTruck',  staff: {} },
  cleaning:      { name: 'Cabin Cleaning',         icon: '🧹', duration: 7,  vehicle: 'cleaningVan',    staff: { cleaners: 2 } },
  maintenance:   { name: 'Maintenance Inspection', icon: '🔧', duration: 10, vehicle: 'maintenanceVan', staff: { engineers: 1 } },
  medical:       { name: 'Medical Response',       icon: '🚑', duration: 12, vehicle: null,             staff: { groundCrew: 1 } },
  pushback:      { name: 'Pushback',               icon: '🛫', duration: 4,  vehicle: 'pushbackTug',    staff: {} },
};

// Tasks that require a supply stop at a depot before driving to the aircraft.
export const TASK_DEPOT = {
  fuel: 'fuel',
  catering: 'catering',
  baggageLoad: 'baggage',
  cargoLoad: 'cargo',
};

export const AIRCRAFT_TYPES = {
  regional: {
    name: 'Regional Jet', size: 'Small',
    passengers: 50, cargoAmount: 30, fuelRequired: 40,
    baseRevenue: 3500, schedTurnaround: 35,
    body: { len: 9, rad: 0.85, wing: 9, tail: 2.4 },
    plan: [
      ['disembark', []], ['fuel', []],
      ['baggageUnload', []], ['baggageLoad', ['baggageUnload']],
      ['cleaning', ['disembark']], ['boarding', ['cleaning']],
    ],
  },
  narrow: {
    name: 'Narrow Body', size: 'Medium',
    passengers: 150, cargoAmount: 90, fuelRequired: 90,
    baseRevenue: 9000, schedTurnaround: 50,
    body: { len: 13, rad: 1.1, wing: 12.5, tail: 3.2 },
    plan: [
      ['disembark', []], ['fuel', []],
      ['baggageUnload', []], ['baggageLoad', ['baggageUnload']],
      ['catering', ['disembark']], ['cleaning', ['disembark']],
      ['boarding', ['cleaning']],
    ],
  },
  wide: {
    name: 'Wide Body', size: 'Large',
    passengers: 300, cargoAmount: 180, fuelRequired: 180,
    baseRevenue: 22000, schedTurnaround: 75,
    body: { len: 18, rad: 1.5, wing: 17, tail: 4.4 },
    plan: [
      ['disembark', []], ['fuel', []],
      ['baggageUnload', []], ['baggageLoad', ['baggageUnload']],
      ['catering', ['disembark']], ['cleaning', ['disembark']],
      ['maintenance', []],
      ['boarding', ['cleaning']],
    ],
  },
  cargo: {
    name: 'Cargo Freighter', size: 'Cargo',
    passengers: 0, cargoAmount: 300, fuelRequired: 160,
    baseRevenue: 18000, schedTurnaround: 60,
    body: { len: 15, rad: 1.4, wing: 14, tail: 3.8 },
    plan: [
      ['fuel', []],
      ['cargoUnload', []], ['cargoLoad', ['cargoUnload']],
      ['maintenance', []],
    ],
  },
};

export const VEHICLE_TYPES = {
  fuelTruck:      { name: 'Fuel Truck',      speed: 50, depot: 'fuel',     cost: 12000, color: 0xc0392b },
  baggageCart:    { name: 'Baggage Cart',    speed: 50, depot: 'baggage',  cost: 6000,  color: 0x2980b9 },
  cateringTruck:  { name: 'Catering Truck',  speed: 40, depot: 'catering', cost: 9000,  color: 0xe67e22 },
  cleaningVan:    { name: 'Cleaning Van',    speed: 64, depot: 'vehicle',  cost: 7000,  color: 0x27ae60 },
  maintenanceVan: { name: 'Maintenance Van', speed: 64, depot: 'vehicle',  cost: 10000, color: 0x7f8c8d },
  pushbackTug:    { name: 'Pushback Tug',    speed: 38, depot: 'vehicle',  cost: 15000, color: 0xf1c40f },
  cargoLoader:    { name: 'Cargo Loader',    speed: 40, depot: 'cargo',    cost: 14000, color: 0x8e6e3a },
};

// Parking offset relative to gate stand center for each servicing vehicle type.
export const SERVICE_OFFSETS = {
  fuelTruck:      { x: 8,  z: 2 },
  baggageCart:    { x: -8, z: 2 },
  cateringTruck:  { x: 8,  z: -2 },
  cleaningVan:    { x: -8, z: -2 },
  maintenanceVan: { x: 8,  z: 6 },
  cargoLoader:    { x: -8, z: 5 },
  pushbackTug:    { x: 0,  z: -10 },
};

export const AIRLINES = {
  'SkyJet':            { code: 'SJ', color: 0x2e86de, revenueMultiplier: 1.0,  turnaroundExpectation: 50, preferredGateTypes: ['Medium', 'Large'] },
  'EuroWays':          { code: 'EW', color: 0x8e44ad, revenueMultiplier: 1.15, turnaroundExpectation: 70, preferredGateTypes: ['Large'] },
  'Atlas Air Cargo':   { code: 'AC', color: 0x6d4c41, revenueMultiplier: 1.1,  turnaroundExpectation: 65, preferredGateTypes: ['Cargo'] },
  'SunExpress':        { code: 'SX', color: 0xf39c12, revenueMultiplier: 0.95, turnaroundExpectation: 50, preferredGateTypes: ['Medium'] },
  'Northern Regional': { code: 'NR', color: 0x16a085, revenueMultiplier: 0.9,  turnaroundExpectation: 40, preferredGateTypes: ['Small', 'Medium'] },
};

// Which airlines fly which aircraft types (used by the schedule generator).
export const AIRLINES_BY_TYPE = {
  regional: ['Northern Regional', 'SkyJet'],
  narrow: ['SkyJet', 'EuroWays', 'SunExpress'],
  wide: ['EuroWays', 'SkyJet'],
  cargo: ['Atlas Air Cargo'],
};

// Buildable stand slots. Pax slots front the terminal, cargo slots front the cargo apron.
export const GATE_SLOTS = {
  pax: [-60, -36, -12, 12, 36, 60],
  cargo: [95, 118],
};

export const SCENARIOS = [
  {
    id: 'regional',
    name: 'Small Regional Airport',
    difficulty: 'Beginner',
    desc: 'A once-quiet regional field whose schedule has outgrown its two stands. Learn the turnaround flow — and invest your starting budget in gates and vehicles early, or the arrival queue will eat you.',
    startMoney: 50000, startReputation: 75,
    gates: [{ size: 'Small', slot: 1 }, { size: 'Medium', slot: 2 }],
    vehicles: { fuelTruck: 1, baggageCart: 1, cateringTruck: 0, cleaningVan: 1, maintenanceVan: 1, pushbackTug: 1, cargoLoader: 0 },
    staff: { groundCrew: 6, cleaners: 3, engineers: 2, supervisors: 1 },
    dayStart: 360, dayLength: 480,
    requiredFlights: 12, minReputation: 50,
    flights: { count: 30, mix: { regional: 0.72, narrow: 0.28, wide: 0, cargo: 0 } },
    events: { storm: 0, breakdown: 0.0016, medical: 0.0012, bird: 0.0012, baggage: 0.0008, conflict: 0.0008 },
    seed: 1101,
  },
  {
    id: 'rush',
    name: 'International Morning Rush',
    difficulty: 'Intermediate',
    desc: 'Five gates, a dense morning bank of narrow-bodies and a few heavies. Gate choice and pushback tug availability decide the day.',
    startMoney: 80000, startReputation: 70,
    gates: [
      { size: 'Small', slot: 0 }, { size: 'Medium', slot: 1 }, { size: 'Medium', slot: 2 },
      { size: 'Large', slot: 3 }, { size: 'Large', slot: 4 },
    ],
    vehicles: { fuelTruck: 2, baggageCart: 3, cateringTruck: 2, cleaningVan: 2, maintenanceVan: 1, pushbackTug: 2, cargoLoader: 0 },
    staff: { groundCrew: 12, cleaners: 6, engineers: 3, supervisors: 2 },
    dayStart: 300, dayLength: 480,
    requiredFlights: 18, minReputation: 55,
    flights: { count: 34, mix: { regional: 0.25, narrow: 0.55, wide: 0.2, cargo: 0 } },
    events: { storm: 0.0003, breakdown: 0.0012, medical: 0.0008, bird: 0.0008, baggage: 0.0008, conflict: 0.0008 },
    seed: 2202,
  },
  {
    id: 'cargo',
    name: 'Cargo Hub Night Shift',
    difficulty: 'Intermediate',
    desc: 'Freighters arrive all night. Cargo loaders are the bottleneck — keep them rolling and the red-eye passenger flights on time.',
    startMoney: 70000, startReputation: 70,
    gates: [
      { size: 'Cargo', slot: 0, row: 'cargo' }, { size: 'Cargo', slot: 1, row: 'cargo' },
      { size: 'Medium', slot: 2 }, { size: 'Medium', slot: 3 },
    ],
    vehicles: { fuelTruck: 2, baggageCart: 1, cateringTruck: 1, cleaningVan: 1, maintenanceVan: 2, pushbackTug: 2, cargoLoader: 2 },
    staff: { groundCrew: 10, cleaners: 3, engineers: 4, supervisors: 1 },
    dayStart: 1260, dayLength: 480,
    requiredFlights: 14, minReputation: 55,
    flights: { count: 24, mix: { regional: 0.12, narrow: 0.25, wide: 0, cargo: 0.63 } },
    events: { storm: 0.0002, breakdown: 0.0014, medical: 0.0004, bird: 0.0006, baggage: 0.0006, conflict: 0.0006 },
    seed: 3303,
  },
  {
    id: 'weather',
    name: 'Weather Chaos',
    difficulty: 'Hard',
    desc: 'A storm front is parked over the field. Slow vehicles, long tasks, late arrivals and constant emergencies. Survive with your reputation intact.',
    startMoney: 65000, startReputation: 65,
    gates: [
      { size: 'Small', slot: 0 }, { size: 'Medium', slot: 1 },
      { size: 'Medium', slot: 2 }, { size: 'Large', slot: 3 },
    ],
    vehicles: { fuelTruck: 2, baggageCart: 2, cateringTruck: 1, cleaningVan: 2, maintenanceVan: 2, pushbackTug: 2, cargoLoader: 0 },
    staff: { groundCrew: 10, cleaners: 5, engineers: 4, supervisors: 2 },
    dayStart: 420, dayLength: 480,
    requiredFlights: 15, minReputation: 45,
    flights: { count: 28, mix: { regional: 0.35, narrow: 0.45, wide: 0.2, cargo: 0 } },
    events: { storm: 0.002, breakdown: 0.0018, medical: 0.001, bird: 0.0012, baggage: 0.001, conflict: 0.001 },
    seed: 4404,
  },
];

export const UPGRADES = [
  // Infrastructure
  { id: 'gate_add',        cat: 'Infrastructure', name: 'Build New Gate (Medium)', desc: 'Construct a medium stand on the next free terminal slot.', cost: 18000, max: 99 },
  { id: 'gate_add_cargo',  cat: 'Infrastructure', name: 'Build Cargo Stand',       desc: 'Construct a cargo stand on the next free cargo slot.', cost: 20000, max: 99 },
  { id: 'gate_upsize',     cat: 'Infrastructure', name: 'Upgrade Gate Size',       desc: 'Enlarge the selected gate (Small→Medium→Large). Select a gate first.', cost: 15000, max: 99, needsGate: true },
  { id: 'road_improve',    cat: 'Infrastructure', name: 'Improve Service Roads',   desc: '+10% vehicle speed per level.', cost: 9000, max: 2 },
  { id: 'taxiway_improve', cat: 'Infrastructure', name: 'Improve Taxiways',        desc: '+15% aircraft taxi speed.', cost: 11000, max: 1 },
  { id: 'depot_expand',    cat: 'Infrastructure', name: 'Expand Depots',           desc: '-30% depot loading time per level.', cost: 8000, max: 2 },
  // Vehicles
  { id: 'veh_fuelTruck',      cat: 'Vehicles', name: 'Buy Fuel Truck',      desc: 'Adds one fuel truck.', cost: 12000, max: 99 },
  { id: 'veh_baggageCart',    cat: 'Vehicles', name: 'Buy Baggage Cart',    desc: 'Adds one baggage cart.', cost: 6000, max: 99 },
  { id: 'veh_cateringTruck',  cat: 'Vehicles', name: 'Buy Catering Truck',  desc: 'Adds one catering truck.', cost: 9000, max: 99 },
  { id: 'veh_cleaningVan',    cat: 'Vehicles', name: 'Buy Cleaning Van',    desc: 'Adds one cleaning van.', cost: 7000, max: 99 },
  { id: 'veh_maintenanceVan', cat: 'Vehicles', name: 'Buy Maintenance Van', desc: 'Adds one maintenance van.', cost: 10000, max: 99 },
  { id: 'veh_pushbackTug',    cat: 'Vehicles', name: 'Buy Pushback Tug',    desc: 'Adds one pushback tug.', cost: 15000, max: 99 },
  { id: 'veh_cargoLoader',    cat: 'Vehicles', name: 'Buy Cargo Loader',    desc: 'Adds one cargo loader.', cost: 14000, max: 99 },
  { id: 'veh_speed',          cat: 'Vehicles', name: 'Vehicle Engine Tuning', desc: '+15% vehicle speed per level.', cost: 8000, max: 3 },
  { id: 'veh_capacity',       cat: 'Vehicles', name: 'Vehicle Capacity',      desc: 'Bigger tanks and trailers: -25% depot loading time per level.', cost: 6000, max: 2 },
  { id: 'veh_reliability',    cat: 'Vehicles', name: 'Vehicle Reliability',   desc: '-40% breakdown chance per level.', cost: 7000, max: 2 },
  // Staff
  { id: 'staff_ground',     cat: 'Staff', name: 'Hire Ground Crew (+2)',     desc: 'Two more ramp agents.', cost: 3000, max: 99 },
  { id: 'staff_cleaners',   cat: 'Staff', name: 'Hire Cleaner (+1)',         desc: 'One more cabin cleaner.', cost: 2500, max: 99 },
  { id: 'staff_engineers',  cat: 'Staff', name: 'Hire Engineer (+1)',        desc: 'One more maintenance engineer.', cost: 4000, max: 99 },
  { id: 'staff_supervisor', cat: 'Staff', name: 'Hire Ramp Supervisor (+1)', desc: 'Raises simultaneous staffed-task capacity and efficiency.', cost: 5000, max: 99 },
  { id: 'staff_training',   cat: 'Staff', name: 'Staff Training',            desc: '+10% task speed per level for all staffed tasks.', cost: 6000, max: 3 },
  { id: 'staff_recovery',   cat: 'Staff', name: 'Rapid Response Drills',     desc: '-30% breakdown repair time per level.', cost: 5000, max: 2 },
  // Technology
  { id: 'tech_autoassign', cat: 'Technology', name: 'Auto-Dispatch System',     desc: 'Idle compatible vehicles are dispatched to pending tasks automatically.', cost: 12000, max: 1, tech: true },
  { id: 'tech_smartgates', cat: 'Technology', name: 'Smart Gate Assignment',    desc: 'Arriving aircraft are assigned the best free compatible gate automatically.', cost: 10000, max: 1, tech: true },
  { id: 'tech_predictive', cat: 'Technology', name: 'Predictive Delay Warning', desc: 'Aircraft trending late are flagged 20 minutes ahead.', cost: 6000, max: 1, tech: true },
  { id: 'tech_priority',   cat: 'Technology', name: 'Priority Flight Handling', desc: '+5% revenue on every completed flight.', cost: 8000, max: 1, tech: true },
  { id: 'tech_routing',    cat: 'Technology', name: 'Optimized Routing',        desc: '+10% vehicle speed via smarter service routes.', cost: 7000, max: 1, tech: true },
];

export const SCORE = (profit, reputation, otp) =>
  Math.round(Math.max(0, profit) + reputation * 120 + otp * 8000);
