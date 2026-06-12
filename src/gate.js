// A gate / aircraft stand. Owns its ground plate visuals and occupancy state.

import * as THREE from 'three';
import { GAME } from './constants.js';
import { box, makeTextPlane } from './meshes.js';

// Gate size -> aircraft sizes it accepts.
const ACCEPTS = {
  Small: ['Small'],
  Medium: ['Small', 'Medium'],
  Large: ['Small', 'Medium', 'Large'],
  Cargo: ['Cargo'],
};

const PLATE_COLOR = {
  Small: 0x3d5163,
  Medium: 0x3e5871,
  Large: 0x40617f,
  Cargo: 0x5c5240,
};

export class Gate {
  constructor(scene, id, size, slotIdx, row, x) {
    this.id = id;
    this.size = size;
    this.slotIdx = slotIdx;
    this.row = row; // 'pax' | 'cargo'
    this.x = x;
    this.z = GAME.STAND_Z;
    this.position = { x: this.x, z: this.z };
    this.occupied = false;
    this.assignedAircraft = null; // aircraft holding/taxiing to or parked at this gate
    this.status = 'Open';
    this.jetBridge = row === 'pax';
    this.utilMinutes = 0;
    this.serviceZones = ['fuel', 'baggage', 'catering', 'cleaning', 'maintenance', 'nose'];

    this.group = new THREE.Group();
    scene.add(this.group);

    // Ground plate — unique material so overlays can recolor per gate.
    this.plateMat = new THREE.MeshLambertMaterial({ color: PLATE_COLOR[size] });
    this.plate = new THREE.Mesh(new THREE.PlaneGeometry(20, 18), this.plateMat);
    this.plate.rotation.x = -Math.PI / 2;
    this.plate.position.set(this.x, 0.06, this.z);
    this.plate.userData.gate = this;
    this.group.add(this.plate);

    // Lead-in centerline toward the apron taxilane.
    const lead = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 14),
      new THREE.MeshBasicMaterial({ color: 0xf4d03f }),
    );
    lead.rotation.x = -Math.PI / 2;
    lead.position.set(this.x, 0.07, this.z + 8);
    this.group.add(lead);

    // Jet bridge for passenger gates.
    if (this.jetBridge) {
      this.group.add(box(2.4, 3.4, 9, 0x8b97a3, this.x - 6, 1.9, this.z - 9));
      this.group.add(box(2.8, 2.6, 2.8, 0x6f7d8a, this.x - 6, 1.5, this.z - 4));
    }

    this.labelMesh = makeTextPlane(`${id} · ${size.toUpperCase()}`, { w: 12, h: 3, size: 52 });
    this.labelMesh.rotation.x = -Math.PI / 2;
    this.labelMesh.position.set(this.x, 0.08, this.z + 12.5);
    this.group.add(this.labelMesh);
  }

  get compatibleAircraftSizes() { return ACCEPTS[this.size]; }

  canAccept(aircraftSize) {
    return this.status === 'Open'
      && !this.occupied
      && !this.assignedAircraft
      && this.compatibleAircraftSizes.includes(aircraftSize);
  }

  // Stand offsets vehicles park at, relative to gate center.
  servicePoint(offset) {
    return { x: this.x + offset.x, z: this.z + offset.z };
  }

  upgradeSize() {
    if (this.size === 'Small') this.size = 'Medium';
    else if (this.size === 'Medium') this.size = 'Large';
    else return false;
    this.plateMat.color.setHex(PLATE_COLOR[this.size]);
    this.refreshLabel();
    return true;
  }

  refreshLabel() {
    this.group.remove(this.labelMesh);
    this.labelMesh.material.map.dispose();
    this.labelMesh.material.dispose();
    this.labelMesh.geometry.dispose();
    this.labelMesh = makeTextPlane(`${this.id} · ${this.size.toUpperCase()}`, { w: 12, h: 3, size: 52 });
    this.labelMesh.rotation.x = -Math.PI / 2;
    this.labelMesh.position.set(this.x, 0.08, this.z + 12.5);
    this.group.add(this.labelMesh);
  }

  setOverlayColor(hexOrNull) {
    this.plateMat.color.setHex(hexOrNull == null ? PLATE_COLOR[this.size] : hexOrNull);
  }

  setHighlight(on) {
    this.plateMat.emissive.setHex(on ? 0x1d4a66 : 0x000000);
  }
}
