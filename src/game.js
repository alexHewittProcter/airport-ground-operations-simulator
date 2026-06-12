// Game orchestrator: scene/renderer, the master update loop, resource
// allocation helpers, selection, heatmaps, win/loss and state machine.

import * as THREE from 'three';
import {
  GAME, AC_STATUS, TASK_STATUS, VEH_STATUS, VEHICLE_TYPES, SCORE,
} from './constants.js';
import { AirportMap } from './map.js';
import { Aircraft } from './aircraft.js';
import { Vehicle } from './vehicle.js';
import { StaffManager } from './staff.js';
import { CameraController } from './camera.js';
import {
  ScheduleManager, AirlineManager, EconomyManager, ReputationManager,
  EmergencyManager, UpgradeManager, KPIManager,
} from './managers.js';
import { clamp, dist, fmtTime } from './utils.js';

export const STATES = {
  BOOT: 'BOOT',
  MAIN_MENU: 'MAIN_MENU',
  SCENARIO_SELECT: 'SCENARIO_SELECT',
  ACTIVE_SIMULATION: 'ACTIVE_SIMULATION',
  PAUSED: 'PAUSED',
  END_OF_DAY: 'END_OF_DAY',
  VICTORY: 'VICTORY',
  DEFEAT: 'DEFEAT',
};

const HEATMAP_MODES = ['off', 'gates', 'traffic', 'delay'];

export class Game {
  constructor(canvas, ui, audio, save) {
    this.canvas = canvas;
    this.ui = ui;
    this.audio = audio;
    this.save = save;
    this.state = STATES.BOOT;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d141b);
    this.camera = new THREE.PerspectiveCamera(48, 1, 1, 1200);
    this.cameraCtrl = new CameraController(this.camera, canvas);
    this.raycaster = new THREE.Raycaster();

    this._buildLights();
    this._bindInput();
    this._resize();
    window.addEventListener('resize', () => this._resize());

    // Per-scenario simulation state (created in start()).
    this.scenario = null;
    this.map = null;
    this.aircraft = [];
    this.vehicles = [];
    this.selected = null;
    this.heatmapIdx = 0;
    this.gameTime = 0;
    this.speedIdx = 0;
    this.paused = false;
    this.money = 0;
    this.reputation = 0;
    this.alerts = [];
    this.routeLine = null;
    this._uiAccum = 0;
    this._overlayAccum = 0;
    this._autoAccum = 0;
    this._lastFrame = performance.now();
    this._ended = false;

    requestAnimationFrame((t) => this._frame(t));
  }

  _buildLights() {
    this.hemi = new THREE.HemisphereLight(0xbfd6e8, 0x33414d, 0.95);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1d6, 1.15);
    this.sun.position.set(-90, 140, 60);
    this.scene.add(this.sun);
  }

  _resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _bindInput() {
    this.canvas.addEventListener('pointerup', (e) => {
      if (this.state !== STATES.ACTIVE_SIMULATION && this.state !== STATES.PAUSED) return;
      if (this.cameraCtrl.moveTaken > 5 || e.button === 2 || e.button === 1) return;
      this._pick(e.clientX, e.clientY);
    });
    window.addEventListener('keydown', (e) => {
      if (this.state !== STATES.ACTIVE_SIMULATION && this.state !== STATES.PAUSED) return;
      if (e.target.tagName === 'INPUT') return;
      switch (e.code) {
        case 'Space': e.preventDefault(); this.togglePause(); break;
        case 'Digit1': this.setSpeed(0); break;
        case 'Digit2': this.setSpeed(1); break;
        case 'Digit3': this.setSpeed(2); break;
        case 'Digit4': this.setSpeed(3); break;
        case 'KeyH': this.cycleHeatmap(); break;
        case 'Escape': this.select(null); break;
        default: break;
      }
    });
  }

  setState(s) {
    this.state = s;
    this.ui.onStateChange(s);
  }

  // ----------------------------------------------------------- lifecycle

  start(scenario) {
    this._teardown();
    this.scenario = scenario;
    this.map = new AirportMap(this.scene);
    for (const g of scenario.gates) {
      this.map.buildGate(g.size, g.row || 'pax', g.slot ?? null);
    }

    this.money = scenario.startMoney;
    this.reputation = scenario.startReputation;
    this.gameTime = scenario.dayStart;
    this.speedIdx = 0;
    this.paused = false;
    this.heatmapIdx = 0;
    this._ended = false;
    this._missingWarned = {};
    this.aircraft = [];
    this.vehicles = [];
    this.alerts = [];
    this.selected = null;

    this.staff = new StaffManager(scenario.staff);
    this.schedule = new ScheduleManager(this, scenario);
    this.airlines = new AirlineManager(this, this.schedule);
    this.economy = new EconomyManager(this);
    this.reputation_ = new ReputationManager(this);
    this.emergencies = new EmergencyManager(this, scenario);
    this.upgrades = new UpgradeManager(this, this.save);
    this.kpi = new KPIManager(this);

    for (const [typeKey, count] of Object.entries(scenario.vehicles)) {
      for (let i = 0; i < count; i++) this.addVehicle(typeKey, true);
    }

    // Night shift gets night lighting.
    const night = scenario.dayStart >= 1140 || scenario.dayStart < 300;
    this.hemi.intensity = night ? 0.5 : 0.95;
    this.sun.intensity = night ? 0.45 : 1.15;
    this.scene.background = new THREE.Color(night ? 0x060a10 : 0x0d141b);

    this.cameraCtrl.target.set(0, 0, -8);
    this.cameraCtrl._desired.distance = 150;
    this.setState(STATES.ACTIVE_SIMULATION);
    this.addAlert('info', `${scenario.name} — day starts at ${fmtTime(scenario.dayStart)}. ${scenario.requiredFlights} flights required, keep reputation above ${scenario.minReputation}.`);
    this.addAlert('warn', 'Tip: today\'s schedule exceeds your current gate capacity — spend your starting budget on gates and vehicles (🛠) before the queue builds.');
    this.ui.refresh();
  }

  _teardown() {
    for (const a of this.aircraft) a.destroy();
    for (const v of this.vehicles) v.destroy();
    this.aircraft = [];
    this.vehicles = [];
    if (this.routeLine) {
      this.scene.remove(this.routeLine);
      this.routeLine.geometry.dispose();
      this.routeLine.material.dispose();
      this.routeLine = null;
    }
    if (this.map) {
      this.map.dispose();
      this.map = null;
    }
  }

  addVehicle(typeKey, silent = false) {
    if (!VEHICLE_TYPES[typeKey]) return null;
    const count = this.vehicles.filter((v) => v.type === typeKey).length;
    const v = new Vehicle(this, typeKey, count);
    this.vehicles.push(v);
    if (!silent) this.addAlert('info', `${v.name} delivered and ready.`);
    return v;
  }

  spawnAircraft(flight) {
    const ac = new Aircraft(this, flight);
    this.aircraft.push(ac);
    this.addAlert('info', `${ac.callsign} (${ac.type.name}, ${ac.airline}) on final approach. STD ${fmtTime(ac.scheduledDepartureTime)}.`);
    if (this.upgrades.level('tech_smartgates')) this.autoAssignGate(ac);
    return ac;
  }

  removeAircraft(ac) {
    ac.destroy();
    const i = this.aircraft.indexOf(ac);
    if (i >= 0) this.aircraft.splice(i, 1);
    if (this.selected === ac) this.select(null);
  }

  // ----------------------------------------------------------- modifiers

  get vehicleSpeedMod() {
    return this.upgrades.vehicleSpeedMod() * (this.emergencies.stormActive ? 0.6 : 1);
  }

  get taxiSpeedMod() {
    return this.upgrades.taxiSpeedMod() * (this.emergencies.stormActive ? 0.85 : 1);
  }

  get loadTimeMod() { return this.upgrades.loadTimeMod(); }
  get repairSpeed() { return this.upgrades.repairSpeedMod(); }

  // Rate multiplier applied to task.remainingTime decrement.
  taskRate(task) {
    let rate = 1;
    if (Object.keys(task.requiredStaff).length) rate *= this.staff.efficiency();
    if (this.emergencies.stormActive) rate /= 1.4;
    if (task.type.startsWith('baggage')) rate /= this.emergencies.baggageFactor;
    return Math.max(0.2, rate);
  }

  // ----------------------------------------------------------- task engine

  tryStartTask(task) {
    if (task.status === TASK_STATUS.COMPLETE || task.status === TASK_STATUS.FAILED) return false;
    if (!task.depsMet()) { task.status = TASK_STATUS.PENDING; return false; }
    if (this.staff.canReserve(task.requiredStaff)) {
      this.staff.reserve(task.requiredStaff);
      task.staffReserved = Object.keys(task.requiredStaff).length > 0;
      task.status = TASK_STATUS.IN_PROGRESS;
      return true;
    }
    task.status = TASK_STATUS.WAITING;
    return false;
  }

  onTaskComplete(task) {
    if (task.staffReserved) {
      this.staff.release(task.requiredStaff);
      task.staffReserved = false;
    }
    task.status = TASK_STATUS.COMPLETE;
    task.remainingTime = 0;
    this.audio.complete();
    const ac = task.aircraft;

    if (task.type === 'medical' || (task.type === 'maintenance' && ac.emergencyNote)) {
      this.emergencies.handled++;
      this.reputation_.onEmergencyResolved(ac.emergencyNote || 'Emergency');
      this.airlines.onEmergencyHandled(ac);
      ac.emergencyNote = null;
    }

    if (task.type === 'pushback') {
      const gate = ac.gate;
      if (gate) {
        gate.occupied = false;
        gate.status = 'Open';
        gate.assignedAircraft = null;
        ac.lastGateId = gate.id;
        ac.gate = null;
        this._offerFreeGate(gate);
      }
      ac.beginTaxiOut();
    }
  }

  _offerFreeGate(gate) {
    const waiting = this.aircraft.filter((a) => a.status === AC_STATUS.WAITING && !a.gate && !a.cancelled);
    if (!waiting.length) return;
    if (this.upgrades.level('tech_smartgates')) {
      waiting.sort((a, b) => a.waitingSince - b.waitingSince);
      for (const ac of waiting) {
        if (gate.canAccept(ac.size)) { ac.assignGate(gate); return; }
      }
    } else {
      this.addAlert('warn', `Gate ${gate.id} is free — ${waiting.length} aircraft waiting for gates.`);
    }
  }

  // Tasks without vehicles (disembark, boarding, medical) start themselves
  // when dependencies and staff allow; their progress also ticks here.
  _updateStaffedOnlyTasks(dtMin) {
    for (const ac of this.aircraft) {
      if (ac.phase !== 'gate' || ac.cancelled) continue;
      for (const task of ac.tasks) {
        if (task.requiredVehicleType) continue;
        if (task.status === TASK_STATUS.PENDING && task.depsMet()) this.tryStartTask(task);
        else if (task.status === TASK_STATUS.WAITING) this.tryStartTask(task);
        if (task.status === TASK_STATUS.IN_PROGRESS) {
          task.remainingTime -= dtMin * this.taskRate(task);
          if (task.remainingTime <= 0) this.onTaskComplete(task);
        }
      }
    }
  }

  // ----------------------------------------------------------- assignment

  autoAssignGate(ac) {
    if (ac.gate || ac.cancelled || ac.departed) return false;
    const order = { Small: 0, Medium: 1, Large: 2, Cargo: 0 };
    const candidates = this.map.gates
      .filter((g) => g.canAccept(ac.size))
      .sort((a, b) => (order[a.size] - order[b.size]) || (Math.abs(a.x) - Math.abs(b.x)));
    if (!candidates.length) return false;
    return ac.assignGate(candidates[0]);
  }

  autoAssignTask(task) {
    if (!task.requiredVehicleType || task.assignedVehicle) return false;
    if (!task.aircraft.gate) return false;
    const idle = this.vehicles.filter((v) => v.type === task.requiredVehicleType && v.status === VEH_STATUS.IDLE);
    if (!idle.length) return false;
    const gx = task.aircraft.gate.x;
    const gz = task.aircraft.gate.z;
    idle.sort((a, b) => dist(a.position.x, a.position.z, gx, gz) - dist(b.position.x, b.position.z, gx, gz));
    return idle[0].assignTask(task);
  }

  autoAssignAll() {
    let assigned = 0;
    for (const ac of this.aircraft) {
      if (ac.phase !== 'gate' || ac.cancelled) continue;
      for (const task of ac.tasks) {
        if (task.needsVehicleAssignment() && this.autoAssignTask(task)) assigned++;
      }
    }
    // Also try to place waiting aircraft on free gates.
    const waiting = this.aircraft
      .filter((a) => a.status === AC_STATUS.WAITING && !a.gate && !a.cancelled)
      .sort((a, b) => a.waitingSince - b.waitingSince);
    for (const ac of waiting) {
      if (this.autoAssignGate(ac)) assigned++;
    }
    return assigned;
  }

  // ----------------------------------------------------------- flight events

  onAircraftDocked(ac) {
    ac.dockTime = this.gameTime;
    this.addAlert('info', `${ac.callsign} docked at gate ${ac.gate.id}. ${ac.tasks.length} tasks queued.`);
    // Loudly flag tasks needing a vehicle type the airport doesn't own at all.
    this._missingWarned = this._missingWarned || {};
    for (const task of ac.tasks) {
      const vt = task.requiredVehicleType;
      if (vt && !this._missingWarned[vt] && !this.vehicles.some((v) => v.type === vt)) {
        this._missingWarned[vt] = true;
        this.addAlert('warn', `${ac.callsign} needs a ${VEHICLE_TYPES[vt].name} — you don't own one! It cannot depart until you buy one (🛠 Upgrades).`);
      }
    }
    if (this.upgrades.level('tech_autoassign')) this.autoAssignAll();
    this.ui.refresh();
  }

  onFlightDeparted(ac) {
    const revenue = this.economy.completeFlight(ac);
    this.kpi.onDeparture(ac);
    this.airlines.onDeparture(ac, ac.finalDelay ?? 0);
    this.reputation_.onDeparture(ac, ac.finalDelay ?? 0);
    this.audio.cash();
    this.ui.moneyPopup(revenue, this.worldToScreen(ac.position.x, 4, ac.position.z));
    this.addAlert('info', `${ac.callsign} departed${(ac.finalDelay ?? 0) > GAME.ONTIME_GRACE ? ` ${Math.round(ac.finalDelay)}m late` : ' on time'} — earned ${revenue.toLocaleString()}.`);
  }

  onFlightCancelled(ac, reason) {
    this.kpi.onCancelled(ac);
    this.airlines.onCancelled(ac);
    this.reputation_.onCancelled(ac);
    this.economy.cancelFlight();
    for (const task of ac.tasks) {
      if (task.assignedVehicle) task.assignedVehicle.releaseFromCancelledFlight();
      else if (task.staffReserved) {
        this.staff.release(task.requiredStaff);
        task.staffReserved = false;
        task.status = TASK_STATUS.FAILED;
      } else if (task.status !== TASK_STATUS.COMPLETE) {
        task.status = TASK_STATUS.FAILED;
      }
    }
    this.audio.alert();
    this.addAlert('emergency', `${ac.callsign} CANCELLED — ${reason}. Reputation and ${ac.airline} satisfaction hit.`);
  }

  // ----------------------------------------------------------- selection

  _pick(clientX, clientY) {
    const ndc = new THREE.Vector2(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.scene.children, true);
    for (const hit of hits) {
      let o = hit.object;
      while (o) {
        if (o.userData.entity) { this.select(o.userData.entity); return; }
        if (o.userData.gate) { this.select(o.userData.gate); return; }
        o = o.parent;
      }
    }
    this.select(null);
  }

  select(obj) {
    if (this.selected?.ring) this.selected.ring.visible = false;
    if (this.selected?.setHighlight) this.selected.setHighlight(false);
    this.selected = obj;
    if (obj?.ring) obj.ring.visible = true;
    if (obj?.setHighlight) obj.setHighlight(true);
    this.audio.click();
    this._refreshRouteLine();
    this.ui.refresh();
  }

  followSelected() {
    if (this.selected && this.selected.position && this.selected.update) {
      this.cameraCtrl.follow(this.selected);
    } else if (this.selected?.x != null) {
      this.cameraCtrl.focusOn(this.selected.x, this.selected.z);
    }
  }

  _refreshRouteLine() {
    if (this.routeLine) {
      this.scene.remove(this.routeLine);
      this.routeLine.geometry.dispose();
      this.routeLine.material.dispose();
      this.routeLine = null;
    }
    const sel = this.selected;
    const route = sel?.route || sel?.currentRoute;
    if (!route) return;
    const idx = sel.routeIndex || 0;
    const pts = [new THREE.Vector3(sel.position.x, 1.2, sel.position.z)];
    for (let i = idx; i < route.length; i++) pts.push(new THREE.Vector3(route[i].x, 1.2, route[i].z));
    if (pts.length < 2) return;
    this.routeLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x35c4ff }),
    );
    this.scene.add(this.routeLine);
  }

  // ----------------------------------------------------------- alerts & misc

  addAlert(type, msg) {
    const entry = { type, msg, time: this.gameTime, id: Math.random().toString(36).slice(2) };
    this.alerts.unshift(entry);
    if (this.alerts.length > 40) this.alerts.pop();
    if (type === 'warn') this.audio.alert();
    this.ui.pushAlert(entry);
  }

  predictiveWarning(ac) {
    if (!this.upgrades.level('tech_predictive')) return false;
    if (ac.departed || ac.cancelled || ac.phase !== 'gate') return false;
    const timeLeft = ac.scheduledDepartureTime - this.gameTime;
    return timeLeft <= 20 && ac.remainingWorkMinutes() > Math.max(0, timeLeft);
  }

  bottlenecks() {
    const out = [];
    const waitingByType = {};
    for (const ac of this.aircraft) {
      for (const task of ac.tasks || []) {
        if (task.requiredVehicleType && task.isOpen() && task.depsMet() && !task.assignedVehicle) {
          waitingByType[task.requiredVehicleType] = (waitingByType[task.requiredVehicleType] || 0) + 1;
        }
      }
    }
    for (const [type, n] of Object.entries(waitingByType)) {
      const idle = this.vehicles.filter((v) => v.type === type && v.status === VEH_STATUS.IDLE).length;
      if (idle === 0) out.push(`${n} task(s) waiting for a ${VEHICLE_TYPES[type].name} — none idle.`);
    }
    const waitingGates = this.aircraft.filter((a) => a.status === AC_STATUS.WAITING).length;
    if (waitingGates >= 2) out.push(`${waitingGates} aircraft holding for gates.`);
    if (this.staff.activeStaffedTasks >= this.staff.maxConcurrentTasks) {
      out.push('Staffed-task capacity saturated — hire supervisors or staff.');
    }
    return out;
  }

  worldToScreen(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
      visible: v.z < 1,
    };
  }

  // ----------------------------------------------------------- time control

  togglePause() {
    if (this.state === STATES.ACTIVE_SIMULATION) {
      this.paused = true;
      this.setState(STATES.PAUSED);
    } else if (this.state === STATES.PAUSED) {
      this.paused = false;
      this.setState(STATES.ACTIVE_SIMULATION);
    }
    this.ui.refresh();
  }

  setSpeed(idx) {
    this.speedIdx = clamp(idx, 0, GAME.SPEED_STEPS.length - 1);
    if (this.paused) this.togglePause();
    this.ui.refresh();
  }

  cycleHeatmap() {
    this.heatmapIdx = (this.heatmapIdx + 1) % HEATMAP_MODES.length;
    this.ui.setHeatmapLabel(HEATMAP_MODES[this.heatmapIdx]);
    this._applyOverlay();
  }

  get heatmapMode() { return HEATMAP_MODES[this.heatmapIdx]; }

  _applyOverlay() {
    const mode = this.heatmapMode;
    if (!this.map) return;
    this.map.updateTrafficOverlay(mode === 'traffic');
    const elapsed = Math.max(1, this.gameTime - this.scenario.dayStart);
    for (const gate of this.map.gates) {
      if (mode === 'gates') {
        const u = clamp(gate.utilMinutes / elapsed, 0, 1);
        const c = new THREE.Color().setHSL((1 - u) * 0.33, 0.85, 0.42);
        gate.setOverlayColor(c.getHex());
      } else if (mode === 'delay') {
        const late = gate.assignedAircraft && gate.assignedAircraft.isDelayed;
        gate.setOverlayColor(late ? 0xb3261e : 0x2e4435);
      } else {
        gate.setOverlayColor(null);
      }
    }
    for (const ac of this.aircraft) {
      if (mode === 'delay' && ac.isDelayed && !ac.departed) {
        ac.ring.visible = true;
        ac.ring.material.color.setHex(0xff4040);
      } else {
        ac.ring.material.color.setHex(0x35c4ff);
        ac.ring.visible = ac === this.selected;
      }
    }
  }

  // ----------------------------------------------------------- main loop

  _frame(t) {
    requestAnimationFrame((tt) => this._frame(tt));
    const dtSec = Math.min(0.06, (t - this._lastFrame) / 1000);
    this._lastFrame = t;

    if (this.state === STATES.ACTIVE_SIMULATION && !this.paused && this.map) {
      const dtMin = dtSec * GAME.BASE_MINUTES_PER_SECOND * GAME.SPEED_STEPS[this.speedIdx];
      this._simulate(dtMin);
    }

    this.cameraCtrl.update(dtSec);
    if (this.map) this._updateLabels();
    this.renderer.render(this.scene, this.camera);
  }

  _simulate(dtMin) {
    this.gameTime += dtMin;

    this.schedule.update();
    for (const ac of [...this.aircraft]) ac.update(dtMin);
    this._updateStaffedOnlyTasks(dtMin);
    for (const v of this.vehicles) v.update(dtMin);
    this.staff.update(dtMin);
    this.emergencies.update(dtMin);
    this.airlines.checkContracts();
    this.reputation_.tick(dtMin);
    this.kpi.update(dtMin);

    // Continuous auto-dispatch with the technology upgrade.
    this._autoAccum += dtMin;
    if (this._autoAccum > 2) {
      this._autoAccum = 0;
      if (this.upgrades.level('tech_autoassign')) this.autoAssignAll();
    }

    this._overlayAccum += dtMin;
    if (this._overlayAccum > 1.5) {
      this._overlayAccum = 0;
      if (this.heatmapMode !== 'off') this._applyOverlay();
      this._refreshRouteLine();
    }

    this._uiAccum += dtMin;
    if (this._uiAccum > 0.8) {
      this._uiAccum = 0;
      this.ui.refresh();
    }

    this._checkEndConditions();
  }

  _updateLabels() {
    for (const ac of this.aircraft) {
      const p = this.worldToScreen(ac.position.x, ac.alt + 6, ac.position.z);
      if (!p.visible || p.x < -80 || p.x > window.innerWidth + 80 || p.y < -40 || p.y > window.innerHeight + 40) {
        ac.label.style.display = 'none';
      } else {
        ac.label.style.display = '';
        ac.label.style.transform = `translate(-50%, -100%) translate(${p.x}px, ${p.y}px)`;
      }
    }
  }

  _checkEndConditions() {
    if (this._ended) return;
    if (this.reputation <= 0) { this._endGame(false, 'Reputation collapsed to zero. The authority revoked your operations licence.'); return; }
    const anythingLive = this.aircraft.length > 0
      || this.schedule.flights.some((f) => !f.spawned && !f.scrubbed);
    if (this.money < GAME.BANKRUPT_LIMIT || (this.money < 0 && !anythingLive)) {
      this._endGame(false, 'The airport ran out of money with no recovery possible.');
      return;
    }
    if (this.gameTime >= this.scenario.dayStart + this.scenario.dayLength) {
      const won = this.reputation >= this.scenario.minReputation
        && this.kpi.handled >= this.scenario.requiredFlights;
      this._endGame(won, won
        ? 'End of day reached with the targets met.'
        : `End of day reached. Needed ${this.scenario.requiredFlights} flights handled (got ${this.kpi.handled}) and reputation ≥ ${this.scenario.minReputation} (got ${Math.round(this.reputation)}).`);
    }
  }

  _endGame(won, summary) {
    this._ended = true;
    const k = this.kpi.live();
    const score = SCORE(k.totalProfit, this.reputation, k.onTimePerformance);
    this.save.recordResult(this.scenario.id, score, won, this.money, this.reputation);
    if (won) this.audio.victory(); else this.audio.defeat();
    this.setState(STATES.END_OF_DAY);
    this.ui.renderReport({ won, summary, score, kpi: k, scenario: this.scenario, money: this.money });
    // END_OF_DAY screen leads to VICTORY/DEFEAT presentation in the UI;
    // record the terminal state for the state machine.
    this.finalState = won ? STATES.VICTORY : STATES.DEFEAT;
  }

  quitToMenu() {
    this._teardown();
    this.scenario = null;
    this.setState(STATES.MAIN_MENU);
  }
}
