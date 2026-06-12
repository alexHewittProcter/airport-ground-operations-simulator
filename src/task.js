// A single turnaround service task attached to one aircraft.

import { TASK_DEFS, TASK_STATUS } from './constants.js';
import { uid } from './utils.js';

export class Task {
  constructor(typeKey, aircraft) {
    this.id = uid();
    this.aircraft = aircraft;
    this.aircraftId = aircraft.id;
    this.type = typeKey;
    this.def = TASK_DEFS[typeKey];
    this.status = TASK_STATUS.PENDING;
    const dur = this.def.durationBySize ? this.def.durationBySize[aircraft.size] : this.def.duration;
    this.duration = dur;
    this.remainingTime = dur;
    this.requiredVehicleType = this.def.vehicle;
    this.assignedVehicle = null;
    this.requiredStaff = this.def.staff || {};
    this.dependencies = [];       // Task references that must complete first
    this.serviceZone = typeKey;
    this.staffReserved = false;
  }

  get name() { return this.def.name; }
  get icon() { return this.def.icon; }
  get progress() { return Math.max(0, Math.min(1, 1 - this.remainingTime / this.duration)); }

  depsMet() {
    return this.dependencies.every((t) => t.status === TASK_STATUS.COMPLETE);
  }

  isOpen() {
    return this.status === TASK_STATUS.PENDING || this.status === TASK_STATUS.WAITING;
  }

  needsVehicleAssignment() {
    return this.requiredVehicleType && !this.assignedVehicle && this.isOpen() && this.depsMet();
  }
}
