// Abstracted staff pools. Staff are reserved by tasks, accumulate fatigue
// while busy, take breaks when exhausted, and scale task speed.

import { clamp } from './utils.js';

const POOL_KEYS = ['groundCrew', 'cleaners', 'engineers', 'supervisors'];

export const STAFF_LABELS = {
  groundCrew: 'Ground Crew',
  cleaners: 'Cleaners',
  engineers: 'Engineers',
  supervisors: 'Ramp Supervisors',
};

export class StaffManager {
  constructor(counts) {
    this.pools = {};
    for (const key of POOL_KEYS) {
      const total = counts[key] || 0;
      this.pools[key] = { type: key, total, available: total, efficiency: 1, fatigue: 0, onBreak: 0 };
    }
    this.trainingLevel = 0;     // staff_training upgrade
    this.activeStaffedTasks = 0;
  }

  get maxConcurrentTasks() {
    return 3 + 2 * this.pools.supervisors.total;
  }

  canReserve(req) {
    const keys = Object.keys(req);
    if (!keys.length) return true;
    if (this.activeStaffedTasks >= this.maxConcurrentTasks) return false;
    return keys.every((k) => (this.pools[k]?.available ?? 0) >= req[k]);
  }

  reserve(req) {
    if (!this.canReserve(req)) return false;
    const keys = Object.keys(req);
    for (const k of keys) this.pools[k].available -= req[k];
    if (keys.length) this.activeStaffedTasks++;
    return true;
  }

  release(req) {
    const keys = Object.keys(req);
    for (const k of keys) {
      this.pools[k].available = Math.min(this.pools[k].total - this.pools[k].onBreak, this.pools[k].available + req[k]);
    }
    if (keys.length) this.activeStaffedTasks = Math.max(0, this.activeStaffedTasks - 1);
  }

  hire(key, n) {
    const p = this.pools[key];
    p.total += n;
    p.available += n;
  }

  // Global task speed multiplier from training, supervision and fatigue.
  efficiency() {
    let fatigueSum = 0;
    let n = 0;
    for (const k of POOL_KEYS) {
      fatigueSum += this.pools[k].fatigue;
      n++;
    }
    const avgFatigue = fatigueSum / n;
    return (1 + this.trainingLevel * 0.1 + this.pools.supervisors.total * 0.04) * (1 - avgFatigue / 300);
  }

  update(dtMin) {
    for (const k of POOL_KEYS) {
      const p = this.pools[k];
      if (!p.total) continue;
      const busyFrac = (p.total - p.available - p.onBreak) / p.total;
      p.fatigue = clamp(p.fatigue + dtMin * (busyFrac * 0.22 - (1 - busyFrac) * 0.3), 0, 100);
      // Exhausted staff rotate out for a break, return when recovered.
      if (p.fatigue > 85 && p.onBreak === 0 && p.available > 0) {
        p.onBreak = 1;
        p.available -= 1;
      } else if (p.onBreak > 0 && p.fatigue < 45) {
        p.available += p.onBreak;
        p.onBreak = 0;
      }
      p.efficiency = 1 - p.fatigue / 300;
    }
  }

  statusLine(key) {
    const p = this.pools[key];
    const busy = p.total - p.available - p.onBreak;
    return `${p.available} available · ${busy} busy · ${p.onBreak} on break`;
  }
}
