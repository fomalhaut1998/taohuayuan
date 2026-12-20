import * as THREE from 'three';
import seasonalFaunaCfg from '../data/seasonal-fauna.json' with { type: 'json' };
import { chainProgramCacheKey } from '../systems/shader-cache-key.js';
import { sampleGroundSurface } from './ground-surface.js';

const TAU = Math.PI * 2;
const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const INK_EYE = '#2D302D';
const X_AXIS = [1, 0, 0];
const Y_AXIS = [0, 1, 0];
const Z_AXIS = [0, 0, 1];
const STILL = { channel: 0, pivot: [0, 0, 0], axis: X_AXIS, amp: 0, offset: 0 };

function joint(channel, pivot, axis, amp = 1, offset = 0) {
  return { channel, pivot, axis, amp, offset };
}

function lcg(seed) {
  let s = (seed >>> 0) || 20261213;
  return function next() {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function angleLerp(a, b, k) {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return a + d * clamp(k, 0, 1);
}

// ============================================================================
// Low-Poly Sculpted Geometry Primitives (Loft / Sweep / Wedge / Ellipsoid)
// ============================================================================

function skin(rings, sides = 8) {
  const vertices = [];
  const indices = [];
  for (const ring of rings) {
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * TAU;
      const q = new THREE.Vector3(Math.cos(a) * ring.rx, Math.sin(a) * ring.ry, 0);
      if (ring.rotation) q.applyQuaternion(ring.rotation);
      q.add(ring.center);
      vertices.push(q.x, q.y, q.z);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j;
      const b = i * sides + ((j + 1) % sides);
      const c = a + sides;
      const d = b + sides;
      indices.push(a, b, c, b, d, c);
    }
  }
  for (const [r, end] of [[0, false], [rings.length - 1, true]]) {
    const n = vertices.length / 3;
    const p = rings[r].center;
    vertices.push(p.x, p.y, p.z);
    for (let j = 0; j < sides; j++) {
      const a = r * sides + j;
      const b = r * sides + ((j + 1) % sides);
      indices.push(n, end ? a : b, end ? b : a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(indices);
  return g;
}

function loft(sections, sides = 7) {
  return skin(
    sections.map(([z, y, rx, ry, x = 0]) => ({
      center: new THREE.Vector3(x, y, z),
      rx,
      ry
    })),
    sides
  );
}

function sweep(points, sides = 5) {
  const centers = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const zVec = new THREE.Vector3(0, 0, 1);
  return skin(
    points.map((p, i) => {
      const dir = centers[Math.min(i + 1, centers.length - 1)]
        .clone()
        .sub(centers[Math.max(i - 1, 0)])
        .normalize();
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      return {
        center: centers[i],
        rx: p[3],
        ry: p[4] ?? p[3],
        rotation: new THREE.Quaternion().setFromUnitVectors(zVec, dir)
      };
    }),
    sides
  );
}

function ellipsoid(center, scale) {
  const g = new THREE.IcosahedronGeometry(1, 0);
  g.scale(scale[0], scale[1], scale[2]);
  g.translate(center[0], center[1], center[2]);
  return g;
}

function wedge(points) {
  const center = new THREE.Vector3();
  const pts = points.map((v) => new THREE.Vector3(v[0], v[1], v[2]));
  for (const v of pts) center.add(v);
  center.multiplyScalar(0.25);
  const positions = [];
  for (const ids of [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]]) {
    let a = pts[ids[0]];
    let b = pts[ids[1]];
    let c = pts[ids[2]];
    if (b.clone().sub(a).cross(c.clone().sub(a)).dot(a.clone().sub(center)) < 0) {
      const tmp = b;
      b = c;
      c = tmp;
    }
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return g;
}

function createModelBuilder(kind, baseY = 0) {
  const parts = [];
  const add = (geo, color, motion = STILL) => parts.push({ geo, color, motion });

  function finish() {
    const pos = [];
    const nor = [];
    const col = [];
    const piv = [];
    const axi = [];
    const mot = [];
    let radius = 0.25;
    const cTmp = new THREE.Color();
    const vTmp = new THREE.Vector3();
    const pTmp = new THREE.Vector3();

    for (const part of parts) {
      const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
      g.computeVertexNormals();
      const pAttr = g.attributes.position;
      const nAttr = g.attributes.normal;
      cTmp.set(part.color);
      const m = part.motion || STILL;
      pTmp.set(m.pivot[0], m.pivot[1] + baseY, m.pivot[2]);
      for (let i = 0; i < pAttr.count; i++) {
        vTmp.fromBufferAttribute(pAttr, i);
        vTmp.y += baseY;
        radius = Math.max(radius, pTmp.length() + vTmp.distanceTo(pTmp));
        pos.push(vTmp.x, vTmp.y, vTmp.z);
        const nx = nAttr.getX(i);
        const ny = nAttr.getY(i);
        const nz = nAttr.getZ(i);
        nor.push(nx, ny, nz);
        const tone = 0.94 + 0.06 * Math.max(0, ny);
        col.push(
          clamp(cTmp.r * tone, 0.12, 1),
          clamp(cTmp.g * tone, 0.12, 1),
          clamp(cTmp.b * tone, 0.12, 1)
        );
        piv.push(pTmp.x, pTmp.y, pTmp.z);
        axi.push(m.axis[0], m.axis[1], m.axis[2]);
        mot.push(m.channel, m.amp, m.offset);
      }
      if (g !== part.geo) g.dispose();
      part.geo.dispose();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('sfPivot', new THREE.Float32BufferAttribute(piv, 3));
    geo.setAttribute('sfAxis', new THREE.Float32BufferAttribute(axi, 3));
    geo.setAttribute('sfMotion', new THREE.Float32BufferAttribute(mot, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius);
    geo.boundingBox = new THREE.Box3(
      new THREE.Vector3(-radius, -radius, -radius),
      new THREE.Vector3(radius, radius, radius)
    );
    geo.userData = { kind, triangles: pos.length / 9, animationRadius: radius };
    return geo;
  }

  return { add, finish };
}

// ============================================================================
// 12 Bespoke Seasonal Animal Models (+Z Forward, Ink-Wash Faceted Low-Poly)
// ============================================================================

function buildSongbird(id, pal, { longTail = false, crest = false, kingfisher = false } = {}) {
  const { add, finish } = createModelBuilder(id, -0.14);
  const head = joint(4, [0, 0.30, 0.10], X_AXIS, 0.25);
  // Sculpted plump body
  add(loft([
    [-0.20, 0.24, 0.03, 0.04],
    [-0.08, 0.27, 0.105, 0.10],
    [0.06, 0.29, 0.11, 0.11],
    [0.16, 0.31, 0.065, 0.07]
  ], 7), pal.body);
  // Warm breast/belly wash
  add(ellipsoid([0, 0.255, 0.065], [0.088, 0.076, 0.105]), pal.belly || pal.body);
  // Head & crown
  add(ellipsoid([0, 0.365, 0.145], [0.082, 0.082, 0.088]), pal.body, head);
  if (crest) {
    add(wedge([[0, 0.42, 0.15], [0, 0.50, 0.07], [-0.032, 0.41, 0.10], [0.032, 0.41, 0.10]]), pal.body, head);
  }
  // Beak (longer dagger bill for kingfisher)
  const beakLen = kingfisher ? 0.39 : 0.29;
  add(sweep([[0, 0.36, 0.21, 0.025], [0, 0.352, beakLen, 0.004]], 4), pal.beak || '#4A4640', head);
  // Tail
  const tailPivot = joint(2, [0, 0.25, -0.16], X_AXIS, 0.22);
  const tailZ = longTail ? -0.58 : (kingfisher ? -0.30 : -0.40);
  add(wedge([[-0.045, 0.25, -0.15], [0.045, 0.25, -0.15], [0, 0.27, tailZ], [0, 0.23, tailZ * 0.88]]), pal.wing || pal.accent || pal.body, tailPivot);
  if (crest && pal.beak) {
    add(wedge([[-0.035, 0.26, tailZ * 0.84], [0.035, 0.26, tailZ * 0.84], [0, 0.272, tailZ - 0.04], [0, 0.242, tailZ * 0.92]]), pal.beak, tailPivot);
  }
  for (const s of [-1, 1]) {
    add(ellipsoid([s * 0.068, 0.382, 0.182], [0.013, 0.014, 0.014]), INK_EYE, head);
    const wing = joint(1, [s * 0.09, 0.30, 0.04], Z_AXIS, s * 0.95);
    add(wedge([
      [s * 0.085, 0.305, 0.09],
      [s * 0.34, 0.29, -0.05],
      [s * 0.27, 0.295, -0.22],
      [s * 0.085, 0.285, -0.13]
    ]), pal.wing || pal.body, wing);
    if (pal.accent) {
      add(wedge([
        [s * 0.14, 0.305, 0.02],
        [s * 0.26, 0.298, -0.04],
        [s * 0.21, 0.30, -0.14],
        [s * 0.12, 0.29, -0.09]
      ]), pal.accent, wing);
    }
    const leg = joint(3, [s * 0.045, 0.21, 0.02], X_AXIS, 0.18, s > 0 ? Math.PI : 0);
    add(sweep([[s * 0.045, 0.22, 0.02, 0.011], [s * 0.045, 0.145, 0.01, 0.008], [s * 0.045, 0.142, 0.068, 0.004]], 4), '#544B42', leg);
  }
  return finish();
}

function buildMandarinDuck(pal) {
  const { add, finish } = createModelBuilder('spring-mandarin-duck', 0);
  // Floating rounded hull torso
  add(loft([
    [-0.32, 0.20, 0.03, 0.045],
    [-0.17, 0.18, 0.17, 0.12],
    [0.05, 0.19, 0.19, 0.14],
    [0.20, 0.22, 0.13, 0.12],
    [0.27, 0.25, 0.055, 0.06]
  ], 7), pal.body);
  add(ellipsoid([0, 0.21, 0.16], [0.14, 0.11, 0.11]), pal.crest || '#7C4552');
  const head = joint(4, [0, 0.26, 0.17], X_AXIS, 0.24);
  add(sweep([[0, 0.25, 0.17, 0.095], [0, 0.39, 0.19, 0.068], [0, 0.45, 0.23, 0.072]], 6), pal.accent || '#467669', head);
  add(ellipsoid([0, 0.46, 0.23], [0.092, 0.09, 0.105]), pal.accent || '#467669', head);
  // Trailing ornamental head plume + pale brow
  add(wedge([[0, 0.51, 0.21], [0, 0.45, 0.05], [-0.045, 0.43, 0.14], [0.045, 0.43, 0.14]]), pal.crest || '#7C4552', head);
  add(loft([[0.30, 0.44, 0.045, 0.024], [0.39, 0.435, 0.058, 0.019], [0.44, 0.432, 0.04, 0.014]], 5), pal.beak || '#C75C46', head);
  for (const s of [-1, 1]) {
    add(ellipsoid([s * 0.072, 0.48, 0.265], [0.014, 0.015, 0.014]), INK_EYE, head);
    add(wedge([[s * 0.055, 0.50, 0.27], [s * 0.088, 0.495, 0.14], [s * 0.075, 0.465, 0.19], [s * 0.045, 0.475, 0.26]]), pal.belly, head);
    // Iconic upright orange sail feathers (鸳鸯帆羽)
    const wing = joint(1, [s * 0.14, 0.25, -0.02], Z_AXIS, s * 0.22);
    add(wedge([
      [s * 0.13, 0.24, 0.05],
      [s * 0.17, 0.46, -0.10],
      [s * 0.11, 0.42, -0.22],
      [s * 0.12, 0.22, -0.18]
    ]), pal.wing, wing);
    add(ellipsoid([s * 0.16, 0.20, -0.04], [0.042, 0.075, 0.18]), pal.belly);
  }
  add(wedge([[-0.06, 0.22, -0.20], [0, 0.34, -0.38], [0.06, 0.22, -0.20], [0, 0.25, -0.15]]), pal.accent);
  return finish();
}

function buildButterfly(pal, slender = false) {
  const { add, finish } = createModelBuilder(slender ? 'summer-damselfly' : 'spring-butterfly', 0);
  if (slender) {
    // Slender jade damselfly needle body + 4 delicate wings
    add(sweep([[0, 0.08, -0.22, 0.010], [0, 0.09, 0.02, 0.017], [0, 0.10, 0.12, 0.024]], 5), pal.body);
    add(ellipsoid([0, 0.105, 0.145], [0.028, 0.022, 0.022]), pal.accent || pal.body);
    for (const s of [-1, 1]) {
      const wF = joint(1, [s * 0.018, 0.10, 0.06], Z_AXIS, s * 0.85, 0);
      const wB = joint(1, [s * 0.018, 0.095, 0.01], Z_AXIS, s * 0.85, 0.7);
      add(wedge([[s * 0.018, 0.102, 0.07], [s * 0.22, 0.125, 0.05], [s * 0.20, 0.118, -0.01], [s * 0.018, 0.098, 0.03]]), pal.wing, wF);
      add(wedge([[s * 0.018, 0.096, 0.01], [s * 0.19, 0.112, -0.04], [s * 0.16, 0.106, -0.09], [s * 0.018, 0.092, -0.03]]), pal.wingLow || pal.wing, wB);
    }
  } else {
    // Sculpted blossom butterfly with paired forewings & hindwings
    add(sweep([[0, 0.08, -0.09, 0.012], [0, 0.09, 0.02, 0.018], [0, 0.095, 0.09, 0.016]], 5), pal.body);
    for (const s of [-1, 1]) {
      const wing = joint(1, [s * 0.014, 0.095, 0.02], Z_AXIS, s * 1.15);
      add(wedge([[s * 0.014, 0.098, 0.06], [s * 0.20, 0.135, 0.12], [s * 0.18, 0.115, -0.02], [s * 0.014, 0.092, -0.01]]), pal.wing, wing);
      add(wedge([[s * 0.014, 0.094, 0.0], [s * 0.15, 0.105, -0.03], [s * 0.11, 0.096, -0.13], [s * 0.014, 0.088, -0.08]]), pal.wingLow || pal.wing, wing);
      add(ellipsoid([s * 0.105, 0.115, 0.04], [0.026, 0.008, 0.026]), pal.accent || pal.wing, wing);
    }
  }
  return finish();
}

function buildFrog(pal) {
  const { add, finish } = createModelBuilder('summer-frog', 0);
  // Crouched amphibious back & pale vocal throat
  add(loft([
    [-0.14, 0.08, 0.04, 0.04],
    [-0.04, 0.11, 0.115, 0.08],
    [0.08, 0.13, 0.105, 0.075],
    [0.16, 0.115, 0.065, 0.05]
  ], 7), pal.body);
  add(ellipsoid([0, 0.075, 0.045], [0.095, 0.055, 0.105]), pal.belly);
  const head = joint(4, [0, 0.11, 0.10], X_AXIS, 0.15);
  for (const s of [-1, 1]) {
    // Bulging frog eyes
    add(ellipsoid([s * 0.062, 0.175, 0.115], [0.030, 0.030, 0.030]), pal.accent || pal.body, head);
    add(ellipsoid([s * 0.068, 0.180, 0.135], [0.015, 0.015, 0.015]), INK_EYE, head);
    // Forelegs
    add(sweep([[s * 0.085, 0.10, 0.09, 0.022], [s * 0.105, 0.04, 0.12, 0.016], [s * 0.11, 0.015, 0.16, 0.012]], 4), pal.body);
    // Folded springy hind legs (animate kick during hop via channel 3)
    const hind = joint(3, [s * 0.09, 0.09, -0.07], X_AXIS, 0.72, 0);
    add(sweep([
      [s * 0.09, 0.095, -0.07, 0.038],
      [s * 0.145, 0.075, -0.02, 0.028],
      [s * 0.12, 0.025, -0.12, 0.022],
      [s * 0.14, 0.014, -0.02, 0.016]
    ], 5), pal.wing || pal.body, hind);
  }
  return finish();
}

function buildPheasant(pal) {
  const { add, finish } = createModelBuilder('autumn-pheasant', 0);
  // Game-bird sculpted body
  add(loft([
    [-0.28, 0.33, 0.045, 0.065],
    [-0.14, 0.34, 0.15, 0.145],
    [0.06, 0.35, 0.16, 0.155],
    [0.20, 0.39, 0.095, 0.11]
  ], 7), pal.body);
  // White neck collar & iridescent bronze-green head/neck
  const head = joint(4, [0, 0.38, 0.14], X_AXIS, 0.35);
  add(sweep([[0, 0.39, 0.14, 0.085], [0, 0.49, 0.21, 0.068]], 6), pal.collar || '#F0EADB', head);
  add(sweep([[0, 0.48, 0.21, 0.065], [0, 0.59, 0.24, 0.056]], 6), pal.neck || '#3A644F', head);
  add(ellipsoid([0, 0.61, 0.26], [0.072, 0.076, 0.082]), pal.neck || '#3A644F', head);
  add(sweep([[0, 0.60, 0.32, 0.028], [0, 0.585, 0.41, 0.004]], 4), '#D4A54C', head);
  // Iconic sweeping long pheasant tail
  const tail = joint(2, [0, 0.34, -0.24], X_AXIS, 0.18);
  add(wedge([
    [-0.055, 0.35, -0.22],
    [0.055, 0.35, -0.22],
    [0, 0.44, -0.96],
    [0, 0.36, -0.82]
  ]), pal.tail || pal.wing, tail);
  for (const s of [-1, 1]) {
    add(ellipsoid([s * 0.062, 0.615, 0.282], [0.022, 0.020, 0.024]), pal.cheek || '#C84B3A', head);
    add(ellipsoid([s * 0.070, 0.625, 0.292], [0.011, 0.012, 0.012]), INK_EYE, head);
    const wing = joint(1, [s * 0.135, 0.36, 0.02], Z_AXIS, s * 0.65);
    add(ellipsoid([s * 0.145, 0.35, -0.02], [0.045, 0.105, 0.19]), pal.wing, wing);
    const leg = joint(3, [s * 0.07, 0.22, 0.02], X_AXIS, 0.34, s > 0 ? Math.PI : 0);
    add(sweep([[s * 0.07, 0.24, 0.02, 0.022], [s * 0.07, 0.05, 0.01, 0.015], [s * 0.07, 0.02, 0.08, 0.009]], 4), '#7D6A54', leg);
  }
  return finish();
}

function buildSquirrel(pal) {
  const { add, finish } = createModelBuilder('autumn-squirrel', 0);
  // Arched nimble squirrel torso
  add(loft([
    [-0.18, 0.16, 0.05, 0.065],
    [-0.08, 0.18, 0.095, 0.105],
    [0.06, 0.20, 0.085, 0.095],
    [0.16, 0.23, 0.06, 0.065]
  ], 7), pal.body);
  add(ellipsoid([0, 0.175, 0.04], [0.072, 0.075, 0.09]), pal.belly);
  const head = joint(4, [0, 0.23, 0.14], X_AXIS, 0.22);
  add(ellipsoid([0, 0.285, 0.19], [0.068, 0.068, 0.082]), pal.body, head);
  add(ellipsoid([0, 0.275, 0.26], [0.032, 0.026, 0.032]), pal.belly, head);
  add(ellipsoid([0, 0.282, 0.288], [0.014, 0.012, 0.012]), INK_EYE, head);
  // Iconic lush S-curved bushy tail curving up over back
  const tail = joint(2, [0, 0.18, -0.15], X_AXIS, 0.30);
  add(sweep([
    [0, 0.18, -0.15, 0.042],
    [0, 0.27, -0.25, 0.075],
    [0, 0.42, -0.24, 0.088],
    [0, 0.50, -0.14, 0.068],
    [0, 0.47, -0.06, 0.032]
  ], 6), pal.tail || pal.body, tail);
  for (const s of [-1, 1]) {
    add(wedge([[s * 0.035, 0.33, 0.17], [s * 0.068, 0.39, 0.16], [s * 0.062, 0.33, 0.21], [s * 0.032, 0.335, 0.19]]), pal.body, head);
    add(ellipsoid([s * 0.056, 0.302, 0.225], [0.012, 0.014, 0.012]), INK_EYE, head);
    for (const t of [-1, 1]) {
      const z = t > 0 ? 0.11 : -0.11;
      const leg = joint(3, [s * 0.065, 0.14, z], X_AXIS, 0.48, t > 0 ? 0 : Math.PI);
      add(sweep([[s * 0.065, 0.15, z, 0.032], [s * 0.065, 0.04, z + (t > 0 ? 0.03 : -0.02), 0.020]], 5), pal.body, leg);
    }
  }
  return finish();
}

function buildHare(pal) {
  const { add, finish } = createModelBuilder('winter-hare', 0);
  // Plump rounded haunches & tucked chest
  add(loft([
    [-0.24, 0.20, 0.065, 0.08],
    [-0.12, 0.23, 0.145, 0.145],
    [0.06, 0.24, 0.12, 0.125],
    [0.19, 0.27, 0.08, 0.09]
  ], 7), pal.body);
  add(ellipsoid([0, 0.19, -0.06], [0.13, 0.10, 0.15]), pal.belly || pal.body);
  // Fluffy cotton bobtail
  const tail = joint(2, [0, 0.20, -0.23], X_AXIS, 0.25);
  add(ellipsoid([0, 0.22, -0.26], [0.055, 0.062, 0.062]), pal.body, tail);
  // Alert head & tall ink-tipped ears
  const head = joint(4, [0, 0.28, 0.17], X_AXIS, 0.24);
  add(ellipsoid([0, 0.34, 0.23], [0.088, 0.086, 0.105]), pal.body, head);
  add(ellipsoid([0, 0.325, 0.33], [0.024, 0.018, 0.018]), pal.nose || '#D8A4A0', head);
  for (const s of [-1, 1]) {
    add(ellipsoid([s * 0.074, 0.362, 0.272], [0.015, 0.016, 0.015]), INK_EYE, head);
    // Tall upright hare ears with ink tips
    const ear = joint(2, [s * 0.042, 0.40, 0.19], Z_AXIS, s * 0.14);
    add(sweep([
      [s * 0.042, 0.40, 0.19, 0.026, 0.018],
      [s * 0.068, 0.54, 0.15, 0.030, 0.016],
      [s * 0.082, 0.62, 0.13, 0.018, 0.012]
    ], 5), pal.body, ear);
    add(sweep([
      [s * 0.078, 0.59, 0.135, 0.021, 0.013],
      [s * 0.086, 0.66, 0.12, 0.008, 0.006]
    ], 5), pal.accent || '#46433F', ear);
    // Forelegs & long hopping hind legs
    const fLeg = joint(3, [s * 0.075, 0.19, 0.14], X_AXIS, 0.42, 0);
    add(sweep([[s * 0.075, 0.20, 0.14, 0.030], [s * 0.075, 0.04, 0.17, 0.022]], 5), pal.body, fLeg);
    const hLeg = joint(3, [s * 0.105, 0.19, -0.14], X_AXIS, 0.56, Math.PI);
    add(sweep([[s * 0.105, 0.20, -0.14, 0.052], [s * 0.115, 0.07, -0.17, 0.034], [s * 0.11, 0.032, -0.05, 0.024]], 5), pal.belly || pal.body, hLeg);
  }
  return finish();
}

function buildFox(pal) {
  const { add, finish } = createModelBuilder('winter-fox', 0);
  // Lithe slender fox torso
  add(loft([
    [-0.36, 0.43, 0.055, 0.075],
    [-0.22, 0.44, 0.125, 0.135],
    [0.0, 0.45, 0.115, 0.125],
    [0.20, 0.45, 0.135, 0.15],
    [0.32, 0.48, 0.08, 0.10]
  ], 7), pal.body);
  // Cream chest bib
  add(ellipsoid([0, 0.41, 0.24], [0.095, 0.105, 0.11]), pal.belly);
  // Pointed fox head & muzzle
  const head = joint(4, [0, 0.48, 0.28], X_AXIS, 0.28);
  add(sweep([[0, 0.47, 0.27, 0.085], [0, 0.57, 0.36, 0.078]], 6), pal.body, head);
  add(loft([[0.32, 0.58, 0.095, 0.085], [0.43, 0.57, 0.105, 0.085], [0.54, 0.55, 0.062, 0.052], [0.64, 0.54, 0.028, 0.024]], 6), pal.body, head);
  add(loft([[0.46, 0.53, 0.072, 0.038], [0.58, 0.525, 0.044, 0.024], [0.63, 0.53, 0.022, 0.016]], 5), pal.belly, head);
  add(ellipsoid([0, 0.542, 0.65], [0.022, 0.018, 0.018]), INK_EYE, head);
  // Generous bushy white-tipped tail
  const tail = joint(2, [0, 0.44, -0.34], Y_AXIS, 0.36);
  add(sweep([
    [0, 0.44, -0.34, 0.048],
    [0, 0.42, -0.52, 0.095],
    [0, 0.38, -0.72, 0.105],
    [0, 0.36, -0.84, 0.078]
  ], 6), pal.body, tail);
  add(sweep([
    [0, 0.37, -0.80, 0.084],
    [0, 0.35, -0.96, 0.052],
    [0, 0.345, -1.04, 0.016]
  ], 6), pal.tailTip || pal.belly, tail);
  for (const s of [-1, 1]) {
    // Tall pointed triangular fox ears with ink tips
    add(wedge([[s * 0.045, 0.63, 0.34], [s * 0.125, 0.63, 0.36], [s * 0.105, 0.78, 0.33], [s * 0.072, 0.64, 0.41]]), pal.body, head);
    add(wedge([[s * 0.068, 0.70, 0.345], [s * 0.115, 0.70, 0.352], [s * 0.105, 0.785, 0.33], [s * 0.088, 0.71, 0.375]]), pal.accent, head);
    add(ellipsoid([s * 0.076, 0.59, 0.468], [0.013, 0.014, 0.014]), INK_EYE, head);
    // Slender fox legs with dark stockings
    for (const t of [-1, 1]) {
      const z = t > 0 ? 0.21 : -0.23;
      const leg = joint(3, [s * 0.095, 0.40, z], X_AXIS, 0.42, s * t > 0 ? Math.PI : 0);
      add(sweep([[s * 0.095, 0.41, z, 0.048], [s * 0.10, 0.22, z - (t < 0 ? 0.05 : 0), 0.032]], 5), pal.body, leg);
      add(sweep([[s * 0.10, 0.22, z - (t < 0 ? 0.05 : 0), 0.031], [s * 0.10, 0.045, z + 0.01, 0.022]], 5), pal.accent, leg);
    }
  }
  return finish();
}

function buildSpeciesGeometry(sp) {
  switch (sp.id) {
    case 'spring-oriole':
      return buildSongbird(sp.id, sp.palette, { longTail: false });
    case 'spring-mandarin-duck':
      return buildMandarinDuck(sp.palette);
    case 'spring-butterfly':
      return buildButterfly(sp.palette, false);
    case 'summer-kingfisher':
      return buildSongbird(sp.id, sp.palette, { kingfisher: true });
    case 'summer-frog':
      return buildFrog(sp.palette);
    case 'summer-damselfly':
      return buildButterfly(sp.palette, true);
    case 'autumn-pheasant':
      return buildPheasant(sp.palette);
    case 'autumn-squirrel':
      return buildSquirrel(sp.palette);
    case 'autumn-waxwing':
      return buildSongbird(sp.id, sp.palette, { crest: true });
    case 'winter-hare':
      return buildHare(sp.palette);
    case 'winter-fox':
      return buildFox(sp.palette);
    case 'winter-magpie':
      return buildSongbird(sp.id, sp.palette, { longTail: true });
    default:
      return buildSongbird(sp.id, sp.palette);
  }
}

// ============================================================================
// Shared Articulated Lambert Material (Zero PBR, Chained Cache Key)
// ============================================================================

function createSeasonalFaunaMaterial() {
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true
  });
  mat.name = 'seasonal-fauna-lambert';
  chainProgramCacheKey(mat, 'seasonal-fauna-v1');
  mat.onBeforeCompile = (shader) => {
    const decl = /* glsl */`
attribute vec3 sfPivot;
attribute vec3 sfAxis;
attribute vec3 sfMotion;
attribute vec4 sfState;
float sfAngle() {
  float ch = sfMotion.x;
  float ph = sfState.x;
  float gait = sfState.y;
  float react = sfState.z;
  float flapBoost = sfState.w;
  float ang = 0.0;
  if (ch > 0.5 && ch < 1.5) {
    ang = sin(ph * 2.2 + sfMotion.z) * (0.14 + 0.85 * flapBoost + 0.45 * react);
  } else if (ch > 1.5 && ch < 2.5) {
    ang = sin(ph * 1.1 + sfMotion.z) * (0.18 + 0.35 * gait + 0.45 * react);
  } else if (ch > 2.5 && ch < 3.5) {
    ang = sin(ph + sfMotion.z) * gait;
  } else if (ch > 3.5) {
    ang = sin(ph * 0.75 + sfMotion.z) * (0.12 + 0.32 * react);
  }
  return ang * sfMotion.y;
}
vec3 sfRot(vec3 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return v * c + cross(sfAxis, v) * s + sfAxis * dot(sfAxis, v) * (1.0 - c);
}
`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + decl)
      .replace(
        '#include <beginnormal_vertex>',
        'float sfJointA = sfAngle();\n#include <beginnormal_vertex>\nobjectNormal = sfRot(objectNormal, sfJointA);'
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed = sfPivot + sfRot(transformed - sfPivot, sfJointA);'
      );
  };
  return mat;
}

// ============================================================================
// Obstacle & Safe Ground Helper
// ============================================================================

function boxHit(x, z, b, pad) {
  if (!b || b.disabled || !(b.hw > 0 && b.hd > 0)) return false;
  const c = Math.cos(b.rot || 0);
  const s = Math.sin(b.rot || 0);
  const dx = x - b.x;
  const dz = z - b.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return Math.abs(lx) < b.hw + pad && Math.abs(lz) < b.hd + pad;
}

function isDryClear(x, z, field, pond, waterLevel, blockers, pad = 0.55) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const half = (field?.half ?? 380) - 4;
  if (Math.abs(x) > half || Math.abs(z) > half) return false;
  const y = sampleGroundSurface(field, x, z);
  if (!Number.isFinite(y) || y < waterLevel + 0.08) return false;
  if (pond && Number.isFinite(pond.waterY)) {
    const r = (pond.waterRadius ?? pond.radius ?? 9.2) + 0.65;
    if (Math.hypot(x - pond.x, z - pond.z) < r && y < pond.waterY + 0.08) return false;
  }
  if (field?.slope && field.slope(x, z) > 0.72) return false;
  for (let i = 0; i < blockers.length; i++) {
    if (boxHit(x, z, blockers[i], pad)) return false;
  }
  return true;
}

function nudgeToClear(hx, hz, field, pond, waterLevel, blockers) {
  if (isDryClear(hx, hz, field, pond, waterLevel, blockers, 0.55)) return [hx, hz];
  for (let r = 1.2; r <= 7.5; r += 1.3) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU;
      const cx = hx + Math.cos(a) * r;
      const cz = hz + Math.sin(a) * r;
      if (isDryClear(cx, cz, field, pond, waterLevel, blockers, 0.55)) return [cx, cz];
    }
  }
  return [hx, hz];
}

// ============================================================================
// Factory: createSeasonalFauna
// ============================================================================

export function createSeasonalFauna(options = {}) {
  const {
    world = {},
    field = null,
    sound = null,
    blockers = [],
    config = seasonalFaunaCfg
  } = options;

  const group = new THREE.Group();
  group.name = 'seasonal-fauna';
  const interiorGroup = new THREE.Group();
  interiorGroup.name = 'seasonal-fauna-interior';
  const exteriorGroup = new THREE.Group();
  exteriorGroup.name = 'seasonal-fauna-exterior';
  group.add(interiorGroup, exteriorGroup);

  const pond = world?.terrain?.pond || { x: 68, z: -152, radius: 13, waterRadius: 9.2, waterY: 0.85 };
  const waterLevel = Number.isFinite(world?.terrain?.waterLevel) ? world.terrain.waterLevel : -1.2;
  const rand = lcg(config?.seed ?? 20261213);

  const sharedMat = createSeasonalFaunaMaterial();
  const ownedGeos = [];
  const batches = [];
  const allActors = [];
  const seasonGroups = {
    spring: { interior: new THREE.Group(), exterior: new THREE.Group(), batches: [], actors: [] },
    summer: { interior: new THREE.Group(), exterior: new THREE.Group(), batches: [], actors: [] },
    autumn: { interior: new THREE.Group(), exterior: new THREE.Group(), batches: [], actors: [] },
    winter: { interior: new THREE.Group(), exterior: new THREE.Group(), batches: [], actors: [] }
  };

  for (const s of SEASONS) {
    seasonGroups[s].interior.name = `seasonal-fauna-${s}-int`;
    seasonGroups[s].exterior.name = `seasonal-fauna-${s}-ext`;
    seasonGroups[s].interior.visible = s === 'spring';
    seasonGroups[s].exterior.visible = s === 'spring';
    interiorGroup.add(seasonGroups[s].interior);
    exteriorGroup.add(seasonGroups[s].exterior);
  }

  const dummy = new THREE.Object3D();
  let currentSeason = 'spring';
  let simTime = 0;
  let disposed = false;

  const isGroundKind = (loc) => loc === 'ground_hop' || loc === 'ground_trot' || loc === 'ground_strut' || loc === 'hop_shore';

  for (const seasonId of SEASONS) {
    const seasonSpec = config?.seasons?.[seasonId];
    if (!seasonSpec || !Array.isArray(seasonSpec.species)) continue;
    for (const sp of seasonSpec.species) {
      const homes = Array.isArray(sp.homes) ? sp.homes : [];
      if (!homes.length) continue;
      const baseGeo = buildSpeciesGeometry(sp);
      ownedGeos.push(baseGeo);

      for (const zone of ['interior', 'exterior']) {
        const zoneHomes = homes.filter((h) => (h.zone || 'interior') === zone);
        if (!zoneHomes.length) continue;
        // Clone shared geometry per zone mesh so each InstancedMesh owns its sfState attribute cleanly
        const geo = zone === 'interior' ? baseGeo : baseGeo.clone();
        if (zone !== 'interior') ownedGeos.push(geo);
        const stateAttr = new THREE.InstancedBufferAttribute(new Float32Array(zoneHomes.length * 4), 4);
        stateAttr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('sfState', stateAttr);

        const mesh = new THREE.InstancedMesh(geo, sharedMat, zoneHomes.length);
        mesh.name = `seasonal-fauna-${sp.id}-${zone}`;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = true;
        seasonGroups[seasonId][zone].add(mesh);

        const batch = {
          season: seasonId,
          zone,
          speciesId: sp.id,
          mesh,
          stateAttr,
          actors: [],
          dirtyBounds: true
        };
        batches.push(batch);
        seasonGroups[seasonId].batches.push(batch);

        for (let i = 0; i < zoneHomes.length; i++) {
          const h = zoneHomes[i];
          let hx = h.x;
          let hz = h.z;
          if (isGroundKind(sp.locomotion) && field) {
            const safe = nudgeToClear(hx, hz, field, pond, waterLevel, blockers);
            hx = safe[0];
            hz = safe[1];
          }
          const gy = field ? sampleGroundSurface(field, hx, hz) : 0;
          const altMin = sp.altitude?.[0] ?? 1.5;
          const altMax = sp.altitude?.[1] ?? 3.2;
          const radMin = sp.orbitRadius?.[0] ?? 2.5;
          const radMax = sp.orbitRadius?.[1] ?? 5.0;
          const isSwim = sp.locomotion === 'swim_pair';
          const startY = isSwim
            ? (pond.waterY - 0.06)
            : (isGroundKind(sp.locomotion) ? gy : gy + altMin + rand() * (altMax - altMin));

          const actor = {
            key: `sf:${sp.id}:${zone}:${i}`,
            season: seasonId,
            zone,
            speciesId: sp.id,
            name: sp.name,
            locomotion: sp.locomotion,
            sound: sp.sound || null,
            lines: sp.lines || [],
            scale: (sp.scale ?? 1) * (0.94 + rand() * 0.12),
            height: sp.height ?? 0.4,
            mesh,
            stateAttr,
            index: i,
            homeX: hx,
            homeZ: hz,
            x: hx,
            y: startY,
            z: hz,
            tx: hx,
            tz: hz,
            yaw: rand() * TAU,
            targetYaw: 0,
            pitch: 0,
            bank: 0,
            phase: rand() * TAU,
            speed: (sp.speed ?? 1.2) * (0.88 + rand() * 0.24),
            orbitR: radMin + rand() * (radMax - radMin),
            orbitAlt: altMin + rand() * (altMax - altMin),
            pairRole: h.pairRole ?? 0,
            timer: 0.6 + rand() * 2.8,
            mode: isGroundKind(sp.locomotion) ? 'idle' : 'cruise',
            hopProgress: 0,
            hopDur: 0.55,
            hopStartX: hx,
            hopStartZ: hz,
            hopHeight: sp.locomotion === 'hop_shore' ? 0.42 : 0.34,
            reactT: 0,
            gait: 0,
            flapBoost: isGroundKind(sp.locomotion) || isSwim ? 0 : 1,
            soundCool: 3.5 + rand() * 6.5,
            lineCursor: 0
          };
          actor.targetYaw = actor.yaw;
          batch.actors.push(actor);
          seasonGroups[seasonId].actors.push(actor);
          allActors.push(actor);
          writeActorMatrix(actor, 0);
        }
        mesh.instanceMatrix.needsUpdate = true;
        stateAttr.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
    }
  }

  function writeActorMatrix(a, bobY) {
    dummy.position.set(a.x, a.y + bobY, a.z);
    dummy.rotation.set(a.pitch, a.yaw, a.bank);
    dummy.scale.setScalar(a.scale);
    dummy.updateMatrix();
    a.mesh.setMatrixAt(a.index, dummy.matrix);
    a.stateAttr.setXYZW(a.index, a.phase, a.gait, clamp(a.reactT, 0, 1), a.flapBoost);
  }

  function pickGroundTarget(a) {
    const tries = 8;
    for (let k = 0; k < tries; k++) {
      const ang = rand() * TAU;
      const dist = (0.35 + rand() * 0.65) * a.orbitR;
      const nx = a.homeX + Math.cos(ang) * dist;
      const nz = a.homeZ + Math.sin(ang) * dist;
      if (isDryClear(nx, nz, field, pond, waterLevel, blockers, 0.52)) {
        a.tx = nx;
        a.tz = nz;
        return true;
      }
    }
    a.tx = a.homeX;
    a.tz = a.homeZ;
    return false;
  }

  function updateActor(a, dt, px, pz, rain, snow, isNight) {
    const prevX = a.x;
    const prevZ = a.z;
    const prevY = a.y;
    const distP = Number.isFinite(px) && Number.isFinite(pz) ? Math.hypot(px - a.x, pz - a.z) : 99;
    if (a.reactT > 0) a.reactT = Math.max(0, a.reactT - dt * 0.72);

    let bobY = 0;
    const loc = a.locomotion;

    if (loc === 'fly_perch' || loc === 'skim_hover') {
      const weatherCalm = rain > 0.35 || isNight;
      const speedMul = weatherCalm ? 0.35 : (a.reactT > 0 ? 1.55 : 1.0);
      const t = simTime * (0.42 + (a.index % 3) * 0.08) * speedMul + a.phase * 0.6;
      const rx = a.orbitR;
      const rz = a.orbitR * (loc === 'skim_hover' ? 0.76 : 0.85);
      const nx = a.homeX + Math.cos(t) * rx;
      const nz = a.homeZ + Math.sin(t * (loc === 'skim_hover' ? 2.0 : 1.0)) * rz * (loc === 'skim_hover' ? 0.65 : 1.0);
      const dx = nx - a.x;
      const dz = nz - a.z;
      const baseH = loc === 'skim_hover' && Math.hypot(nx - pond.x, nz - pond.z) < pond.radius + 2
        ? pond.waterY
        : (field ? sampleGroundSurface(field, nx, nz) : 0);
      const waveY = Math.sin(simTime * (loc === 'skim_hover' ? 2.4 : 1.7) + a.phase) * (loc === 'skim_hover' ? 0.42 : 0.55);
      const boostY = a.reactT > 0 ? a.reactT * 0.95 : 0;
      const ny = baseH + a.orbitAlt + waveY + boostY;
      a.x = nx;
      a.z = nz;
      a.y = ny;
      if (dx * dx + dz * dz > 1e-6) {
        a.targetYaw = Math.atan2(dx, dz);
        a.yaw = angleLerp(a.yaw, a.targetYaw, dt * 6.5);
      }
      a.pitch = clamp((prevY - ny) * 1.4, -0.32, 0.32);
      a.bank = clamp(Math.sin(t * 2.0) * 0.28, -0.35, 0.35);
      a.gait = 0.2;
      a.flapBoost = weatherCalm ? 0.45 : (loc === 'skim_hover' ? 1.15 : 0.95);
      a.phase += dt * (loc === 'skim_hover' ? 7.8 : 6.4);
    } else if (loc === 'flutter') {
      const hiddenRain = rain > 0.38 || isNight;
      const t = simTime * (0.72 + (a.index % 4) * 0.11) + a.phase;
      const r = a.orbitR * (hiddenRain ? 0.25 : 1.0);
      const nx = a.homeX + Math.cos(t) * r + Math.sin(t * 2.3) * 0.42;
      const nz = a.homeZ + Math.sin(t * 1.35) * r * 0.82;
      const gy = field ? sampleGroundSurface(field, nx, nz) : 0;
      const baseH = Math.hypot(nx - pond.x, nz - pond.z) < pond.waterRadius + 0.5 ? Math.max(gy, pond.waterY) : gy;
      const alt = hiddenRain ? 0.32 : (a.orbitAlt + Math.sin(simTime * 3.1 + a.phase) * 0.28 + a.reactT * 0.55);
      const dx = nx - a.x;
      const dz = nz - a.z;
      a.x = nx;
      a.z = nz;
      a.y = baseH + alt;
      if (dx * dx + dz * dz > 1e-6) {
        a.targetYaw = Math.atan2(dx, dz);
        a.yaw = angleLerp(a.yaw, a.targetYaw, dt * 8.0);
      }
      a.pitch = Math.sin(simTime * 3.4 + a.phase) * 0.12;
      a.bank = Math.cos(t * 2.2) * 0.18;
      a.gait = 0;
      a.flapBoost = hiddenRain ? 0.22 : 1.15;
      a.phase += dt * (hiddenRain ? 3.0 : 9.5);
    } else if (loc === 'swim_pair') {
      // Paired mandarin ducks glide gracefully around the pond keeping close together
      const pairIdx = Math.floor(a.index / 2);
      const t = simTime * (0.22 + pairIdx * 0.05) + pairIdx * 2.6;
      const baseR = 3.2 + pairIdx * 2.1;
      const leadX = pond.x + Math.cos(t) * baseR;
      const leadZ = pond.z + Math.sin(t * 0.85) * (baseR * 0.86);
      const dirX = -Math.sin(t) * baseR;
      const dirZ = Math.cos(t * 0.85) * 0.85 * (baseR * 0.86);
      const dLen = Math.hypot(dirX, dirZ) || 1;
      const ux = dirX / dLen;
      const uz = dirZ / dLen;
      const offsetBack = a.pairRole === 1 ? -0.68 : 0;
      const offsetSide = a.pairRole === 1 ? 0.52 : -0.22;
      let nx = leadX + ux * offsetBack - uz * offsetSide;
      let nz = leadZ + uz * offsetBack + ux * offsetSide;
      // Keep cleanly inside pond water radius
      const fromC = Math.hypot(nx - pond.x, nz - pond.z);
      const maxPondR = Math.max(2.5, (pond.waterRadius ?? 9.2) - 1.45);
      if (fromC > maxPondR) {
        nx = pond.x + ((nx - pond.x) / fromC) * maxPondR;
        nz = pond.z + ((nz - pond.z) / fromC) * maxPondR;
      }
      a.x = nx;
      a.z = nz;
      a.y = pond.waterY - 0.065;
      a.targetYaw = Math.atan2(ux, uz);
      a.yaw = angleLerp(a.yaw, a.targetYaw, dt * 4.0);
      a.pitch = a.reactT > 0 ? -0.14 * a.reactT : 0;
      a.bank = Math.sin(simTime * 1.9 + a.phase) * 0.045;
      bobY = Math.sin(simTime * 2.2 + a.phase) * 0.014;
      a.gait = 0.55;
      a.flapBoost = a.reactT > 0 ? 0.65 : 0.05;
      a.phase += dt * 3.4;
    } else if (loc === 'hop_shore' || loc === 'ground_hop') {
      if (a.mode === 'hop') {
        a.hopProgress += dt / Math.max(0.2, a.hopDur);
        const u = clamp(a.hopProgress, 0, 1);
        a.x = a.hopStartX + (a.tx - a.hopStartX) * u;
        a.z = a.hopStartZ + (a.tz - a.hopStartZ) * u;
        const gy = field ? sampleGroundSurface(field, a.x, a.z) : 0;
        a.y = gy;
        bobY = Math.sin(u * Math.PI) * a.hopHeight;
        a.pitch = Math.cos(u * Math.PI) * (loc === 'hop_shore' ? -0.35 : -0.18);
        a.gait = 1.0;
        a.phase += dt * 11.5;
        if (u >= 1) {
          a.mode = 'idle';
          a.timer = (loc === 'hop_shore' ? 1.8 : 1.1) + rand() * (loc === 'hop_shore' ? 3.2 : 2.4);
          a.pitch = 0;
          a.gait = 0;
        }
      } else {
        a.timer -= dt;
        // Startle hop if player gets very close
        const startled = distP < 2.6 && a.timer > 0.15;
        if (a.timer <= 0 || startled) {
          if (startled && distP > 0.05) {
            const awayX = (a.x - px) / distP;
            const awayZ = (a.z - pz) / distP;
            const hopDist = loc === 'hop_shore' ? 1.05 : 1.65;
            const candX = a.x + awayX * hopDist;
            const candZ = a.z + awayZ * hopDist;
            if (isDryClear(candX, candZ, field, pond, waterLevel, blockers, 0.45)) {
              a.tx = candX;
              a.tz = candZ;
            } else {
              pickGroundTarget(a);
            }
            a.reactT = 1.0;
          } else {
            pickGroundTarget(a);
            // Limit single hop stride to a crisp realistic bound
            const dx = a.tx - a.x;
            const dz = a.tz - a.z;
            const d = Math.hypot(dx, dz);
            const maxStep = loc === 'hop_shore' ? 0.95 : 1.75;
            if (d > maxStep) {
              a.tx = a.x + (dx / d) * maxStep;
              a.tz = a.z + (dz / d) * maxStep;
            }
          }
          a.hopStartX = a.x;
          a.hopStartZ = a.z;
          a.hopProgress = 0;
          a.hopDur = loc === 'hop_shore' ? 0.46 : 0.56;
          a.targetYaw = Math.atan2(a.tx - a.x, a.tz - a.z);
          a.mode = 'hop';
        } else {
          // Curious glance when player is nearby
          if (distP < 5.5 && distP > 0.1) {
            a.targetYaw = Math.atan2(px - a.x, pz - a.z);
          }
          a.gait = 0;
          a.pitch *= Math.max(0, 1 - dt * 8);
          a.phase += dt * 1.9;
        }
        a.yaw = angleLerp(a.yaw, a.targetYaw, dt * 7.2);
      }
      a.flapBoost = 0;
    } else {
      // ground_strut (pheasant) & ground_trot (red fox)
      if (a.mode === 'walk') {
        const dx = a.tx - a.x;
        const dz = a.tz - a.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.32) {
          a.mode = 'idle';
          a.timer = 1.6 + rand() * 3.2;
          a.gait = 0;
        } else {
          const step = Math.min(d, a.speed * (a.reactT > 0 ? 1.45 : 1.0) * dt);
          const nx = a.x + (dx / d) * step;
          const nz = a.z + (dz / d) * step;
          if (isDryClear(nx, nz, field, pond, waterLevel, blockers, 0.5)) {
            a.x = nx;
            a.z = nz;
            a.y = field ? sampleGroundSurface(field, nx, nz) : 0;
            a.targetYaw = Math.atan2(dx, dz);
            a.gait = Math.min(1, a.gait + dt * 6);
            bobY = Math.abs(Math.sin(a.phase)) * 0.028;
            a.phase += dt * (loc === 'ground_trot' ? 9.2 : 7.6);
          } else {
            a.mode = 'idle';
            a.timer = 0.8 + rand() * 1.4;
            a.gait = 0;
          }
        }
      } else {
        a.timer -= dt;
        if (distP < 3.4 && distP > 0.1 && a.timer > 0.25) {
          // Graceful cautious trot away from player
          const awayX = (a.x - px) / distP;
          const awayZ = (a.z - pz) / distP;
          const candX = a.x + awayX * 3.4;
          const candZ = a.z + awayZ * 3.4;
          if (isDryClear(candX, candZ, field, pond, waterLevel, blockers, 0.55)) {
            a.tx = candX;
            a.tz = candZ;
            a.mode = 'walk';
            a.reactT = 0.9;
          } else if (pickGroundTarget(a)) {
            a.mode = 'walk';
          }
        } else if (a.timer <= 0) {
          if (pickGroundTarget(a)) a.mode = 'walk';
          else a.timer = 1.4;
        } else {
          if (distP < 7.5 && distP > 0.1) {
            a.targetYaw = Math.atan2(px - a.x, pz - a.z);
          }
          a.gait = Math.max(0, a.gait - dt * 5);
          a.phase += dt * 1.8;
        }
      }
      a.yaw = angleLerp(a.yaw, a.targetYaw, dt * 5.2);
      a.pitch = loc === 'ground_strut' && a.mode === 'idle'
        ? Math.max(0, Math.sin(a.phase * 1.3)) * 0.18
        : 0;
      a.flapBoost = loc === 'ground_strut' && a.reactT > 0.2 ? 0.75 : 0;
    }

    // Sparse spatial wildlife calls only when active, awake and near player
    if (a.sound && sound && !isNight && distP < 22) {
      a.soundCool -= dt;
      if (a.soundCool <= 0) {
        const fn = sound[a.sound];
        if (typeof fn === 'function') {
          try { fn(a.x, a.z); } catch (_) {}
        }
        a.soundCool = 5.5 + rand() * 8.5;
      }
    }

    writeActorMatrix(a, bobY);
    return (
      Math.abs(a.x - prevX) > 1e-4 ||
      Math.abs(a.z - prevZ) > 1e-4 ||
      Math.abs(a.y - prevY) > 1e-4
    );
  }

  function setPhenology(seasonId) {
    const next = SEASONS.includes(seasonId) ? seasonId : 'spring';
    if (next === currentSeason) return currentSeason;
    currentSeason = next;
    for (const s of SEASONS) {
      const on = s === currentSeason;
      seasonGroups[s].interior.visible = on;
      seasonGroups[s].exterior.visible = on;
    }
    return currentSeason;
  }

  function update(dt, elapsed, px, pz, sky = null) {
    if (disposed || !Number.isFinite(dt) || dt <= 0) return;
    const step = Math.min(dt, 0.05);
    simTime += step;
    const rain = Number(sky?.rainIntensity ?? 0);
    const snow = Number(sky?.snowIntensity ?? 0);
    const isNight = sky?.timeId === 'night';

    const activeBatches = seasonGroups[currentSeason].batches;
    for (let b = 0; b < activeBatches.length; b++) {
      const batch = activeBatches[b];
      if (!batch.mesh.parent || !batch.mesh.parent.visible) continue;
      if (batch.zone === 'interior' && interiorGroup.visible === false) continue;
      if (batch.zone === 'exterior' && exteriorGroup.visible === false) continue;
      let moved = false;
      const list = batch.actors;
      for (let i = 0; i < list.length; i++) {
        if (updateActor(list[i], step, px, pz, rain, snow, isNight)) moved = true;
      }
      batch.mesh.instanceMatrix.needsUpdate = true;
      batch.stateAttr.needsUpdate = true;
      if (moved || batch.dirtyBounds) {
        batch.mesh.computeBoundingSphere();
        batch.dirtyBounds = false;
      }
    }
  }

  // Live discovery targets (inactive seasons return NaN coords so discoveryScore safely ignores them)
  const targets = allActors.map((a) => ({
    id: a.speciesId,
    x: a.x,
    y: a.y + a.height,
    z: a.z,
    range: a.locomotion === 'fly_perch' || a.locomotion === 'skim_hover' ? 11.5 : 8.5,
    resolve: () => {
      if (disposed || a.season !== currentSeason) return { x: NaN, y: NaN, z: NaN };
      if (a.zone === 'interior' && interiorGroup.visible === false) return { x: NaN, y: NaN, z: NaN };
      if (a.zone === 'exterior' && exteriorGroup.visible === false) return { x: NaN, y: NaN, z: NaN };
      return { x: a.x, y: a.y + a.height, z: a.z };
    }
  }));

  function getActiveActors() {
    return seasonGroups[currentSeason]?.actors || [];
  }

  function react(actorKey, px, pz) {
    const list = seasonGroups[currentSeason]?.actors || [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.key !== actorKey) continue;
      a.reactT = 1.0;
      if (Number.isFinite(px) && Number.isFinite(pz)) {
        a.targetYaw = Math.atan2(px - a.x, pz - a.z);
      }
      const line = a.lines.length ? a.lines[a.lineCursor % a.lines.length] : `${a.name}轻灵回望。`;
      a.lineCursor += 1;
      if (a.sound && sound && typeof sound[a.sound] === 'function') {
        try { sound[a.sound](a.x, a.z); } catch (_) {}
      }
      return {
        key: a.key,
        speciesId: a.speciesId,
        season: a.season,
        name: a.name,
        line,
        sound: a.sound
      };
    }
    return null;
  }

  function getStats() {
    const activeBatches = seasonGroups[currentSeason].batches;
    let activeDrawCalls = 0;
    let activeTriangles = 0;
    let activeCount = 0;
    const activeSpecies = [];
    for (const b of activeBatches) {
      activeDrawCalls += 1;
      activeCount += b.actors.length;
      activeTriangles += (b.mesh.geometry.userData?.triangles || 0) * b.actors.length;
      if (!activeSpecies.includes(b.speciesId)) activeSpecies.push(b.speciesId);
    }
    return {
      enabled: true,
      season: currentSeason,
      totalActors: allActors.length,
      activeCount,
      activeDrawCalls,
      activeTriangles: Math.round(activeTriangles),
      activeSpecies,
      speciesBySeason: Object.fromEntries(
        SEASONS.map((s) => [s, [...new Set(seasonGroups[s].actors.map((a) => a.speciesId))]])
      )
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const b of batches) {
      b.mesh.geometry?.dispose?.();
    }
    for (const g of ownedGeos) g.dispose?.();
    sharedMat.dispose?.();
    group.removeFromParent?.();
  }

  return {
    group,
    interiorGroup,
    exteriorGroup,
    targets,
    getActiveActors,
    setPhenology,
    update,
    react,
    getStats,
    dispose
  };
}
