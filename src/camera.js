// Isometric-style management camera: pan (drag / touch), zoom (wheel / pinch),
// rotate (right or middle mouse), smooth follow of a selected entity.

import * as THREE from 'three';
import { clamp, lerp } from './utils.js';

export class CameraController {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.target = new THREE.Vector3(0, 0, 0);
    this.distance = 150;
    this.minDistance = 35;
    this.maxDistance = 320;
    this.yaw = 0;
    this.pitch = 0.95;          // radians above horizon
    this.followEntity = null;

    this._desired = { distance: this.distance, yaw: this.yaw };
    this._dragging = false;
    this._rotating = false;
    this._last = { x: 0, y: 0 };
    this._pinch = null;
    this.moveTaken = 0;          // px moved since pointerdown — game uses it to separate click vs drag

    this._bind();
    this.apply();
  }

  _bind() {
    const el = this.dom;
    el.addEventListener('pointerdown', (e) => {
      this.moveTaken = 0;
      this._last = { x: e.clientX, y: e.clientY };
      if (e.button === 2 || e.button === 1) this._rotating = true;
      else this._dragging = true;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      const dx = e.clientX - this._last.x;
      const dy = e.clientY - this._last.y;
      if (!this._dragging && !this._rotating) return;
      this.moveTaken += Math.abs(dx) + Math.abs(dy);
      this._last = { x: e.clientX, y: e.clientY };
      if (this._rotating) {
        this._desired.yaw -= dx * 0.005;
        this.pitch = clamp(this.pitch + dy * 0.004, 0.5, 1.45);
      } else if (this._dragging && this.moveTaken > 4) {
        this.followEntity = null;
        const scale = this.distance / 700;
        const cos = Math.cos(this.yaw);
        const sin = Math.sin(this.yaw);
        this.target.x -= (dx * cos - dy * sin) * scale;
        this.target.z -= (dx * sin + dy * cos) * scale;
        this.target.x = clamp(this.target.x, -180, 180);
        this.target.z = clamp(this.target.z, -90, 110);
      }
    });
    const stop = () => { this._dragging = false; this._rotating = false; };
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this._desired.distance = clamp(this._desired.distance * (1 + Math.sign(e.deltaY) * 0.12), this.minDistance, this.maxDistance);
    }, { passive: false });

    // Touch: single-finger pan handled by pointer events; two-finger pinch zoom here.
    el.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        this._dragging = false;
        this._pinch = this._touchDist(e);
      }
    }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && this._pinch) {
        const d = this._touchDist(e);
        const ratio = this._pinch / Math.max(1, d);
        this._desired.distance = clamp(this._desired.distance * ratio, this.minDistance, this.maxDistance);
        this._pinch = d;
        e.preventDefault();
      }
    }, { passive: false });
    el.addEventListener('touchend', () => { this._pinch = null; });
  }

  _touchDist(e) {
    const a = e.touches[0];
    const b = e.touches[1];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  follow(entity) { this.followEntity = entity; }

  focusOn(x, z) {
    this.followEntity = null;
    this.target.set(x, 0, z);
  }

  update(dtSec) {
    if (this.followEntity && !this.followEntity.removed) {
      const p = this.followEntity.position;
      this.target.x = lerp(this.target.x, p.x, Math.min(1, dtSec * 5));
      this.target.z = lerp(this.target.z, p.z, Math.min(1, dtSec * 5));
    } else if (this.followEntity?.removed) {
      this.followEntity = null;
    }
    this.distance = lerp(this.distance, this._desired.distance, Math.min(1, dtSec * 8));
    this.yaw = lerp(this.yaw, this._desired.yaw, Math.min(1, dtSec * 10));
    this.apply();
  }

  apply() {
    const horiz = this.distance * Math.cos(this.pitch);
    const y = this.distance * Math.sin(this.pitch);
    this.camera.position.set(
      this.target.x + horiz * Math.sin(this.yaw),
      y,
      this.target.z + horiz * Math.cos(this.yaw),
    );
    this.camera.lookAt(this.target);
  }
}
