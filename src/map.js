// Builds the static airport world: ground, runway, taxiways, service roads,
// terminal, depots — and the routing graph used by aircraft and vehicles.

import * as THREE from 'three';
import { GAME, GATE_SLOTS } from './constants.js';
import { Graph } from './pathfinding.js';
import { box, cyl, makeTextPlane } from './meshes.js';
import { Gate } from './gate.js';

const APRON_XS = [-130, -120, -90, -60, -36, -12, 12, 36, 60, 95, 118, 130];
const ROAD_XS = [-130, -115, -100, -85, -60, -36, -12, 12, 36, 60, 78, 95, 118, 132];

export const DEPOTS = {
  vehicle: { x: -85, label: 'VEHICLE DEPOT', color: 0x4a5e6d },
  fuel: { x: -100, label: 'FUEL DEPOT', color: 0x7d3b35 },
  baggage: { x: -115, label: 'BAGGAGE DEPOT', color: 0x35567d },
  catering: { x: -130, label: 'CATERING DEPOT', color: 0x8a6320 },
  maintenance: { x: 78, label: 'MAINTENANCE BAY', color: 0x55606b },
  cargo: { x: 132, label: 'CARGO TERMINAL', color: 0x6d5b3a },
};

function flat(w, d, color, x, z, y = 0.01) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshLambertMaterial({ color }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  return m;
}

export class AirportMap {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.graph = new Graph();
    this.gates = [];
    this.usedSlots = { pax: new Set(), cargo: new Set() };
    this.trafficLines = []; // { a, b, line } for the traffic overlay
    this.holdSpots = [];
    for (let i = 0; i < 6; i++) this.holdSpots.push({ x: 70 - i * 16, z: 12, taken: null });

    this._buildGround();
    this._buildGraph();
    this._buildBuildings();
    this._buildTrafficOverlay();
  }

  _buildGround() {
    const g = this.group;
    // Grass base.
    g.add(flat(460, 320, 0x2c4434, 0, 10, -0.02));
    // Apron concrete (terminal side).
    g.add(flat(310, 46, 0x4b545d, 0, -13));
    // Taxi area between apron and runway.
    g.add(flat(310, 26, 0x434c55, 0, 23));
    // Runway.
    g.add(flat(330, 14, 0x32373d, 0, GAME.RUNWAY_Z));
    // Runway centerline dashes.
    for (let x = -156; x <= 156; x += 13) {
      g.add(flat(7, 0.5, 0xc8cdd2, x, GAME.RUNWAY_Z, 0.03));
    }
    // Runway threshold piano keys.
    for (const tx of [-156, 156]) {
      for (let i = -4; i <= 4; i++) {
        if (i === 0) continue;
        g.add(flat(6, 0.9, 0xc8cdd2, tx, GAME.RUNWAY_Z + i * 1.3, 0.03));
      }
    }
    // Apron taxilane centerline.
    for (let x = -132; x <= 132; x += 8) {
      g.add(flat(4.5, 0.4, 0xd8b62f, x, GAME.APRON_Z, 0.03));
    }
    // Runway connectors.
    for (const cx of [GAME.RUNWAY_ENTRY_X, GAME.RUNWAY_EXIT_X]) {
      g.add(flat(12, 40, 0x434c55, cx, 18));
      for (let z = 2; z <= 34; z += 6) g.add(flat(0.4, 3.5, 0xd8b62f, cx, z, 0.03));
    }
    // Service road.
    g.add(flat(300, 6, 0x363c42, 1, GAME.ROAD_Z));
    for (let x = -140; x <= 140; x += 9) g.add(flat(4, 0.35, 0xb9c0c6, x, GAME.ROAD_Z, 0.03));
    // Depot spurs.
    for (const key of Object.keys(DEPOTS)) {
      g.add(flat(5, 10, 0x363c42, DEPOTS[key].x, -37));
    }
    // Hold pads.
    for (const h of this.holdSpots) {
      const pad = new THREE.Mesh(
        new THREE.RingGeometry(4.4, 5.2, 24),
        new THREE.MeshBasicMaterial({ color: 0x9aa6b0, side: THREE.DoubleSide }),
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(h.x, 0.04, h.z);
      g.add(pad);
    }
  }

  _buildGraph() {
    const gr = this.graph;
    // Apron taxilane (aircraft).
    let prev = null;
    for (const x of APRON_XS) {
      const id = gr.add(`t_${x}`, x, GAME.APRON_Z, 'taxi');
      if (prev) gr.link(prev, id);
      prev = id;
    }
    // Runway entry / exit.
    gr.add('rw_entry', GAME.RUNWAY_ENTRY_X, GAME.RUNWAY_Z, 'taxi');
    gr.add('rw_exit', GAME.RUNWAY_EXIT_X, GAME.RUNWAY_Z, 'taxi');
    gr.link('rw_entry', `t_${GAME.RUNWAY_ENTRY_X}`);
    gr.link('rw_exit', `t_${GAME.RUNWAY_EXIT_X}`);

    // Gate stand nodes (pre-created for every buildable slot).
    GATE_SLOTS.pax.forEach((x, i) => {
      gr.add(`g_pax${i}`, x, GAME.STAND_Z, 'taxi');
      gr.link(`g_pax${i}`, `t_${x}`);
    });
    GATE_SLOTS.cargo.forEach((x, i) => {
      gr.add(`g_cargo${i}`, x, GAME.STAND_Z, 'taxi');
      gr.link(`g_cargo${i}`, `t_${x}`);
    });

    // Service road (vehicles).
    prev = null;
    for (const x of ROAD_XS) {
      const id = gr.add(`r_${x}`, x, GAME.ROAD_Z, 'road');
      if (prev) gr.link(prev, id);
      prev = id;
    }
    // Depot front nodes.
    for (const [key, d] of Object.entries(DEPOTS)) {
      gr.add(`d_${key}`, d.x, -38, 'road');
      gr.link(`d_${key}`, `r_${d.x}`);
    }
    // Gate service approach nodes.
    GATE_SLOTS.pax.forEach((x, i) => {
      gr.add(`s_pax${i}`, x, -26, 'road');
      gr.link(`s_pax${i}`, `r_${x}`);
    });
    GATE_SLOTS.cargo.forEach((x, i) => {
      gr.add(`s_cargo${i}`, x, -26, 'road');
      gr.link(`s_cargo${i}`, `r_${x}`);
    });
  }

  _buildBuildings() {
    const g = this.group;
    // Terminal.
    g.add(box(140, 10, 16, 0x5d6a76, 0, 5, -44));
    g.add(box(144, 1.2, 18, 0x49545f, 0, 10.6, -44));
    // Glass front strip.
    g.add(box(140.4, 3, 0.6, 0x274457, 0, 4, -35.8));
    // Control tower.
    g.add(cyl(1.6, 2.2, 20, 0x707d89, -55, 10, -56));
    g.add(cyl(4, 4, 3.4, 0x2c4a5e, -55, 21.5, -56));
    g.add(cyl(4.4, 4.4, 0.6, 0x9aa6b0, -55, 23.4, -56));

    const termLabel = makeTextPlane('TERMINAL 1', { w: 26, h: 6, size: 56 });
    termLabel.position.set(0, 8.6, -35.6);
    g.add(termLabel);

    // Depots.
    for (const [key, d] of Object.entries(DEPOTS)) {
      g.add(box(11, 6, 9, d.color, d.x, 3, GAME.DEPOT_Z));
      g.add(box(11.6, 0.8, 9.6, 0x39424b, d.x, 6.5, GAME.DEPOT_Z));
      const lbl = makeTextPlane(d.label, { w: 12, h: 3, size: 40 });
      lbl.position.set(d.x, 4.4, GAME.DEPOT_Z + 4.9);
      g.add(lbl);
      if (key === 'fuel') {
        g.add(cyl(2.4, 2.4, 5, 0xc9d2d9, d.x - 3, 2.5, GAME.DEPOT_Z - 7));
        g.add(cyl(2.4, 2.4, 5, 0xc9d2d9, d.x + 3, 2.5, GAME.DEPOT_Z - 7));
      }
      if (key === 'cargo') {
        g.add(box(3, 2, 3, 0x8a7448, d.x - 8, 1, GAME.DEPOT_Z + 2));
        g.add(box(3, 3, 3, 0x8a7448, d.x - 8, 1.5, GAME.DEPOT_Z - 3));
      }
    }
  }

  _buildTrafficOverlay() {
    // One line per road edge, hidden until the traffic overlay is enabled.
    const seen = new Set();
    for (const n of this.graph.nodes.values()) {
      if (n.kind !== 'road') continue;
      for (const nbId of n.neighbours) {
        const nb = this.graph.node(nbId);
        if (nb.kind !== 'road') continue;
        const key = this.graph.edgeKey(n.id, nbId);
        if (seen.has(key)) continue;
        seen.add(key);
        const geom = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(n.x, 0.5, n.z),
          new THREE.Vector3(nb.x, 0.5, nb.z),
        ]);
        const line = new THREE.Line(geom, new THREE.LineBasicMaterial({ color: 0x22ff66, linewidth: 2 }));
        line.visible = false;
        this.group.add(line);
        this.trafficLines.push({ key, line });
      }
    }
  }

  depotPoint(key) {
    const d = DEPOTS[key];
    return { x: d.x, z: -38, nodeId: `d_${key}` };
  }

  freeSlot(row) {
    const slots = GATE_SLOTS[row];
    for (let i = 0; i < slots.length; i++) {
      if (!this.usedSlots[row].has(i)) return i;
    }
    return -1;
  }

  buildGate(size, row, slotIdx = null) {
    if (slotIdx == null) slotIdx = this.freeSlot(row);
    if (slotIdx < 0 || this.usedSlots[row].has(slotIdx)) return null;
    this.usedSlots[row].add(slotIdx);
    const x = GATE_SLOTS[row][slotIdx];
    const id = row === 'cargo' ? `C${slotIdx + 1}` : `G${slotIdx + 1}`;
    const gate = new Gate(this.scene, id, size, slotIdx, row, x);
    gate.taxiNodeId = `g_${row}${slotIdx}`;
    gate.roadNodeId = `s_${row}${slotIdx}`;
    this.gates.push(gate);
    return gate;
  }

  freeHoldSpot() {
    return this.holdSpots.find((h) => !h.taken) || null;
  }

  updateTrafficOverlay(visible) {
    let max = 1;
    if (visible) {
      for (const t of this.trafficLines) {
        max = Math.max(max, this.graph.edgeUse.get(t.key) || 0);
      }
    }
    for (const t of this.trafficLines) {
      t.line.visible = visible;
      if (!visible) continue;
      const use = (this.graph.edgeUse.get(t.key) || 0) / max;
      // green -> yellow -> red
      const c = new THREE.Color();
      c.setHSL((1 - use) * 0.33, 0.95, 0.5);
      t.line.material.color.copy(c);
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    for (const gate of this.gates) {
      this.scene.remove(gate.group);
    }
  }
}
