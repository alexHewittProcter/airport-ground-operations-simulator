// Aircraft entity: lands, taxis on the node graph, holds for a gate, docks,
// is serviced by tasks/vehicles, pushes back and departs. Never teleports.

import { GAME, AC_STATUS as ST, AIRCRAFT_TYPES, AIRLINES, TASK_STATUS } from './constants.js';
import { Task } from './task.js';
import { buildAircraftMesh, ringMesh } from './meshes.js';
import { uid, stepToward, angLerp, fmtTime } from './utils.js';

export class Aircraft {
  constructor(game, flight) {
    this.game = game;
    this.id = uid();
    this.flight = flight;
    this.callsign = flight.callsign;
    this.typeKey = flight.aircraftType;
    this.type = AIRCRAFT_TYPES[this.typeKey];
    this.size = this.type.size;
    this.airline = flight.airline;
    this.priority = !!flight.priority;
    this.passengers = this.type.passengers;
    this.cargoAmount = this.type.cargoAmount;
    this.fuelRequired = this.type.fuelRequired;
    this.arrivalTime = flight.arrivalTime;
    this.scheduledDepartureTime = flight.departureTime;

    this.gate = null;
    this.status = ST.INBOUND;
    this.tasks = [];
    this.pushbackTask = null;
    this.delayMinutes = 0;
    this.finalDelay = null;       // frozen at pushback completion
    this.revenue = 0;
    this.reputationImpact = 0;

    this.position = { x: -250, z: GAME.RUNWAY_Z };
    this.alt = 30;
    this.heading = Math.PI / 2;   // east, landing direction
    this.speed = GAME.LANDING_SPEED;
    this.route = null;
    this.routeIndex = 0;
    this.phase = 'landing';       // landing | taxi | hold | gate | takeoff | gone
    this.arriveAction = null;
    this.holdSpot = null;
    this.waitingSince = null;
    this.cancelled = false;
    this.departed = false;
    this.pushing = false;
    this.removed = false;
    this.touchedDown = false;
    this.liftedOff = false;
    this.emergencyNote = null;    // e.g. 'Bird strike', 'Medical'

    const airlineColor = AIRLINES[this.airline]?.color ?? 0xffffff;
    this.mesh = buildAircraftMesh(this.type, airlineColor);
    this.mesh.traverse((o) => { o.userData.entity = this; });
    game.scene.add(this.mesh);

    this.ring = ringMesh(this.type.body.wing * 0.6 + 4, 0x35c4ff);
    this.ring.visible = false;
    game.scene.add(this.ring);

    this.label = document.createElement('div');
    this.label.className = 'ac-label';
    this.label.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      game.select(this);
    });
    game.ui.labelLayer.appendChild(this.label);

    game.audio.engine();
    this.updateVisual();
  }

  // ------------------------------------------------------------- queries

  get isDelayed() { return this.currentDelay() > GAME.ONTIME_GRACE; }

  currentDelay() {
    if (this.finalDelay != null) return this.finalDelay;
    if (this.cancelled) return this.delayMinutes;
    return Math.max(0, this.game.gameTime - this.scheduledDepartureTime);
  }

  // Predictive: estimated minutes of service work left (ignoring travel).
  remainingWorkMinutes() {
    let sum = 0;
    for (const t of this.tasks) {
      if (t.status !== TASK_STATUS.COMPLETE && t.status !== TASK_STATUS.FAILED) sum += t.remainingTime;
    }
    return sum;
  }

  activeTask() {
    return this.tasks.find((t) => t.status === TASK_STATUS.IN_PROGRESS) || null;
  }

  // ------------------------------------------------------------- gating

  assignGate(gate) {
    if (this.gate || this.cancelled || this.departed) return false;
    if (!gate.canAccept(this.size)) return false;
    gate.assignedAircraft = this;
    this.gate = gate;
    if (this.phase === 'hold') {
      if (this.holdSpot) { this.holdSpot.taken = null; this.holdSpot = null; }
      this.taxiToGate();
    }
    // If still landing/taxiing in, routing happens once the rollout finishes.
    return true;
  }

  taxiToGate() {
    this.status = ST.TAXI_IN;
    this.speed = GAME.TAXI_SPEED;
    const gNode = this.game.map.graph.node(this.gate.taxiNodeId);
    this.route = this.game.map.graph.routePoints(this.position.x, this.position.z, gNode.x, gNode.z, 'taxi');
    this.routeIndex = 0;
    this.phase = 'taxi';
    this.arriveAction = 'dock';
  }

  goHold() {
    const spot = this.game.map.freeHoldSpot();
    this.status = ST.WAITING;
    this.waitingSince = this.game.gameTime;
    this.speed = GAME.TAXI_SPEED;
    if (spot) {
      spot.taken = this;
      this.holdSpot = spot;
      this.route = this.game.map.graph.routePoints(this.position.x, this.position.z, spot.x, spot.z, 'taxi');
      this.route.push({ x: spot.x, z: spot.z });
      this.routeIndex = 0;
      this.phase = 'taxi';
      this.arriveAction = 'hold';
    } else {
      // No pad free: hold position where it is (blocks nothing on the exit pad).
      this.phase = 'hold';
    }
  }

  onDocked() {
    this.phase = 'gate';
    this.status = ST.AT_GATE;
    this.gate.occupied = true;
    this.gate.status = 'Occupied';
    this.createTasks();
    this.game.onAircraftDocked(this);
  }

  createTasks() {
    const byKey = {};
    for (const [key, depKeys] of this.type.plan) {
      const task = new Task(key, this);
      byKey[key] = task;
      task.dependencies = depKeys.map((d) => byKey[d]);
      this.tasks.push(task);
    }
    const push = new Task('pushback', this);
    push.dependencies = [...this.tasks];
    this.pushbackTask = push;
    this.tasks.push(push);
  }

  addEmergencyTask(typeKey, note) {
    if (this.phase !== 'gate' || !this.pushbackTask) return null;
    if (this.pushbackTask.status === TASK_STATUS.IN_PROGRESS || this.pushbackTask.status === TASK_STATUS.COMPLETE) return null;
    const task = new Task(typeKey, this);
    this.tasks.splice(this.tasks.length - 1, 0, task);
    this.pushbackTask.dependencies.push(task);
    this.emergencyNote = note;
    return task;
  }

  allServiceDone() {
    return this.tasks.every((t) => t === this.pushbackTask || t.status === TASK_STATUS.COMPLETE);
  }

  beginTaxiOut() {
    this.pushing = false;
    this.finalDelay = Math.max(0, this.game.gameTime - this.scheduledDepartureTime);
    this.delayMinutes = this.finalDelay;
    this.status = ST.TAXI_OUT;
    this.speed = GAME.TAXI_SPEED;
    const entry = this.game.map.graph.node('rw_entry');
    this.route = this.game.map.graph.routePoints(this.position.x, this.position.z, entry.x, entry.z, 'taxi');
    this.routeIndex = 0;
    this.phase = 'taxi';
    this.arriveAction = 'takeoff';
  }

  cancel(reason) {
    if (this.cancelled || this.departed) return;
    this.cancelled = true;
    this.status = ST.CANCELLED;
    if (this.holdSpot) { this.holdSpot.taken = null; this.holdSpot = null; }
    if (this.gate) {
      this.gate.assignedAircraft = null;
      this.gate = null;
    }
    this.game.onFlightCancelled(this, reason);
    // Depart empty so the airframe physically leaves the field.
    this.speed = GAME.TAXI_SPEED;
    const entry = this.game.map.graph.node('rw_entry');
    this.route = this.game.map.graph.routePoints(this.position.x, this.position.z, entry.x, entry.z, 'taxi');
    this.routeIndex = 0;
    this.phase = 'taxi';
    this.arriveAction = 'takeoff';
  }

  // ------------------------------------------------------------- update

  update(dtMin) {
    if (this.removed) return;

    if (!this.departed && !this.cancelled && this.finalDelay == null) {
      this.delayMinutes = Math.max(0, this.game.gameTime - this.scheduledDepartureTime);
    }

    switch (this.phase) {
      case 'landing': this._updateLanding(dtMin); break;
      case 'taxi': this._updateTaxi(dtMin); break;
      case 'hold': break;
      case 'gate': this._updateAtGate(dtMin); break;
      case 'takeoff': this._updateTakeoff(dtMin); break;
      default: break;
    }

    // Waiting too long for a gate -> flight is cancelled.
    if (this.status === ST.WAITING && !this.cancelled
      && this.game.gameTime - this.waitingSince > GAME.WAIT_CANCEL_MINUTES) {
      this.cancel('waited too long for a gate');
    }

    this.updateVisual();
  }

  _updateLanding(dtMin) {
    const p = this.position;
    p.x += this.speed * dtMin;
    if (p.x < -40) {
      this.alt = Math.max(0, 30 * ((-40 - p.x) / 210));
      this.mesh.rotation.x = 0.06;
    } else {
      if (!this.touchedDown) {
        this.touchedDown = true;
        this.game.audio.engine();
      }
      this.alt = 0;
      this.mesh.rotation.x = 0;
      this.speed = Math.max(GAME.TAXI_SPEED, this.speed - 260 * dtMin);
    }
    if (p.x >= GAME.RUNWAY_EXIT_X - 4) {
      p.x = GAME.RUNWAY_EXIT_X;
      this.speed = GAME.TAXI_SPEED;
      if (this.gate) this.taxiToGate();
      else this.goHold();
    }
  }

  _updateTaxi(dtMin) {
    const mod = this.game.taxiSpeedMod;
    const arrived = this._followRoute(dtMin, this.speed * mod);
    if (this.arriveAction === 'dock' && this.route && this.routeIndex >= this.route.length - 1 && !arrived) {
      this.status = ST.DOCKING;
    }
    if (arrived) {
      const action = this.arriveAction;
      this.arriveAction = null;
      this.route = null;
      if (action === 'dock') this.onDocked();
      else if (action === 'hold') this.phase = 'hold';
      else if (action === 'takeoff') {
        this.phase = 'takeoff';
        this.heading = Math.PI / 2;
        this.speed = GAME.TAXI_SPEED;
        if (!this.cancelled) {
          this.status = ST.DEPARTED;
          this.departed = true;
          this.game.onFlightDeparted(this);
        }
        this.game.audio.engine();
      }
    }
  }

  _updateAtGate(dtMin) {
    // Face the terminal while parked.
    this.heading = angLerp(this.heading, Math.PI, dtMin * 4);
    if (this.pushing) {
      // Pushback tug drives the motion (see Vehicle.update); we just track status.
      this.status = ST.PUSHBACK;
      return;
    }
    if (this.pushbackTask && this.pushbackTask.status !== TASK_STATUS.COMPLETE) {
      if (this.allServiceDone()) {
        if (this.status !== ST.PUSHBACK) this.status = ST.READY;
      } else if (this.activeTask()) {
        this.status = ST.SERVICING;
      } else {
        this.status = ST.AT_GATE;
      }
    }
  }

  _updateTakeoff(dtMin) {
    const p = this.position;
    this.speed = Math.min(300, this.speed + 240 * dtMin);
    p.x += this.speed * dtMin;
    if (p.x > 30) {
      if (!this.liftedOff) this.liftedOff = true;
      this.alt += 46 * dtMin;
      this.mesh.rotation.x = -Math.min(0.32, this.alt * 0.03);
    }
    if (p.x > 270) {
      this.phase = 'gone';
      this.game.removeAircraft(this);
    }
  }

  _followRoute(dtMin, speed) {
    if (!this.route) return true;
    let step = speed * dtMin;
    const from = { x: this.position.x, z: this.position.z };
    while (step > 0 && this.routeIndex < this.route.length) {
      const t = this.route[this.routeIndex];
      step = stepToward(this.position, t.x, t.z, step);
      if (this.position.x === t.x && this.position.z === t.z) this.routeIndex++;
      else break;
    }
    const dx = this.position.x - from.x;
    const dz = this.position.z - from.z;
    if (dx * dx + dz * dz > 1e-8) {
      this.heading = angLerp(this.heading, Math.atan2(dx, dz), dtMin * 9);
    }
    return this.routeIndex >= (this.route ? this.route.length : 0);
  }

  updateVisual() {
    this.mesh.position.set(this.position.x, this.alt, this.position.z);
    this.mesh.rotation.y = this.heading;
    this.ring.position.set(this.position.x, 0.12, this.position.z);
  }

  updateLabel() {
    const delay = Math.round(this.currentDelay());
    const cls = this.cancelled ? 'cancelled' : (this.isDelayed ? 'late' : (this.status === ST.READY ? 'ready' : ''));
    this.label.className = `ac-label ${cls}`;
    let icons = '';
    for (const t of this.tasks) {
      if (t.status === TASK_STATUS.IN_PROGRESS) icons += t.icon;
    }
    const warn = this.game.predictiveWarning(this) ? ' ⚠' : '';
    const em = this.emergencyNote ? ' 🚨' : '';
    this.label.innerHTML =
      `<b>${this.callsign}</b> <span>${this.gate ? this.gate.id : ''}</span>` +
      `${icons ? `<span class="icons">${icons}</span>` : ''}` +
      `${delay > GAME.ONTIME_GRACE ? `<span class="delay">+${delay}m</span>` : ''}${warn}${em}`;
    this.label.title = `${this.type.name} · ${this.airline} · STD ${fmtTime(this.scheduledDepartureTime)} · ${this.status}`;
  }

  destroy() {
    this.removed = true;
    this.game.scene.remove(this.mesh);
    this.game.scene.remove(this.ring);
    this.ring.geometry.dispose();
    this.ring.material.dispose();
    this.label.remove();
  }
}
