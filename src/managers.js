// Simulation managers: schedule, airlines, economy, reputation,
// emergencies, upgrades and KPIs.

import {
  GAME, AIRLINES, AIRLINES_BY_TYPE, AIRCRAFT_TYPES, UPGRADES, TASK_STATUS, AC_STATUS,
} from './constants.js';
import { mulberry32, clamp, pickFrom, fmtTime } from './utils.js';

// ----------------------------------------------------------------- schedule

export class ScheduleManager {
  constructor(game, scenario) {
    this.game = game;
    this.scenario = scenario;
    this.rng = mulberry32(scenario.seed);
    this.flights = this._generate();
    this.diversions = 0;
  }

  _generate() {
    const sc = this.scenario;
    const { count, mix } = sc.flights;
    const types = Object.keys(mix);
    const flights = [];
    const windowStart = sc.dayStart + 6;
    const windowLen = sc.dayLength - 70;
    const spacing = windowLen / count;
    const usedCallsigns = new Set();

    for (let i = 0; i < count; i++) {
      let r = this.rng();
      let typeKey = types[0];
      for (const t of types) {
        if (r < mix[t]) { typeKey = t; break; }
        r -= mix[t];
      }
      // Power-curve distribution: a gentler trickle early in the day, denser later.
      const frac = count > 1 ? i / (count - 1) : 0;
      const arrival = Math.round(windowStart + Math.pow(frac, 0.85) * windowLen + (this.rng() - 0.5) * spacing * 0.6);
      const type = AIRCRAFT_TYPES[typeKey];
      const airline = pickFrom(this.rng, AIRLINES_BY_TYPE[typeKey]);
      let callsign;
      do {
        callsign = `${AIRLINES[airline].code}${100 + Math.floor(this.rng() * 900)}`;
      } while (usedCallsigns.has(callsign));
      usedCallsigns.add(callsign);
      flights.push({
        callsign,
        aircraftType: typeKey,
        arrivalTime: arrival,
        departureTime: arrival + type.schedTurnaround + 15,
        airline,
        priority: this.rng() < 0.12,
        spawned: false,
        scrubbed: false,
      });
    }
    flights.sort((a, b) => a.arrivalTime - b.arrivalTime);
    return flights;
  }

  injectDiversion() {
    if (this.diversions >= 3) return null;
    this.diversions++;
    const typeKey = this.scenario.flights.mix.cargo > 0.3 ? 'cargo' : 'narrow';
    const type = AIRCRAFT_TYPES[typeKey];
    const airline = pickFrom(this.rng, AIRLINES_BY_TYPE[typeKey]);
    const flight = {
      callsign: `${AIRLINES[airline].code}${900 + this.diversions}`,
      aircraftType: typeKey,
      arrivalTime: Math.round(this.game.gameTime),
      departureTime: Math.round(this.game.gameTime + type.schedTurnaround + 20),
      airline,
      priority: true,
      spawned: false,
      scrubbed: false,
      diversion: true,
    };
    this.flights.push(flight);
    return flight;
  }

  // Airline pulled a flight after a satisfaction collapse.
  scrubFlightFor(airline) {
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i];
      if (!f.spawned && !f.scrubbed && f.airline === airline && f.arrivalTime > this.game.gameTime + 20) {
        f.scrubbed = true;
        return f;
      }
    }
    return null;
  }

  update() {
    const stormShift = this.game.emergencies.stormActive ? 8 : 0;
    for (const f of this.flights) {
      if (f.spawned || f.scrubbed) continue;
      if (this.game.gameTime >= f.arrivalTime + stormShift) {
        f.spawned = true;
        this.game.spawnAircraft(f);
      }
    }
  }

  upcomingArrivals(n = 8) {
    return this.flights
      .filter((f) => !f.spawned && !f.scrubbed)
      .slice(0, n);
  }
}

// ----------------------------------------------------------------- airlines

export class AirlineManager {
  constructor(game, schedule) {
    this.game = game;
    this.state = {};
    for (const [name, def] of Object.entries(AIRLINES)) {
      this.state[name] = {
        name,
        ...def,
        satisfaction: 70,
        flightsPerDay: schedule.flights.filter((f) => f.airline === name).length,
        handled: 0,
        penalized: false,
      };
    }
  }

  get(name) { return this.state[name]; }

  multiplier(name) {
    return 0.75 + (this.state[name]?.satisfaction ?? 70) / 200;
  }

  _adjust(name, delta) {
    const a = this.state[name];
    if (!a) return;
    a.satisfaction = clamp(a.satisfaction + delta, 5, 100);
  }

  onDeparture(ac, delay) {
    const a = this.state[ac.airline];
    if (!a) return;
    a.handled++;
    if (delay <= GAME.ONTIME_GRACE) {
      this._adjust(ac.airline, 3);
    } else {
      const over = delay > a.turnaroundExpectation ? 1.4 : 1;
      this._adjust(ac.airline, -clamp(2 + delay / 10, 2, 15) * over);
    }
  }

  onCancelled(ac) { this._adjust(ac.airline, -15); }
  onEmergencyHandled(ac) { if (ac) this._adjust(ac.airline, 2); }

  // An airline with collapsed satisfaction pulls a future flight.
  checkContracts() {
    for (const a of Object.values(this.state)) {
      if (a.satisfaction < 25 && !a.penalized) {
        a.penalized = true;
        const f = this.game.schedule.scrubFlightFor(a.name);
        if (f) {
          this.game.addAlert('warn', `${a.name} pulled flight ${f.callsign} — satisfaction too low.`);
          this.game.kpi.cancelled++;
        }
      }
    }
  }

  average() {
    const v = Object.values(this.state).filter((a) => a.flightsPerDay > 0);
    if (!v.length) return 70;
    return v.reduce((s, a) => s + a.satisfaction, 0) / v.length;
  }
}

// ----------------------------------------------------------------- economy

export class EconomyManager {
  constructor(game) {
    this.game = game;
    this.totalRevenue = 0;
    this.totalExpenses = 0;
  }

  get profit() { return this.totalRevenue - this.totalExpenses; }

  completeFlight(ac) {
    const delay = ac.finalDelay ?? 0;
    const base = ac.type.baseRevenue * (AIRLINES[ac.airline]?.revenueMultiplier ?? 1);
    const onTimeMultiplier = delay <= GAME.ONTIME_GRACE ? 1 : Math.max(0.55, 1 - delay / 100);
    const satisfactionMultiplier = this.game.airlines.multiplier(ac.airline);
    const techBonus = this.game.upgrades.level('tech_priority') ? 1.05 : 1;
    const flightRevenue = base * onTimeMultiplier * satisfactionMultiplier * techBonus;
    const delayPenalty = delay > GAME.ONTIME_GRACE ? delay * GAME.PENALTY_PER_MINUTE : 0;
    const finalRevenue = Math.max(flightRevenue - delayPenalty, 0);
    ac.revenue = Math.round(finalRevenue);
    this.totalRevenue += ac.revenue;
    this.game.money += ac.revenue;
    return ac.revenue;
  }

  cancelFlight() {
    this.totalExpenses += GAME.CANCEL_FEE;
    this.game.money -= GAME.CANCEL_FEE;
  }

  spend(amount) {
    this.totalExpenses += amount;
    this.game.money -= amount;
  }
}

// ----------------------------------------------------------------- reputation

export class ReputationManager {
  constructor(game) {
    this.game = game;
  }

  add(delta, reason, silent = false) {
    if (!delta) return;
    this.game.reputation = clamp(this.game.reputation + delta, 0, 100);
    if (!silent) this.game.ui.repPopup(delta, reason);
  }

  onDeparture(ac, delay) {
    if (delay <= GAME.ONTIME_GRACE) {
      const bonus = (ac.size === 'Large' || ac.size === 'Cargo') ? 1 : 0;
      this.add(2 + bonus, `${ac.callsign} on time`);
    } else {
      this.add(-clamp(Math.round(delay / 20), 1, 6), `${ac.callsign} departed ${Math.round(delay)}m late`);
    }
  }

  onCancelled(ac) { this.add(-6, `${ac.callsign} cancelled`); }
  onBreakdown(name) { this.add(-1, `${name} broke down`); }
  onEmergencyResolved(label) { this.add(2, `${label} handled`); }

  // Slow bleed for aircraft stuck waiting for a gate.
  tick(dtMin) {
    for (const ac of this.game.aircraft) {
      if (ac.status === AC_STATUS.WAITING && ac.waitingSince != null) {
        if (this.game.gameTime - ac.waitingSince > 45) {
          this.add(-0.01 * dtMin, null, true);
        }
      }
    }
  }
}

// ----------------------------------------------------------------- emergencies

export class EmergencyManager {
  constructor(game, scenario) {
    this.game = game;
    this.rates = scenario.events;
    this.rng = mulberry32(scenario.seed + 7777);
    this.stormActive = false;
    this.stormRemaining = 0;
    this.baggageActive = false;
    this.baggageRemaining = 0;
    this.handled = 0;
  }

  get baggageFactor() { return this.baggageActive ? 1.8 : 1; }

  update(dtMin) {
    if (this.stormActive) {
      this.stormRemaining -= dtMin;
      if (this.stormRemaining <= 0) {
        this.stormActive = false;
        this.handled++;
        this.game.reputation_.onEmergencyResolved('Storm');
        this.game.addAlert('info', 'Storm has passed. Operations back to normal.');
      }
    }
    if (this.baggageActive) {
      this.baggageRemaining -= dtMin;
      if (this.baggageRemaining <= 0) {
        this.baggageActive = false;
        this.handled++;
        this.game.reputation_.onEmergencyResolved('Baggage system failure');
        this.game.addAlert('info', 'Baggage system restored.');
      }
    }

    const roll = (rate) => rate > 0 && this.rng() < rate * dtMin;

    if (!this.stormActive && roll(this.rates.storm)) this._storm();
    if (roll(this.rates.breakdown)) this._breakdown();
    if (roll(this.rates.medical)) this._medical();
    if (roll(this.rates.bird)) this._birdStrike();
    if (!this.baggageActive && roll(this.rates.baggage)) this._baggageFail();
    if (roll(this.rates.conflict)) this._gateConflict();
  }

  _announce(msg) {
    this.game.addAlert('emergency', msg);
    this.game.audio.emergency();
  }

  _storm() {
    this.stormActive = true;
    this.stormRemaining = 45 + this.rng() * 45;
    this._announce(`⛈ Storm over the field for ~${Math.round(this.stormRemaining)} min. Vehicles slowed, tasks lengthened, arrivals delayed.`);
  }

  _breakdown() {
    const mod = Math.pow(0.6, this.game.upgrades.level('veh_reliability'));
    if (this.rng() > mod) return; // reliability upgrades absorb the failure
    const candidates = this.game.vehicles.filter((v) => v.status !== 'Broken Down');
    if (!candidates.length) return;
    const busy = candidates.filter((v) => v.busy);
    const victim = pickFrom(this.rng, busy.length && this.rng() < 0.7 ? busy : candidates);
    const repair = 22 / this.game.repairSpeed;
    const hadTask = victim.assignedTask;
    victim.breakdown(repair);
    this.handled++; // resolved automatically once repaired; counted as handled event
    this.game.reputation_.onBreakdown(victim.name);
    this._announce(`🔧 ${victim.name} broke down${hadTask ? ' mid-task — reassign the task!' : ''}. Repair ~${Math.round(repair)} min.`);
  }

  _medical() {
    const at = this.game.aircraft.filter((a) => a.phase === 'gate' && !a.pushing && !a.cancelled);
    if (!at.length) return;
    const ac = pickFrom(this.rng, at);
    const task = ac.addEmergencyTask('medical', 'Medical emergency');
    if (task) this._announce(`🚑 Medical emergency aboard ${ac.callsign} at gate ${ac.gate.id}. Emergency service task added.`);
  }

  _birdStrike() {
    const at = this.game.aircraft.filter((a) => a.phase === 'gate' && !a.pushing && !a.cancelled
      && !a.tasks.some((t) => t.type === 'maintenance' && t.status !== TASK_STATUS.COMPLETE));
    if (!at.length) return;
    const ac = pickFrom(this.rng, at);
    const task = ac.addEmergencyTask('maintenance', 'Bird strike inspection');
    if (task) this._announce(`🐦 Bird strike reported on ${ac.callsign}. Maintenance inspection required before departure.`);
  }

  _baggageFail() {
    this.baggageActive = true;
    this.baggageRemaining = 30 + this.rng() * 30;
    this._announce(`📦 Baggage system failure for ~${Math.round(this.baggageRemaining)} min. Baggage tasks take 80% longer.`);
  }

  _gateConflict() {
    const f = this.game.schedule.injectDiversion();
    if (f) this._announce(`🛬 Diversion ${f.callsign} inbound now — expect a gate conflict.`);
  }
}

// ----------------------------------------------------------------- upgrades

export class UpgradeManager {
  constructor(game, save) {
    this.game = game;
    this.save = save;
    this.levels = {};
    // Purchased technology persists across scenarios.
    for (const id of save.data.unlockedUpgrades) this.levels[id] = 1;
  }

  level(id) { return this.levels[id] || 0; }

  catalog() { return UPGRADES; }

  canBuy(up) {
    if (this.game.money < up.cost) return { ok: false, why: 'Not enough money' };
    if (this.level(up.id) >= up.max) return { ok: false, why: 'Maxed out' };
    if (up.id === 'gate_add' && this.game.map.freeSlot('pax') < 0) return { ok: false, why: 'No free terminal slots' };
    if (up.id === 'gate_add_cargo' && this.game.map.freeSlot('cargo') < 0) return { ok: false, why: 'No free cargo slots' };
    if (up.needsGate) {
      const g = this.game.selected;
      if (!g || !g.plateMat) return { ok: false, why: 'Select a gate first' };
      if (g.size === 'Large' || g.size === 'Cargo') return { ok: false, why: 'Gate already at max size' };
      if (g.occupied || g.assignedAircraft) return { ok: false, why: 'Gate must be empty' };
    }
    return { ok: true, why: '' };
  }

  buy(id) {
    const up = UPGRADES.find((u) => u.id === id);
    if (!up) return false;
    const chk = this.canBuy(up);
    if (!chk.ok) {
      this.game.addAlert('warn', `Cannot buy ${up.name}: ${chk.why}`);
      return false;
    }
    this.game.economy.spend(up.cost);
    this.levels[id] = this.level(id) + 1;
    this._apply(up);
    if (up.tech) this.save.unlockTech(id);
    this.game.audio.cash();
    this.game.addAlert('info', `Purchased: ${up.name}`);
    return true;
  }

  _apply(up) {
    const g = this.game;
    switch (up.id) {
      case 'gate_add': {
        const gate = g.map.buildGate('Medium', 'pax');
        if (gate) g.addAlert('info', `Gate ${gate.id} is now open.`);
        break;
      }
      case 'gate_add_cargo': {
        const gate = g.map.buildGate('Cargo', 'cargo');
        if (gate) g.addAlert('info', `Cargo stand ${gate.id} is now open.`);
        break;
      }
      case 'gate_upsize': {
        const gate = g.selected;
        if (gate && gate.upgradeSize) {
          gate.upgradeSize();
          g.addAlert('info', `Gate ${gate.id} upgraded to ${gate.size}.`);
        }
        break;
      }
      case 'staff_ground': g.staff.hire('groundCrew', 2); break;
      case 'staff_cleaners': g.staff.hire('cleaners', 1); break;
      case 'staff_engineers': g.staff.hire('engineers', 1); break;
      case 'staff_supervisor': g.staff.hire('supervisors', 1); break;
      case 'staff_training': g.staff.trainingLevel++; break;
      default:
        if (up.id.startsWith('veh_') && up.max === 99) {
          g.addVehicle(up.id.slice(4));
        }
        // Modifier upgrades are read live via level().
        break;
    }
  }

  // Aggregated modifiers ------------------------------------------------
  vehicleSpeedMod() {
    let m = 1;
    m *= 1 + 0.15 * this.level('veh_speed');
    m *= 1 + 0.10 * this.level('road_improve');
    if (this.level('tech_routing')) m *= 1.1;
    return m;
  }

  loadTimeMod() {
    return Math.pow(0.7, this.level('depot_expand')) * Math.pow(0.75, this.level('veh_capacity'));
  }

  taxiSpeedMod() {
    return 1 + 0.15 * this.level('taxiway_improve');
  }

  repairSpeedMod() {
    return 1 + 0.45 * this.level('staff_recovery');
  }
}

// ----------------------------------------------------------------- KPIs

export class KPIManager {
  constructor(game) {
    this.game = game;
    this.departures = 0;
    this.onTime = 0;
    this.delaySum = 0;
    this.cancelled = 0;
    this.handled = 0;
    this.turnaroundSum = 0;
    this.turnaroundCount = 0;
    this.gateOccMinutes = 0;
    this.gateTotalMinutes = 0;
    this.vehBusyMinutes = 0;
    this.vehTotalMinutes = 0;
  }

  update(dtMin) {
    const gates = this.game.map.gates;
    this.gateTotalMinutes += gates.length * dtMin;
    for (const gate of gates) {
      if (gate.occupied) {
        this.gateOccMinutes += dtMin;
        gate.utilMinutes += dtMin;
      }
    }
    this.vehTotalMinutes += this.game.vehicles.length * dtMin;
    for (const v of this.game.vehicles) if (v.busy) this.vehBusyMinutes += dtMin;
  }

  onDeparture(ac) {
    this.departures++;
    this.handled++;
    const delay = ac.finalDelay ?? 0;
    this.delaySum += delay;
    if (delay <= GAME.ONTIME_GRACE) this.onTime++;
    if (ac.dockTime != null) {
      this.turnaroundSum += this.game.gameTime - ac.dockTime;
      this.turnaroundCount++;
    }
  }

  onCancelled() { this.cancelled++; }

  live() {
    return {
      onTimePerformance: this.departures ? this.onTime / this.departures : 1,
      averageTurnaround: this.turnaroundCount ? this.turnaroundSum / this.turnaroundCount : 0,
      gateUtilization: this.gateTotalMinutes ? this.gateOccMinutes / this.gateTotalMinutes : 0,
      vehicleUtilization: this.vehTotalMinutes ? this.vehBusyMinutes / this.vehTotalMinutes : 0,
      averageDelay: this.departures ? this.delaySum / this.departures : 0,
      totalProfit: this.game.economy.profit,
      reputation: this.game.reputation,
      flightsHandled: this.handled,
      cancelledFlights: this.cancelled,
      emergenciesHandled: this.game.emergencies.handled,
    };
  }
}
