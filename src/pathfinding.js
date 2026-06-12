// Node graph + A* pathfinding shared by aircraft (taxi network) and
// ground vehicles (service road network).

import { dist } from './utils.js';

export class Graph {
  constructor() {
    this.nodes = new Map();   // id -> { id, x, z, kind, neighbours: [] }
    this.edgeUse = new Map(); // "a|b" sorted -> traversal count (traffic heatmap)
  }

  add(id, x, z, kind) {
    this.nodes.set(id, { id, x, z, kind, neighbours: [] });
    return id;
  }

  link(a, b) {
    const na = this.nodes.get(a);
    const nb = this.nodes.get(b);
    if (!na || !nb) throw new Error(`graph link missing node ${a} / ${b}`);
    if (!na.neighbours.includes(b)) na.neighbours.push(b);
    if (!nb.neighbours.includes(a)) nb.neighbours.push(a);
  }

  node(id) { return this.nodes.get(id); }

  edgeKey(a, b) { return a < b ? `${a}|${b}` : `${b}|${a}`; }

  recordUse(a, b) {
    const k = this.edgeKey(a, b);
    this.edgeUse.set(k, (this.edgeUse.get(k) || 0) + 1);
  }

  nearest(x, z, kind) {
    let best = null;
    let bestD = Infinity;
    for (const n of this.nodes.values()) {
      if (kind && n.kind !== kind) continue;
      const d = dist(x, z, n.x, n.z);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  // A* over nodes of the given kind. Returns array of nodes (including both
  // endpoints) or null when unreachable.
  path(fromId, toId, kind) {
    const start = this.nodes.get(fromId);
    const goal = this.nodes.get(toId);
    if (!start || !goal) return null;
    if (fromId === toId) return [start];

    const open = new Set([fromId]);
    const came = new Map();
    const g = new Map([[fromId, 0]]);
    const f = new Map([[fromId, dist(start.x, start.z, goal.x, goal.z)]]);

    while (open.size) {
      let current = null;
      let bestF = Infinity;
      for (const id of open) {
        const fv = f.get(id) ?? Infinity;
        if (fv < bestF) { bestF = fv; current = id; }
      }
      if (current === toId) {
        const out = [this.nodes.get(current)];
        while (came.has(current)) {
          current = came.get(current);
          out.unshift(this.nodes.get(current));
        }
        return out;
      }
      open.delete(current);
      const cn = this.nodes.get(current);
      for (const nb of cn.neighbours) {
        const nn = this.nodes.get(nb);
        if (kind && nn.kind !== kind && nb !== toId && nb !== fromId) continue;
        const tentative = (g.get(current) ?? Infinity) + dist(cn.x, cn.z, nn.x, nn.z);
        if (tentative < (g.get(nb) ?? Infinity)) {
          came.set(nb, current);
          g.set(nb, tentative);
          f.set(nb, tentative + dist(nn.x, nn.z, goal.x, goal.z));
          open.add(nb);
        }
      }
    }
    return null;
  }

  // Convenience: path between the nearest nodes to two world positions.
  routePoints(fromX, fromZ, toX, toZ, kind) {
    const a = this.nearest(fromX, fromZ, kind);
    const b = this.nearest(toX, toZ, kind);
    if (!a || !b) return [{ x: toX, z: toZ }];
    const nodes = this.path(a.id, b.id, kind) || [a, b];
    for (let i = 0; i < nodes.length - 1; i++) this.recordUse(nodes[i].id, nodes[i + 1].id);
    return nodes.map((n) => ({ x: n.x, z: n.z, id: n.id }));
  }
}
