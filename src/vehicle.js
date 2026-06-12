// Ground service vehicle: drives the service-road graph between depots and
// aircraft stands, performs tasks, breaks down, returns home. Never teleports.

import * as THREE from 'three';
import {
  GAME, VEH_STATUS as VS, TASK_STATUS, VEHICLE_TYPES, SERVICE_OFFSETS, TASK_DEPOT,
} from './constants.js';
import { buildVehicleMesh, ringMesh } from './meshes.js';
import { uid, stepToward, angLerp } from './utils.js';

export class Vehicle {
  constructor(game, typeKey, idx) {
    this.game = game;
    this.id = uid();
    this.type = typeKey;
    this.def = VEHICLE_TYPES[typeKey];
    this.capacity = 1;
    this.speed = this.def.speed;
    this.reliability = 1;
    this.maintenanceLevel = 1;
    this.homeDepot = this.def.depot;
    this.name = `${this.def.name} ${idx + 1}`;

    const home = game.map.depotPoint(this.homeDepot);
    this.homePoint = {
      x: home.x - 6 + (idx % 5) * 3,
      z: home.z + 4 + Math.floor(idx / 5) * 3.5,
    };
    this.position = { x: this.homePoint.x, z: this.homePoint.z };
    this.heading = Math.PI;
    this.status = VS.IDLE;
    this.assignedTask = null;
    this.currentRoute = null;
    this.routeIndex = 0;
    this.phases = [];
    this.phaseIdx = 0;
    this.loadTimer = 0;
    this.repairTimer = 0;
    this.attachTimer = 0;
    this.tripCount = 0;

    this.mesh = buildVehicleMesh(typeKey, this.def.color);
    this.mesh.traverse((o) => { o.userData.entity = this; });
    game.scene.add(this.mesh);

    this.ring = ringMesh(4.5, 0xffe14d);
    this.ring.visible = false;
    game.scene.add(this.ring);

    this.brokenMarker = ringMesh(3.6, 0xff4040);
    this.brokenMarker.visible = false;
    game.scene.add(this.brokenMarker);

    this.hose = null; // fuel hose visual while refueling
    this.updateVisual();
  }

  get busy() { return this.status !== VS.IDLE && this.status !== VS.BROKEN; }

  // ------------------------------------------------------------- tasking

  assignTask(task) {
    if (this.assignedTask || this.status === VS.BROKEN) return false;
    if (task.requiredVehicleType !== this.type) return false;
    this.assignedTask = task;
    task.assignedVehicle = this;
    task.status = TASK_STATUS.EN_ROUTE;
    const depotKey = TASK_DEPOT[task.type];
    this.phases = depotKey
      ? ['toDepot', 'loading', 'toAircraft', 'servicing']
      : ['toAircraft', 'servicing'];
    this.phaseIdx = -1;
    this._advancePhase();
    this.game.audio.vehicle();
    return true;
  }

  _advancePhase() {
    this.phaseIdx++;
    const phase = this.phases[this.phaseIdx];
    const task = this.assignedTask;
    if (!phase || !task) { this.goHome(); return; }

    if (phase === 'toDepot') {
      const d = this.game.map.depotPoint(TASK_DEPOT[task.type]);
      this.status = VS.TO_DEPOT;
      this._routeTo(d.x, d.z);
    } else if (phase === 'loading') {
      this.status = VS.LOADING;
      this.loadTimer = GAME.DEPOT_LOAD_TIME * this.game.loadTimeMod;
    } else if (phase === 'toAircraft') {
      const gate = task.aircraft.gate;
      if (!gate) { this._dropTask(true); return; }
      this.status = VS.TO_AIRCRAFT;
      const p = gate.servicePoint(SERVICE_OFFSETS[this.type]);
      this._routeTo(p.x, p.z);
    } else if (phase === 'servicing') {
      this.status = VS.SERVICING;
      this.attachTimer = this.type === 'pushbackTug' ? GAME.PUSHBACK_ATTACH_TIME : 0;
      this.tripCount++;
      this.game.tryStartTask(task);
    }
  }

  _routeTo(x, z) {
    this.currentRoute = this.game.map.graph.routePoints(this.position.x, this.position.z, x, z, 'road');
    this.currentRoute.push({ x, z });
    this.routeIndex = 0;
  }

  goHome() {
    this.assignedTask = null;
    this.phases = [];
    this.status = VS.RETURNING;
    this._routeTo(this.homePoint.x, this.homePoint.z);
  }

  // Task can no longer proceed (aircraft cancelled / vehicle broke down).
  _dropTask(fail) {
    const task = this.assignedTask;
    if (task) {
      if (task.status === TASK_STATUS.IN_PROGRESS && task.staffReserved) {
        this.game.staff.release(task.requiredStaff);
        task.staffReserved = false;
      }
      task.assignedVehicle = null;
      if (task.aircraft.pushing) task.aircraft.pushing = false;
      task.status = fail ? TASK_STATUS.FAILED : TASK_STATUS.PENDING;
    }
    this.assignedTask = null;
    this._clearHose();
    if (this.status !== VS.BROKEN) this.goHome();
  }

  releaseFromCancelledFlight() { this._dropTask(true); }

  breakdown(repairMinutes) {
    if (this.status === VS.BROKEN) return;
    this._dropTask(false); // task back to Pending so the player can reassign
    this.status = VS.BROKEN;
    this.repairTimer = repairMinutes;
    this.brokenMarker.visible = true;
  }

  // ------------------------------------------------------------- update

  update(dtMin) {
    switch (this.status) {
      case VS.BROKEN: {
        this.repairTimer -= dtMin * this.game.repairSpeed;
        if (this.repairTimer <= 0) {
          this.brokenMarker.visible = false;
          this.game.addAlert('info', `${this.name} repaired and back in service.`);
          this.goHome();
        }
        break;
      }
      case VS.TO_DEPOT:
      case VS.TO_AIRCRAFT:
      case VS.RETURNING: {
        const arrived = this._followRoute(dtMin);
        if (arrived) {
          if (this.status === VS.RETURNING) {
            this.status = VS.IDLE;
            this.currentRoute = null;
          } else {
            this._advancePhase();
          }
        }
        break;
      }
      case VS.LOADING: {
        this.loadTimer -= dtMin;
        if (this.loadTimer <= 0) this._advancePhase();
        break;
      }
      case VS.SERVICING: {
        this._updateServicing(dtMin);
        break;
      }
      default: break;
    }
    this.updateVisual();
  }

  _updateServicing(dtMin) {
    const task = this.assignedTask;
    if (!task) { this.goHome(); return; }
    if (task.aircraft.cancelled || task.aircraft.removed) { this._dropTask(true); return; }

    // Staff not yet available: keep retrying.
    if (task.status === TASK_STATUS.WAITING) {
      this.game.tryStartTask(task);
      return;
    }
    if (task.status !== TASK_STATUS.IN_PROGRESS) return;

    if (this.type === 'pushbackTug') {
      this._updatePushback(dtMin, task);
      return;
    }

    task.remainingTime -= dtMin * this.game.taskRate(task);
    if (this.type === 'fuelTruck') this._updateHose(task.aircraft);
    if (task.remainingTime <= 0) {
      task.remainingTime = 0;
      this._clearHose();
      this.game.onTaskComplete(task);
      this.assignedTask = null;
      this.goHome();
    }
  }

  _updatePushback(dtMin, task) {
    const ac = task.aircraft;
    if (this.attachTimer > 0) {
      this.attachTimer -= dtMin;
      task.remainingTime = Math.max(0.1, task.remainingTime - dtMin);
      if (this.attachTimer <= 0) {
        ac.pushing = true;
        this.game.addAlert('info', `${ac.callsign} pushing back from gate ${ac.gate ? ac.gate.id : ''}.`);
      }
      return;
    }
    // Push the aircraft straight back onto the apron taxilane.
    ac.position.z += GAME.PUSH_SPEED * dtMin * 2.2;
    task.remainingTime = Math.max(0.05, task.remainingTime - dtMin);
    const noseZ = ac.position.z - ac.type.body.len / 2;
    this.position.x = ac.position.x;
    this.position.z = noseZ - 2.6;
    this.heading = Math.PI;
    ac.updateVisual();
    if (ac.position.z >= GAME.APRON_Z) {
      ac.position.z = GAME.APRON_Z;
      task.remainingTime = 0;
      this.game.onTaskComplete(task); // frees gate + starts taxi out
      this.assignedTask = null;
      this.goHome();
    }
  }

  _updateHose(ac) {
    if (!this.hose) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      this.hose = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xd84b3a }));
      this.game.scene.add(this.hose);
    }
    const pts = this.hose.geometry.attributes.position;
    pts.setXYZ(0, this.position.x, 1.2, this.position.z);
    pts.setXYZ(1, ac.position.x + ac.type.body.wing * 0.3, 1.4, ac.position.z);
    pts.needsUpdate = true;
  }

  _clearHose() {
    if (this.hose) {
      this.game.scene.remove(this.hose);
      this.hose.geometry.dispose();
      this.hose.material.dispose();
      this.hose = null;
    }
  }

  _followRoute(dtMin) {
    if (!this.currentRoute) return true;
    let step = this.speed * this.game.vehicleSpeedMod * dtMin;
    const from = { x: this.position.x, z: this.position.z };
    while (step > 0 && this.routeIndex < this.currentRoute.length) {
      const t = this.currentRoute[this.routeIndex];
      step = stepToward(this.position, t.x, t.z, step);
      if (this.position.x === t.x && this.position.z === t.z) this.routeIndex++;
      else break;
    }
    const dx = this.position.x - from.x;
    const dz = this.position.z - from.z;
    if (dx * dx + dz * dz > 1e-8) {
      this.heading = angLerp(this.heading, Math.atan2(dx, dz), dtMin * 12);
    }
    return this.routeIndex >= this.currentRoute.length;
  }

  updateVisual() {
    this.mesh.position.set(this.position.x, 0, this.position.z);
    this.mesh.rotation.y = this.heading;
    this.ring.position.set(this.position.x, 0.1, this.position.z);
    this.brokenMarker.position.set(this.position.x, 0.1, this.position.z);
  }

  destroy() {
    this._clearHose();
    this.game.scene.remove(this.mesh);
    this.game.scene.remove(this.ring);
    this.game.scene.remove(this.brokenMarker);
  }
}
