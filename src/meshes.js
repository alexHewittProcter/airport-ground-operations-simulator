// Procedural geometry builders for aircraft, vehicles and buildings.
// Geometries and materials are cached and shared between entities.

import * as THREE from 'three';

const geoCache = new Map();
const matCache = new Map();

export function mat(color, opts = {}) {
  const key = `${color}|${opts.flat ? 1 : 0}|${opts.emissive || 0}`;
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshLambertMaterial({
      color,
      emissive: opts.emissive || 0x000000,
    }));
  }
  return matCache.get(key);
}

function geo(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}

export function box(w, h, d, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo(`box|${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d)), mat(color));
  m.position.set(x, y, z);
  return m;
}

export function cyl(rTop, rBot, h, color, x = 0, y = 0, z = 0, seg = 12) {
  const m = new THREE.Mesh(
    geo(`cyl|${rTop}|${rBot}|${h}|${seg}`, () => new THREE.CylinderGeometry(rTop, rBot, h, seg)),
    mat(color),
  );
  m.position.set(x, y, z);
  return m;
}

// ---------------------------------------------------------------- aircraft

// Forward is +Z (heading angle = atan2(dx, dz)).
export function buildAircraftMesh(type, airlineColor) {
  const { len, rad, wing, tail } = type.body;
  const g = new THREE.Group();

  // Fuselage: cylinder laid along Z.
  const fus = new THREE.Mesh(
    geo(`fus|${len}|${rad}`, () => {
      const c = new THREE.CylinderGeometry(rad, rad * 0.92, len, 14);
      c.rotateX(Math.PI / 2);
      return c;
    }),
    mat(0xe8ecf0),
  );
  fus.position.y = rad + 0.6;
  g.add(fus);

  // Nose cone.
  const nose = new THREE.Mesh(
    geo(`nose|${rad}`, () => {
      const s = new THREE.SphereGeometry(rad, 12, 10);
      s.scale(1, 1, 1.6);
      return s;
    }),
    mat(0xd5dade),
  );
  nose.position.set(0, rad + 0.6, len / 2);
  g.add(nose);

  // Cockpit band.
  const cockpit = box(rad * 1.6, rad * 0.7, rad * 1.2, 0x22303f, 0, rad + 0.95, len / 2 - rad * 0.9);
  g.add(cockpit);

  // Wings.
  const wings = box(wing * 2, 0.28, len * 0.18, 0xcfd6db, 0, rad + 0.45, -len * 0.04);
  g.add(wings);

  // Engines under wings.
  for (const side of [-1, 1]) {
    const eng = new THREE.Mesh(
      geo(`eng|${rad}`, () => {
        const c = new THREE.CylinderGeometry(rad * 0.45, rad * 0.45, rad * 1.9, 10);
        c.rotateX(Math.PI / 2);
        return c;
      }),
      mat(0x95a2ad),
    );
    eng.position.set(side * wing * 0.42, rad * 0.55 + 0.3, len * 0.06);
    g.add(eng);
  }

  // Horizontal stabilizer + tail fin in airline color.
  const hstab = box(wing * 0.8, 0.22, len * 0.12, 0xcfd6db, 0, rad + 0.7, -len / 2 + 0.8);
  g.add(hstab);
  const fin = box(0.3, tail, len * 0.16, airlineColor, 0, rad + tail / 2 + 0.5, -len / 2 + 0.9);
  g.add(fin);

  // Airline stripe.
  const stripe = box(rad * 2.04, 0.3, len * 0.7, airlineColor, 0, rad + 0.25, 0.2);
  g.add(stripe);

  // Landing gear hint.
  g.add(box(0.5, 0.7, 0.5, 0x222a32, 0, 0.35, len * 0.28));
  g.add(box(rad * 1.6, 0.7, 0.6, 0x222a32, 0, 0.35, -len * 0.1));

  return g;
}

// ---------------------------------------------------------------- vehicles

export function buildVehicleMesh(typeKey, color) {
  const g = new THREE.Group();
  const add = (m) => g.add(m);

  const wheels = (w, l) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      add(box(0.35, 0.5, 0.5, 0x14181c, sx * w, 0.25, sz * l));
    }
  };

  switch (typeKey) {
    case 'fuelTruck':
      add(box(1.8, 1.0, 2.2, color, 0, 0.85, -0.9));      // cab
      add(cyl(0.85, 0.85, 3.2, 0xdde3e8, 0, 1.1, 1.2).rotateX(Math.PI / 2)); // tank
      wheels(0.95, 1.6);
      break;
    case 'baggageCart':
      add(box(1.5, 0.9, 1.6, color, 0, 0.8, -1.3));        // tractor
      add(box(1.6, 0.9, 1.7, 0x9aa7b1, 0, 0.75, 0.6));     // cart 1
      add(box(1.6, 0.9, 1.7, 0x9aa7b1, 0, 0.75, 2.5));     // cart 2
      wheels(0.85, 1.8);
      break;
    case 'cateringTruck':
      add(box(1.8, 1.0, 1.6, color, 0, 0.85, -1.5));
      add(box(2.0, 2.0, 3.0, 0xf2f5f7, 0, 1.35, 0.8));     // lift box
      wheels(1.0, 1.7);
      break;
    case 'cleaningVan':
      add(box(1.7, 1.4, 3.6, color, 0, 1.0, 0));
      add(box(1.7, 0.8, 1.2, 0xd7dde2, 0, 1.0, -1.6));
      wheels(0.9, 1.3);
      break;
    case 'maintenanceVan':
      add(box(1.7, 1.5, 3.8, color, 0, 1.05, 0));
      add(box(0.4, 0.4, 0.4, 0xffb300, 0, 1.95, -1.2));    // beacon
      wheels(0.9, 1.4);
      break;
    case 'pushbackTug':
      add(box(2.2, 0.9, 3.4, color, 0, 0.65, 0));
      add(box(1.4, 0.8, 1.2, 0x2c3440, 0, 1.4, -0.8));     // cab
      wheels(1.1, 1.2);
      break;
    case 'cargoLoader':
      add(box(2.2, 1.0, 3.6, color, 0, 0.8, 0));
      add(box(2.0, 0.3, 2.4, 0xb9c2ca, 0, 1.7, 0.4));      // platform
      add(box(0.3, 1.2, 0.3, 0x4d5862, -0.85, 1.1, 1.4));
      add(box(0.3, 1.2, 0.3, 0x4d5862, 0.85, 1.1, 1.4));
      wheels(1.1, 1.5);
      break;
    default:
      add(box(1.8, 1.2, 3.2, color, 0, 0.9, 0));
      wheels(0.9, 1.3);
  }
  return g;
}

// ---------------------------------------------------------------- misc

// Canvas-based text label rendered onto a plane (depot/building signs).
export function makeTextPlane(text, { w = 16, h = 4, fg = '#dfe8f0', bg = 'rgba(10,16,22,0.85)', size = 46 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = fg;
  ctx.font = `bold ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 2;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true }),
  );
  return m;
}

export function ringMesh(radius, color) {
  const m = new THREE.Mesh(
    geo(`ring|${radius}`, () => new THREE.RingGeometry(radius * 0.78, radius, 32)),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}
