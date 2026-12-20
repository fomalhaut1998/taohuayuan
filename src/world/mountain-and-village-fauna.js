import * as THREE from 'three';
import mvFaunaCfg from '../data/mountain-and-village-fauna.json' with { type: 'json' };
import { chainProgramCacheKey } from '../systems/shader-cache-key.js';
import { sampleGroundSurface } from './ground-surface.js';

const TAU = Math.PI * 2;
const INK_EYE = '#2D302D';
const X_AXIS = [1, 0, 0];
const Y_AXIS = [0, 1, 0];
const Z_AXIS = [0, 0, 1];
const STILL = { channel: 0, pivot: [0, 0, 0], axis: X_AXIS, amp: 0, offset: 0 };

function joint(channel, pivot, axis, amp = 1, offset = 0) {
  return { channel, pivot, axis, amp, offset };
}

function lcg(seed) {
  let s = (seed >>> 0) || 20261215;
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
// Low-Poly Faceted Geometry Primitives (Non-PBR Song-Yuan Ink-Wash Craft)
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
      // Enforce non-black ink luminance floor (>= 0.14 linear-sRGB floor)
      const lum = cTmp.r * 0.2126 + cTmp.g * 0.7152 + cTmp.b * 0.0722;
      if (lum < 0.14) {
        const lift = 0.14 - lum;
        cTmp.setRGB(clamp(cTmp.r + lift, 0, 1), clamp(cTmp.g + lift, 0, 1), clamp(cTmp.b + lift, 0, 1));
      }

      const pivot = part.motion?.pivot || [0, 0, 0];
      const axis = part.motion?.axis || X_AXIS;
      const aLen = Math.hypot(axis[0], axis[1], axis[2]) || 1;
      const ax = axis[0] / aLen;
      const ay = axis[1] / aLen;
      const az = axis[2] / aLen;
      const channel = part.motion?.channel || 0;
      const amp = part.motion?.amp || 0;
      const offset = part.motion?.offset || 0;

      for (let i = 0; i < pAttr.count; i++) {
        vTmp.fromBufferAttribute(pAttr, i);
        vTmp.y -= baseY;
        pos.push(vTmp.x, vTmp.y, vTmp.z);
        nor.push(nAttr.getX(i), nAttr.getY(i), nAttr.getZ(i));
        // Subtle vertical ink shading across facets
        const shade = clamp(0.92 + vTmp.y * 0.14, 0.84, 1.08);
        col.push(
          clamp(cTmp.r * shade, 0.12, 1),
          clamp(cTmp.g * shade, 0.12, 1),
          clamp(cTmp.b * shade, 0.12, 1)
        );
        pTmp.set(pivot[0], pivot[1] - baseY, pivot[2]);
        piv.push(pTmp.x, pTmp.y, pTmp.z);
        axi.push(ax, ay, az);
        mot.push(channel, amp, offset);
        const r = Math.hypot(vTmp.x, vTmp.y, vTmp.z);
        if (r > radius) radius = r;
      }
      g.dispose();
      if (g !== part.geo) part.geo.dispose();
    }

    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    out.setAttribute('aPivot', new THREE.Float32BufferAttribute(piv, 3));
    out.setAttribute('aAxis', new THREE.Float32BufferAttribute(axi, 3));
    out.setAttribute('aMotion', new THREE.Float32BufferAttribute(mot, 3));
    out.computeBoundingSphere();
    out.userData.kind = kind;
    out.userData.radius = radius;
    return out;
  }

  return { add, finish };
}

// ============================================================================
// 6 Distinct Low-Poly Sculpted Silhouettes (Cat + 5 Mountain Wildlife Species)
// ============================================================================

function buildCatGeometry() {
  const b = createModelBuilder('village-cat', 0);
  // Graceful slender torso (z = -0.26 rump -> +0.24 chest), base coat bright warm ivory-buff so instance color tints cleanly
  b.add(loft([
    [-0.26, 0.25, 0.055, 0.055],
    [-0.17, 0.27, 0.095, 0.092],
    [-0.02, 0.275, 0.092, 0.092],
    [0.14, 0.285, 0.094, 0.096],
    [0.24, 0.305, 0.072, 0.076]
  ], 7), '#EDE4D6');
  // Soft cream chest & belly patch
  b.add(ellipsoid([0, 0.25, 0.14], [0.068, 0.075, 0.095]), '#F6F2EA');

  // Articulated neck + cat head + pointed triangular ears + tiny nose + ink eyes (channel 1: gentle head turn/nod)
  const headM = joint(1, [0, 0.32, 0.21], X_AXIS, 0.22);
  b.add(sweep([[0, 0.30, 0.20, 0.055], [0, 0.38, 0.25, 0.052]], 6), '#EDE4D6', headM);
  b.add(ellipsoid([0, 0.415, 0.275], [0.088, 0.080, 0.086]), '#EFE6D8', headM);
  // Muzzle & soft pink-ochre nose
  b.add(ellipsoid([0, 0.392, 0.342], [0.044, 0.032, 0.036]), '#F7F3EC', headM);
  b.add(ellipsoid([0, 0.402, 0.372], [0.014, 0.010, 0.010]), '#D88D82', headM);
  // Pointed triangular ears with inner warm tint
  for (const s of [-1, 1]) {
    b.add(wedge([
      [s * 0.028, 0.468, 0.265],
      [s * 0.078, 0.452, 0.255],
      [s * 0.058, 0.468, 0.305],
      [s * 0.064, 0.545, 0.272]
    ]), '#DFD1BC', headM);
    b.add(ellipsoid([s * 0.046, 0.425, 0.336], [0.015, 0.016, 0.014]), INK_EYE, headM);
  }

  // Four slender paws & legs (channel 2: walking stride)
  const legs = [
    [-0.055, 0.16, 0.0],
    [0.055, 0.16, Math.PI],
    [-0.058, -0.17, Math.PI],
    [0.058, -0.17, 0.0]
  ];
  for (const [lx, lz, off] of legs) {
    const legM = joint(2, [lx, 0.24, lz], X_AXIS, 0.32, off);
    b.add(sweep([[lx, 0.24, lz, 0.034], [lx, 0.11, lz + 0.008, 0.026], [lx, 0.02, lz + 0.018, 0.028]], 5), '#E8DFCF', legM);
    b.add(ellipsoid([lx, 0.02, lz + 0.032], [0.028, 0.020, 0.036]), '#F7F3EB', legM);
  }

  // Signature curved upright tail (channel 3: expressive tail sway!)
  const tailM = joint(3, [0, 0.29, -0.24], Z_AXIS, 0.34);
  b.add(sweep([
    [0, 0.29, -0.24, 0.028],
    [0, 0.38, -0.32, 0.025],
    [0, 0.51, -0.35, 0.022],
    [0, 0.59, -0.30, 0.019]
  ], 5), '#E2D4BF', tailM);

  return b.finish();
}

function buildSikaDeerGeometry() {
  const b = createModelBuilder('mountain-sika-deer', 0);
  // Graceful sika deer torso
  b.add(loft([
    [-0.62, 0.88, 0.15, 0.18],
    [-0.36, 0.92, 0.24, 0.27],
    [0.05, 0.91, 0.23, 0.26],
    [0.44, 0.94, 0.23, 0.28],
    [0.64, 0.98, 0.16, 0.19]
  ], 8), '#D6B086');
  // Pale cream belly & iconic white sika rump patch + bobtail
  b.add(ellipsoid([0, 0.78, 0.02], [0.18, 0.13, 0.42]), '#EFE6D5');
  b.add(ellipsoid([0, 0.90, -0.60], [0.13, 0.15, 0.09]), '#F4EFE4');
  // Subtle dappled light plum-blossom spots along flanks
  for (const s of [-1, 1]) {
    for (const [sz, sy] of [[-0.24, 1.04], [-0.04, 1.06], [0.16, 1.05], [-0.14, 0.97], [0.08, 0.98]]) {
      b.add(ellipsoid([s * 0.215, sy, sz], [0.026, 0.028, 0.036]), '#F2E7D2');
    }
  }

  // Long slender neck + sculpted head + ears + branching antlers (channel 1: grazing dip & alert lift)
  const neckM = joint(1, [0, 0.96, 0.54], X_AXIS, 0.44);
  b.add(sweep([
    [0, 0.94, 0.50, 0.13, 0.15],
    [0, 1.24, 0.66, 0.095, 0.11],
    [0, 1.50, 0.76, 0.082, 0.09]
  ], 6), '#D2AB80', neckM);
  b.add(loft([
    [0.70, 1.54, 0.095, 0.095],
    [0.86, 1.53, 0.085, 0.082],
    [1.04, 1.49, 0.048, 0.046]
  ], 6), '#D8B48A', neckM);
  b.add(ellipsoid([0, 1.49, 1.06], [0.036, 0.028, 0.026]), '#4A433C', neckM);
  for (const s of [-1, 1]) {
    b.add(ellipsoid([s * 0.072, 1.555, 0.87], [0.020, 0.022, 0.020]), INK_EYE, neckM);
    // Tall alert deer ears
    b.add(wedge([
      [s * 0.06, 1.60, 0.74],
      [s * 0.12, 1.59, 0.70],
      [s * 0.09, 1.61, 0.78],
      [s * 0.19, 1.74, 0.72]
    ]), '#C9A177', neckM);
    // Graceful forked antlers
    b.add(sweep([
      [s * 0.05, 1.62, 0.79, 0.018],
      [s * 0.13, 1.82, 0.76, 0.015],
      [s * 0.21, 1.98, 0.82, 0.010]
    ], 5), '#B8A890', neckM);
    b.add(sweep([
      [s * 0.11, 1.77, 0.77, 0.013],
      [s * 0.16, 1.89, 0.90, 0.009]
    ], 4), '#C6B79F', neckM);
  }

  // Four slender hooves & legs (channel 2: walking stride)
  const legs = [
    [-0.14, 0.42, 0.0],
    [0.14, 0.42, Math.PI],
    [-0.15, -0.44, Math.PI],
    [0.15, -0.44, 0.0]
  ];
  for (const [lx, lz, off] of legs) {
    const legM = joint(2, [lx, 0.84, lz], X_AXIS, 0.34, off);
    b.add(sweep([
      [lx, 0.86, lz, 0.068],
      [lx, 0.46, lz - 0.02, 0.044],
      [lx, 0.06, lz + 0.01, 0.036]
    ], 5), '#CAA37A', legM);
    b.add(ellipsoid([lx, 0.03, lz + 0.02], [0.038, 0.032, 0.045]), '#4B453E', legM);
  }

  // Tail flick (channel 3)
  const tailM = joint(3, [0, 0.94, -0.62], Z_AXIS, 0.25);
  b.add(sweep([[0, 0.94, -0.62, 0.042], [0, 0.85, -0.71, 0.028]], 5), '#EFE8DA', tailM);

  return b.finish();
}

function buildMacaqueGeometry() {
  const b = createModelBuilder('mountain-macaque', 0);
  // Agile hunched mountain macaque torso
  b.add(loft([
    [-0.22, 0.30, 0.095, 0.105],
    [-0.08, 0.35, 0.125, 0.135],
    [0.10, 0.40, 0.132, 0.135],
    [0.24, 0.43, 0.095, 0.10]
  ], 7), '#C6A37D');
  // Lighter chest fur
  b.add(ellipsoid([0, 0.38, 0.16], [0.095, 0.10, 0.095]), '#DFC8A6');

  // Round inquisitive head + warm pale face mask + ears (channel 1: curious head glance)
  const headM = joint(1, [0, 0.46, 0.22], Y_AXIS, 0.35);
  b.add(ellipsoid([0, 0.52, 0.26], [0.108, 0.104, 0.106]), '#C4A07A', headM);
  b.add(ellipsoid([0, 0.505, 0.338], [0.072, 0.068, 0.052]), '#E3BA9E', headM);
  b.add(ellipsoid([0, 0.482, 0.376], [0.042, 0.032, 0.032]), '#DBA98C', headM);
  for (const s of [-1, 1]) {
    b.add(ellipsoid([s * 0.105, 0.525, 0.255], [0.024, 0.034, 0.020]), '#D8AE90', headM);
    b.add(ellipsoid([s * 0.036, 0.528, 0.372], [0.014, 0.015, 0.014]), INK_EYE, headM);
  }

  // Nimble limbs (channel 2: bounding/scrambling stride)
  const limbs = [
    [-0.10, 0.19, 0.38, 0.0],
    [0.10, 0.19, 0.38, Math.PI],
    [-0.10, -0.17, 0.30, Math.PI],
    [0.10, -0.17, 0.30, 0.0]
  ];
  for (const [lx, lz, topY, off] of limbs) {
    const legM = joint(2, [lx, topY, lz], X_AXIS, 0.42, off);
    b.add(sweep([[lx, topY, lz, 0.044], [lx, topY * 0.48, lz + 0.03, 0.034], [lx, 0.03, lz + 0.02, 0.032]], 5), '#B8946E', legM);
    b.add(ellipsoid([lx, 0.025, lz + 0.045], [0.034, 0.022, 0.048]), '#CFA688', legM);
  }

  // Long expressive S-curved macaque tail (channel 3: playful curl/sway)
  const tailM = joint(3, [0, 0.33, -0.22], Z_AXIS, 0.36);
  b.add(sweep([
    [0, 0.33, -0.22, 0.030],
    [0, 0.44, -0.35, 0.026],
    [0, 0.56, -0.45, 0.022],
    [0, 0.62, -0.56, 0.018],
    [0, 0.56, -0.64, 0.015]
  ], 5), '#B89570', tailM);

  return b.finish();
}

function buildHawkGeometry() {
  const b = createModelBuilder('mountain-hawk', 0);
  // Aerodynamic raptor torso
  b.add(loft([
    [-0.42, 0.0, 0.06, 0.045],
    [-0.16, 0.02, 0.12, 0.095],
    [0.14, 0.03, 0.135, 0.105],
    [0.36, 0.04, 0.088, 0.075],
    [0.48, 0.045, 0.055, 0.050]
  ], 7), '#9E876C');
  // Pale mottled chest underbody
  b.add(ellipsoid([0, -0.02, 0.10], [0.105, 0.068, 0.22]), '#E2D4BE');
  // Hooked raptor beak & eyes
  b.add(wedge([
    [-0.025, 0.045, 0.49],
    [0.025, 0.045, 0.49],
    [0, 0.085, 0.49],
    [0, 0.018, 0.61]
  ]), '#D8B256');
  for (const s of [-1, 1]) {
    b.add(ellipsoid([s * 0.048, 0.065, 0.44], [0.014, 0.015, 0.014]), INK_EYE);
  }

  // Broad sweeping wings (channel 0: majestic slow flaps & gliding)
  for (const s of [-1, 1]) {
    const wingM = joint(0, [s * 0.11, 0.04, 0.10], Z_AXIS, s * 0.48);
    // Inner broad wing
    b.add(wedge([
      [s * 0.10, 0.045, 0.24],
      [s * 0.10, 0.025, -0.10],
      [s * 0.68, 0.065, 0.16],
      [s * 0.64, 0.040, -0.14]
    ]), '#8B745B', wingM);
    // Outer feathered wingtip primaries (slotted silhouette)
    b.add(wedge([
      [s * 0.66, 0.065, 0.16],
      [s * 0.62, 0.040, -0.14],
      [s * 1.18, 0.110, 0.02],
      [s * 1.06, 0.080, -0.16]
    ]), '#5C5044', wingM);
  }

  // Fanned rufous tail
  b.add(wedge([
    [-0.08, 0.01, -0.36],
    [0.08, 0.01, -0.36],
    [-0.26, 0.025, -0.74],
    [0.26, 0.025, -0.74]
  ]), '#AA7750');

  return b.finish();
}

function buildPartridgeGeometry() {
  const b = createModelBuilder('mountain-partridge', 0);
  // Plump bamboo partridge body
  b.add(loft([
    [-0.20, 0.20, 0.065, 0.055],
    [-0.08, 0.21, 0.125, 0.115],
    [0.08, 0.22, 0.128, 0.118],
    [0.20, 0.25, 0.085, 0.082]
  ], 7), '#B58D6B');
  // Warm pale ochre throat & chest
  b.add(ellipsoid([0, 0.22, 0.13], [0.092, 0.082, 0.090]), '#E4CFB0');

  // Head & pecking motion (channel 1)
  const headM = joint(1, [0, 0.27, 0.18], X_AXIS, 0.36);
  b.add(ellipsoid([0, 0.34, 0.22], [0.062, 0.060, 0.068]), '#AE815F', headM);
  b.add(wedge([
    [-0.016, 0.33, 0.28],
    [0.016, 0.33, 0.28],
    [0, 0.36, 0.28],
    [0, 0.332, 0.345]
  ]), '#C9A258', headM);
  for (const s of [-1, 1]) {
    b.add(ellipsoid([s * 0.048, 0.352, 0.248], [0.012, 0.013, 0.012]), INK_EYE, headM);
  }

  // Folded wings that flutter on hop (channel 0)
  for (const s of [-1, 1]) {
    const wingM = joint(0, [s * 0.10, 0.24, 0.02], Z_AXIS, s * 0.62);
    b.add(ellipsoid([s * 0.115, 0.225, -0.02], [0.036, 0.082, 0.145]), '#8F6A4E', wingM);
  }

  // Short cocked chestnut tail
  b.add(wedge([
    [-0.05, 0.21, -0.18],
    [0.05, 0.21, -0.18],
    [0, 0.26, -0.18],
    [0, 0.28, -0.34]
  ]), '#7E5E47');

  // Brisk scurrying legs (channel 2)
  for (const [lx, off] of [[-0.048, 0], [0.048, Math.PI]]) {
    const legM = joint(2, [lx, 0.13, 0.0], X_AXIS, 0.38, off);
    b.add(sweep([[lx, 0.14, 0.0, 0.018], [lx, 0.02, 0.01, 0.014]], 4), '#C49A5E', legM);
  }

  return b.finish();
}

function buildCraneGeometry() {
  const b = createModelBuilder('mountain-crane', 0);
  // Snow-white stately crane body
  b.add(loft([
    [-0.36, 0.86, 0.085, 0.078],
    [-0.14, 0.89, 0.175, 0.155],
    [0.14, 0.92, 0.182, 0.162],
    [0.34, 0.98, 0.115, 0.110]
  ], 8), '#EFECE4');

  // Ink-slate trailing wingtips / bustle (classic Chinese ink-wash crane accent)
  for (const s of [-1, 1]) {
    const wingM = joint(0, [s * 0.14, 0.94, 0.02], Z_AXIS, s * 0.42);
    b.add(ellipsoid([s * 0.15, 0.90, -0.04], [0.048, 0.11, 0.25]), '#E5E2D9', wingM);
    b.add(wedge([
      [s * 0.07, 0.90, -0.22],
      [s * 0.15, 0.86, -0.22],
      [s * 0.09, 0.94, -0.30],
      [s * 0.05, 0.78, -0.48]
    ]), '#464C50', wingM);
  }

  // Graceful S-curved slender neck + ink stripe + cinnabar crown + long beak (channel 1: bowing/drinking)
  const neckM = joint(1, [0, 0.98, 0.30], X_AXIS, 0.52);
  b.add(sweep([
    [0, 0.98, 0.30, 0.064],
    [0, 1.24, 0.36, 0.046],
    [0, 1.48, 0.32, 0.040],
    [0, 1.64, 0.38, 0.044]
  ], 6), '#4A5054', neckM);
  b.add(ellipsoid([0, 1.66, 0.42], [0.058, 0.056, 0.072]), '#F0EDE6', neckM);
  // Iconic red-crowned crane cinnabar crest
  b.add(ellipsoid([0, 1.715, 0.425], [0.038, 0.020, 0.046]), '#C45344', neckM);
  // Slender olive-ochre bill
  b.add(wedge([
    [-0.018, 1.645, 0.48],
    [0.018, 1.645, 0.48],
    [0, 1.678, 0.48],
    [0, 1.635, 0.70]
  ]), '#B9A46B', neckM);
  for (const s of [-1, 1]) {
    b.add(ellipsoid([s * 0.046, 1.668, 0.452], [0.012, 0.013, 0.012]), INK_EYE, neckM);
  }

  // Tall slender wading legs (channel 2: slow measured steps)
  for (const [lx, off] of [[-0.075, 0], [0.075, Math.PI]]) {
    const legM = joint(2, [lx, 0.80, -0.02], X_AXIS, 0.28, off);
    b.add(sweep([
      [lx, 0.82, -0.02, 0.028],
      [lx, 0.44, -0.05, 0.020],
      [lx, 0.02, -0.01, 0.018]
    ], 5), '#4A5054', legM);
  }

  return b.finish();
}

function buildGeometryForMode(mode) {
  switch (mode) {
    case 'cat': return buildCatGeometry();
    case 'deer': return buildSikaDeerGeometry();
    case 'macaque': return buildMacaqueGeometry();
    case 'hawk': return buildHawkGeometry();
    case 'partridge': return buildPartridgeGeometry();
    case 'crane': return buildCraneGeometry();
    default: return buildCatGeometry();
  }
}

// ============================================================================
// Non-PBR Ink-Wash Material with GPU Joint Articulation (chainProgramCacheKey)
// ============================================================================

function makeAnimatedFaunaMaterial() {
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aPivot;
attribute vec3 aAxis;
attribute vec3 aMotion;
attribute vec4 aAnimState;
vec3 mvRotAxis(vec3 v, vec3 axis, float ang) {
  float c = cos(ang);
  float s = sin(ang);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
float mvAng = 0.0;
if (aMotion.y != 0.0) {
  int mvCh = int(aMotion.x + 0.5);
  float mvVal = (mvCh == 0) ? aAnimState.x : (mvCh == 1) ? aAnimState.y : (mvCh == 2) ? aAnimState.z : aAnimState.w;
  mvAng = sin(mvVal + aMotion.z) * aMotion.y;
  if (mvCh == 0 && aAnimState.x > 100.0) {
    mvAng = (aAnimState.x - 200.0) * aMotion.y;
  }
  objectNormal = mvRotAxis(objectNormal, aAxis, mvAng);
}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
if (aMotion.y != 0.0) {
  transformed = aPivot + mvRotAxis(transformed - aPivot, aAxis, mvAng);
}`
      );
  };
  chainProgramCacheKey(mat, 'mv-fauna-v1');
  return mat;
}

// ============================================================================
// Obstacle Deflection Helper (Keep Spawns & Patrols Strictly Clear of Colliders)
// ============================================================================

function signedBoxGap(x, z, b) {
  const c = Math.cos(b.rot || 0);
  const s = Math.sin(b.rot || 0);
  const dx = x - b.x;
  const dz = z - b.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const qx = Math.abs(lx) - (b.hw || 0);
  const qz = Math.abs(lz) - (b.hd || 0);
  return Math.hypot(Math.max(0, qx), Math.max(0, qz)) + Math.min(Math.max(qx, qz), 0);
}

function findClearSpot(x, z, blockers, pond, margin = 0.85) {
  const isClear = (cx, cz) => {
    if (pond && Math.hypot(cx - pond.x, cz - pond.z) < (pond.waterRadius ?? 9.2) + 1.0) return false;
    if (Array.isArray(blockers)) {
      for (let i = 0; i < blockers.length; i++) {
        const b = blockers[i];
        if (!b || b.disabled || !(b.hw > 0 && b.hd > 0)) continue;
        if (Math.abs(cx - b.x) > b.hw + b.hd + margin + 1 || Math.abs(cz - b.z) > b.hw + b.hd + margin + 1) continue;
        if (signedBoxGap(cx, cz, b) < margin) return false;
      }
    }
    return true;
  };
  if (isClear(x, z)) return [x, z];
  for (let rad = 0.8; rad <= 7.2; rad += 0.8) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU;
      const cx = x + Math.cos(a) * rad;
      const cz = z + Math.sin(a) * rad;
      if (isClear(cx, cz)) return [cx, cz];
    }
  }
  return [x, z];
}

// ============================================================================
// Main Factory: Village Cats + Mountain Wildlife
// ============================================================================

export function createMountainAndVillageFauna(options = {}) {
  const {
    world = {},
    field,
    sound = null,
    blockers = [],
    config = mvFaunaCfg
  } = options;

  const group = new THREE.Group();
  group.name = 'mountain-and-village-fauna';

  if (!config?.enabled || !field?.sample) {
    return {
      group,
      count: 0,
      catCount: 0,
      mountainCount: 0,
      species: [],
      targets: [],
      update() {},
      react() { return false; },
      getNearestInteractable() { return null; },
      interactAt() { return null; },
      setPhenology() {},
      getStats: () => ({ enabled: false, totalCount: 0, catCount: 0, mountainCount: 0, speciesCount: 0 }),
      dispose() {}
    };
  }

  const rng = lcg(config.seed);
  const pond = world.terrain?.pond || null;
  const speciesList = [];
  const allActors = [];
  const materials = [];
  const geometries = [];

  // Zero-allocation reusable transform scratchpads
  const dummyObj = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const tmpAnchor = { x: 0, y: 0, z: 0 };
  let activePhenology = 'spring';

  for (const spec of config.species || []) {
    const spots = Array.isArray(spec.spots) ? spec.spots : [];
    if (!spots.length) continue;

    const geo = buildGeometryForMode(spec.mode);
    const mat = makeAnimatedFaunaMaterial();
    geometries.push(geo);
    materials.push(mat);

    const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
    mesh.name = `mv-fauna-${spec.id}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;

    const animArr = new Float32Array(spots.length * 4);
    const animAttr = new THREE.InstancedBufferAttribute(animArr, 4);
    animAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAnimState', animAttr);

    const actors = [];
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      const isAerial = spec.mode === 'hawk';
      const clearHome = isAerial
        ? [sp.x, sp.z]
        : findClearSpot(sp.x, sp.z, blockers, pond, spec.mode === 'deer' ? 1.1 : 0.72);
      const clearShelter = (spec.mode === 'cat' && Number.isFinite(sp.shelterX) && Number.isFinite(sp.shelterZ))
        ? findClearSpot(sp.shelterX, sp.shelterZ, blockers, pond, 0.55)
        : clearHome;

      const gx = clearHome[0];
      const gz = clearHome[1];
      const baseGroundY = sampleGroundSurface(field, gx, gz);
      const gy = isAerial ? baseGroundY + (sp.alt || spec.altMin || 18) : baseGroundY;
      const startYaw = rng() * TAU;

      const actor = {
        speciesId: spec.id,
        speciesName: spec.name,
        habitat: spec.habitat || 'mountain',
        mode: spec.mode,
        index: i,
        label: sp.label || spec.name,
        homeX: gx,
        homeZ: gz,
        shelterX: clearShelter[0],
        shelterZ: clearShelter[1],
        x: gx,
        y: gy,
        z: gz,
        tx: gx,
        tz: gz,
        yaw: startYaw,
        bank: 0,
        pitchAngle: 0,
        scale: (spec.scale || 1) * (0.94 + rng() * 0.14),
        baseSpeed: spec.speed || 1.2,
        patrolRadius: spec.radius || 6.0,
        orbitR: sp.orbit || spec.radius || 22.0,
        altOffset: sp.alt || spec.altMin || 18.0,
        pitchMul: sp.pitch || (0.94 + rng() * 0.16),
        phase: rng() * TAU,
        state: spec.mode === 'cat' ? (i % 2 === 0 ? 'sunbathe' : 'stroll') : (isAerial ? 'soar' : 'patrol'),
        stateTimer: 2.5 + rng() * 5.0,
        soundCooldown: 3.0 + rng() * 8.0,
        purrCooldown: 1.5 + rng() * 3.0,
        happyTimer: 0,
        alertTimer: 0,
        hopPhase: 0,
        flapTimer: rng() * 6.0,
        coatHex: sp.coat || '#D6C4AA'
      };

      // Per-instance coat tint (warm ink-wash variation, never dark)
      tmpColor.set(actor.coatHex);
      mesh.setColorAt(i, tmpColor);

      dummyObj.position.set(actor.x, actor.y, actor.z);
      dummyObj.rotation.set(0, actor.yaw, 0);
      dummyObj.scale.setScalar(actor.scale);
      dummyObj.updateMatrix();
      mesh.setMatrixAt(i, dummyObj.matrix);

      actors.push(actor);
      allActors.push(actor);
    }

    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);

    speciesList.push({
      spec,
      mesh,
      animArr,
      animAttr,
      actors
    });
  }

  let lastPlayerX = 30;
  let lastPlayerZ = -116;

  // Dynamic G-discovery targets (resolve to nearest living instance of each species)
  const targets = speciesList.map((entry) => ({
    id: entry.spec.id,
    x: entry.actors[0].x,
    y: entry.actors[0].y + (entry.spec.mode === 'hawk' ? 0 : 0.65),
    z: entry.actors[0].z,
    range: entry.spec.mode === 'hawk' ? 42 : 12.5,
    resolve(px, pz) {
      const qx = Number.isFinite(px) ? px : lastPlayerX;
      const qz = Number.isFinite(pz) ? pz : lastPlayerZ;
      let best = entry.actors[0];
      let bestD2 = Infinity;
      for (let i = 0; i < entry.actors.length; i++) {
        const a = entry.actors[i];
        const dx = a.x - qx;
        const dz = a.z - qz;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = a;
        }
      }
      tmpAnchor.x = best.x;
      tmpAnchor.y = best.y + (entry.spec.mode === 'hawk' ? 0 : 0.65);
      tmpAnchor.z = best.z;
      return tmpAnchor;
    }
  }));

  function isWalkableSpot(nx, nz, margin = 0.55) {
    if (pond && Math.hypot(nx - pond.x, nz - pond.z) < (pond.waterRadius ?? 9.2) + 0.9) return false;
    if (Array.isArray(blockers)) {
      for (let i = 0; i < blockers.length; i++) {
        const b = blockers[i];
        if (!b || b.disabled || !(b.hw > 0 && b.hd > 0)) continue;
        if (Math.abs(nx - b.x) > b.hw + b.hd + margin + 1 || Math.abs(nz - b.z) > b.hw + b.hd + margin + 1) continue;
        if (signedBoxGap(nx, nz, b) < margin) return false;
      }
    }
    return true;
  }

  function pickPatrolTarget(actor) {
    for (let tries = 0; tries < 6; tries++) {
      const ang = rng() * TAU;
      const rad = (0.3 + rng() * 0.7) * actor.patrolRadius;
      const nx = actor.homeX + Math.cos(ang) * rad;
      const nz = actor.homeZ + Math.sin(ang) * rad;
      if (pond && Math.hypot(nx - pond.x, nz - pond.z) < (pond.waterRadius ?? 9.2) + 1.2) continue;
      if (field.slope && field.slope(nx, nz) > (actor.mode === 'macaque' ? 0.62 : 0.42)) continue;
      let blocked = false;
      for (let i = 0; i < blockers.length; i++) {
        const b = blockers[i];
        if (!b || b.disabled || !(b.hw > 0 && b.hd > 0)) continue;
        if (Math.abs(nx - b.x) > b.hw + b.hd + 1.5 || Math.abs(nz - b.z) > b.hw + b.hd + 1.5) continue;
        if (signedBoxGap(nx, nz, b) < 0.72) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        actor.tx = nx;
        actor.tz = nz;
        return;
      }
    }
    actor.tx = actor.homeX;
    actor.tz = actor.homeZ;
  }

  function updateCat(actor, dt, playerX, playerZ, hasPlayer, rain, isNight, animArr, idx4) {
    const shelterWeather = rain > 0.28 || isNight;
    const dxP = hasPlayer ? (playerX - actor.x) : 999;
    const dzP = hasPlayer ? (playerZ - actor.z) : 999;
    const distP = hasPlayer ? Math.hypot(dxP, dzP) : 999;

    actor.soundCooldown = Math.max(0, actor.soundCooldown - dt);
    actor.purrCooldown = Math.max(0, actor.purrCooldown - dt);
    actor.happyTimer = Math.max(0, actor.happyTimer - dt);
    actor.stateTimer -= dt;

    let movingSpeed = 0;
    let crouchScaleY = 1.0;

    if (shelterWeather && distP > 5.5) {
      actor.state = 'shelter';
      actor.tx = actor.shelterX;
      actor.tz = actor.shelterZ;
    } else if (hasPlayer && distP < 10.5 && actor.happyTimer <= 0 && !shelterWeather) {
      // Friendly approach & greeting meow!
      if (actor.state !== 'greet') {
        actor.state = 'greet';
        if (actor.soundCooldown <= 0 && sound?.catMeow) {
          sound.catMeow(actor.x, actor.z, { mood: 'greet', pitch: actor.pitchMul });
          actor.soundCooldown = 11.5 + rng() * 9.0;
        }
      }
      // Periodic gentle meow if player pauses nearby
      if (distP < 7.5 && actor.soundCooldown <= 0 && sound?.catMeow) {
        sound.catMeow(actor.x, actor.z, { mood: 'soft', pitch: actor.pitchMul });
        actor.soundCooldown = 14.0 + rng() * 10.0;
      }
      // Close-range cozy purring when right beside the cat!
      if (distP < 4.6 && actor.purrCooldown <= 0 && sound?.catPurr) {
        sound.catPurr(actor.x, actor.z, { duration: 1.05 });
        actor.purrCooldown = 7.5 + rng() * 5.0;
      }
    } else if (actor.state === 'greet' && (!hasPlayer || distP >= 12.0)) {
      actor.state = 'sunbathe';
      actor.stateTimer = 4.0 + rng() * 5.0;
    } else if (shelterWeather && distP <= 5.5) {
      // Under the eaves in rain/night: gentle purr if visitor visits closely
      if (actor.purrCooldown <= 0 && sound?.catPurr) {
        sound.catPurr(actor.x, actor.z, { duration: 1.0 });
        actor.purrCooldown = 8.5 + rng() * 5.0;
      }
    }

    if (actor.happyTimer > 0) {
      // Just petted: happy turn toward player, arched joyful tail & gentle bounce
      if (hasPlayer) {
        actor.yaw = angleLerp(actor.yaw, Math.atan2(dxP, dzP), dt * 5.5);
      }
      crouchScaleY = 1.0 + Math.sin(actor.phase * 7.5) * 0.04;
      animArr[idx4 + 0] = 0;
      animArr[idx4 + 1] = Math.sin(actor.phase * 4.2) * 0.9;
      animArr[idx4 + 2] = 0;
      animArr[idx4 + 3] = actor.phase * 6.5;
    } else if (actor.state === 'greet' && hasPlayer) {
      const targetYaw = Math.atan2(dxP, dzP);
      actor.yaw = angleLerp(actor.yaw, targetYaw, dt * 4.2);
      // Trot softly closer until ~2.1m away, staying within 9m of home
      const homeDist = Math.hypot(actor.x - actor.homeX, actor.z - actor.homeZ);
      if (distP > 2.2 && homeDist < actor.patrolRadius + 3.2) {
        const step = Math.min(distP - 2.1, actor.baseSpeed * 1.15 * dt);
        const nx = actor.x + (dxP / (distP || 1)) * step;
        const nz = actor.z + (dzP / (distP || 1)) * step;
        if (isWalkableSpot(nx, nz, 0.45)) {
          actor.x = nx;
          actor.z = nz;
          movingSpeed = actor.baseSpeed * 1.15;
        } else {
          crouchScaleY = 0.92;
        }
      } else {
        // Seated attentively gazing up at traveler
        crouchScaleY = 0.92;
      }
      animArr[idx4 + 0] = 0;
      animArr[idx4 + 1] = Math.sin(actor.phase * 1.6) * 0.35;
      animArr[idx4 + 2] = movingSpeed > 0.05 ? actor.phase * 7.8 : 0;
      animArr[idx4 + 3] = actor.phase * 3.8;
    } else if (actor.state === 'shelter') {
      const dx = actor.tx - actor.x;
      const dz = actor.tz - actor.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.45) {
        actor.yaw = angleLerp(actor.yaw, Math.atan2(dx, dz), dt * 4.5);
        const step = Math.min(d, actor.baseSpeed * 1.2 * dt);
        actor.x += (dx / d) * step;
        actor.z += (dz / d) * step;
        movingSpeed = actor.baseSpeed * 1.2;
      } else {
        // Curled up sleeping cleanly under the eaves
        crouchScaleY = 0.74 + Math.sin(actor.phase * 1.1) * 0.025;
      }
      animArr[idx4 + 0] = 0;
      animArr[idx4 + 1] = movingSpeed > 0.05 ? 0 : -0.65;
      animArr[idx4 + 2] = movingSpeed > 0.05 ? actor.phase * 7.2 : 0;
      animArr[idx4 + 3] = actor.phase * 0.7;
    } else {
      // Calm daytime cycle: sunbathe <-> stroll
      if (actor.stateTimer <= 0) {
        if (actor.state === 'stroll') {
          actor.state = 'sunbathe';
          actor.stateTimer = 5.0 + rng() * 7.5;
        } else {
          actor.state = 'stroll';
          actor.stateTimer = 4.5 + rng() * 6.5;
          pickPatrolTarget(actor);
        }
      }
      if (actor.state === 'stroll') {
        const dx = actor.tx - actor.x;
        const dz = actor.tz - actor.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.35) {
          actor.yaw = angleLerp(actor.yaw, Math.atan2(dx, dz), dt * 3.4);
          const step = Math.min(d, actor.baseSpeed * 0.78 * dt);
          actor.x += (dx / d) * step;
          actor.z += (dz / d) * step;
          movingSpeed = actor.baseSpeed * 0.78;
        } else {
          actor.state = 'sunbathe';
          actor.stateTimer = 4.5 + rng() * 6.0;
        }
      } else {
        // Sunbathing / loafing gently
        crouchScaleY = 0.78 + Math.sin(actor.phase * 1.3) * 0.025;
      }
      animArr[idx4 + 0] = 0;
      animArr[idx4 + 1] = movingSpeed > 0.05 ? Math.sin(actor.phase * 1.8) * 0.2 : Math.sin(actor.phase * 0.9) * 0.4;
      animArr[idx4 + 2] = movingSpeed > 0.05 ? actor.phase * 6.5 : 0;
      animArr[idx4 + 3] = actor.phase * (movingSpeed > 0.05 ? 2.4 : 1.1);
    }

    actor.y = sampleGroundSurface(field, actor.x, actor.z);
    dummyObj.position.set(actor.x, actor.y, actor.z);
    dummyObj.rotation.set(0, actor.yaw, 0);
    dummyObj.scale.set(actor.scale, actor.scale * crouchScaleY, actor.scale);
    dummyObj.updateMatrix();
  }

  function updateGroundWildlife(actor, dt, playerX, playerZ, hasPlayer, rain, isNight, animArr, idx4) {
    const dxP = hasPlayer ? (playerX - actor.x) : 999;
    const dzP = hasPlayer ? (playerZ - actor.z) : 999;
    const distP = hasPlayer ? Math.hypot(dxP, dzP) : 999;

    actor.soundCooldown = Math.max(0, actor.soundCooldown - dt);
    actor.alertTimer = Math.max(0, actor.alertTimer - dt);
    actor.stateTimer -= dt;

    let movingSpeed = 0;
    let hopY = 0;

    // Shy mountain reaction if player walks very close (< 6.2m)
    const shyDist = actor.mode === 'deer' ? 7.2 : (actor.mode === 'partridge' ? 5.6 : 6.0);
    if (hasPlayer && distP < shyDist && actor.alertTimer <= 0) {
      actor.alertTimer = 3.2 + rng() * 2.0;
      actor.state = 'retreat';
      const awayAng = Math.atan2(actor.x - playerX, actor.z - playerZ) + (rng() - 0.5) * 0.7;
      const moveD = actor.mode === 'deer' ? 6.5 : 4.2;
      let nx = actor.x + Math.sin(awayAng) * moveD;
      let nz = actor.z + Math.cos(awayAng) * moveD;
      // Keep tethered within extended habitat radius
      const dh = Math.hypot(nx - actor.homeX, nz - actor.homeZ);
      const maxH = actor.patrolRadius * 1.45;
      if (dh > maxH) {
        nx = actor.homeX + ((nx - actor.homeX) / dh) * maxH;
        nz = actor.homeZ + ((nz - actor.homeZ) / dh) * maxH;
      }
      actor.tx = nx;
      actor.tz = nz;
    }

    // Sparse scenic ambient mountain calls when player is within hearing range (8..65m)
    if (hasPlayer && distP < 64 && actor.soundCooldown <= 0 && !isNight && rain < 0.65) {
      if (actor.mode === 'deer' && sound?.stagCall) {
        sound.stagCall(actor.x, actor.z);
        actor.soundCooldown = 26 + rng() * 24;
      } else if (actor.mode === 'macaque' && sound?.monkeyChatter) {
        sound.monkeyChatter(actor.x, actor.z);
        actor.soundCooldown = 20 + rng() * 22;
      } else if (actor.mode === 'crane' && sound?.craneCall) {
        sound.craneCall(actor.x, actor.z);
        actor.soundCooldown = 28 + rng() * 26;
      } else if (actor.mode === 'partridge' && distP < 36 && sound?.cluck) {
        sound.cluck(actor.x, actor.z);
        actor.soundCooldown = 18 + rng() * 18;
      } else {
        actor.soundCooldown = 14 + rng() * 12;
      }
    }

    if (actor.state === 'retreat') {
      const dx = actor.tx - actor.x;
      const dz = actor.tz - actor.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.5 && actor.alertTimer > 0) {
        actor.yaw = angleLerp(actor.yaw, Math.atan2(dx, dz), dt * 6.0);
        const spd = actor.baseSpeed * (actor.mode === 'partridge' ? 1.85 : 1.65);
        const step = Math.min(d, spd * dt);
        actor.x += (dx / d) * step;
        actor.z += (dz / d) * step;
        movingSpeed = spd;
        if (actor.mode === 'macaque' || actor.mode === 'partridge') {
          actor.hopPhase += dt * 11.5;
          hopY = Math.abs(Math.sin(actor.hopPhase)) * (actor.mode === 'macaque' ? 0.34 : 0.28);
        }
      } else {
        actor.state = 'graze';
        actor.stateTimer = 3.5 + rng() * 4.5;
      }
    } else {
      if (actor.stateTimer <= 0) {
        if (actor.state === 'patrol') {
          actor.state = 'graze';
          actor.stateTimer = 3.5 + rng() * 5.5;
        } else {
          actor.state = 'patrol';
          actor.stateTimer = 4.5 + rng() * 6.5;
          pickPatrolTarget(actor);
        }
      }
      if (actor.state === 'patrol') {
        const dx = actor.tx - actor.x;
        const dz = actor.tz - actor.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.45) {
          actor.yaw = angleLerp(actor.yaw, Math.atan2(dx, dz), dt * 2.8);
          const step = Math.min(d, actor.baseSpeed * 0.72 * dt);
          actor.x += (dx / d) * step;
          actor.z += (dz / d) * step;
          movingSpeed = actor.baseSpeed * 0.72;
          if (actor.mode === 'macaque') {
            actor.hopPhase += dt * 7.2;
            hopY = Math.abs(Math.sin(actor.hopPhase)) * 0.16;
          }
        } else {
          actor.state = 'graze';
          actor.stateTimer = 3.5 + rng() * 5.0;
        }
      } else if (hasPlayer && distP < 15 && (actor.mode === 'deer' || actor.mode === 'macaque')) {
        // Gentle alert glance toward distant observer
        actor.yaw = angleLerp(actor.yaw, Math.atan2(dxP, dzP), dt * 1.2);
      }
    }

    // Joint animation channels per species
    if (actor.mode === 'deer') {
      const grazing = actor.state === 'graze' && !(hasPlayer && distP < 14);
      animArr[idx4 + 0] = 0;
      animArr[idx4 + 1] = grazing ? (1.1 + Math.sin(actor.phase * 1.4) * 0.35) : Math.sin(actor.phase * 0.8) * 0.25;
      animArr[idx4 + 2] = movingSpeed > 0.05 ? actor.phase * (movingSpeed * 4.4) : 0;
      animArr[idx4 + 3] = actor.phase * 2.0;
    } else if (actor.mode === 'macaque') {
      animArr[idx4 + 0] = 0;
      animArr[idx4 + 1] = actor.phase * 1.9;
      animArr[idx4 + 2] = movingSpeed > 0.05 ? actor.phase * 7.5 : 0;
      animArr[idx4 + 3] = actor.phase * (movingSpeed > 0.05 ? 4.2 : 1.8);
    } else if (actor.mode === 'partridge') {
      const flutter = actor.state === 'retreat' && hopY > 0.05;
      animArr[idx4 + 0] = flutter ? actor.phase * 18.0 : 0;
      animArr[idx4 + 1] = actor.state === 'graze' ? (0.85 + Math.sin(actor.phase * 3.8) * 0.65) : 0;
      animArr[idx4 + 2] = movingSpeed > 0.05 ? actor.phase * 9.0 : 0;
      animArr[idx4 + 3] = 0;
    } else if (actor.mode === 'crane') {
      const drinking = actor.state === 'graze' && Math.sin(actor.phase * 0.45) > 0.35;
      animArr[idx4 + 0] = Math.sin(actor.phase * 0.35) > 0.86 ? actor.phase * 3.5 : 0;
      animArr[idx4 + 1] = drinking ? (1.05 + Math.sin(actor.phase * 1.2) * 0.32) : Math.sin(actor.phase * 0.7) * 0.16;
      animArr[idx4 + 2] = movingSpeed > 0.05 ? actor.phase * 3.2 : 0;
      animArr[idx4 + 3] = 0;
    }

    actor.y = sampleGroundSurface(field, actor.x, actor.z) + hopY;
    dummyObj.position.set(actor.x, actor.y, actor.z);
    dummyObj.rotation.set(0, actor.yaw, 0);
    dummyObj.scale.setScalar(actor.scale);
    dummyObj.updateMatrix();
  }

  function updateHawk(actor, dt, playerX, playerZ, hasPlayer, rain, isNight, animArr, idx4) {
    actor.soundCooldown = Math.max(0, actor.soundCooldown - dt);
    actor.flapTimer -= dt;
    if (actor.flapTimer <= -2.2) {
      actor.flapTimer = 4.5 + rng() * 5.5;
    }

    // Majestic high-altitude thermal circling above outer mountain peaks
    const dir = actor.index % 2 === 0 ? 1 : -1;
    const angSpeed = (actor.baseSpeed / Math.max(12, actor.orbitR)) * dir * (rain > 0.45 ? 0.78 : 1.0);
    const orbitAng = actor.phase * angSpeed * 0.35 + actor.index * 1.25;
    const rx = actor.orbitR * (1 + 0.16 * Math.sin(orbitAng * 0.5));
    const rz = actor.orbitR * (1 + 0.14 * Math.cos(orbitAng * 0.7));
    const nx = actor.homeX + Math.cos(orbitAng) * rx;
    const nz = actor.homeZ + Math.sin(orbitAng) * rz;
    const dx = nx - actor.x;
    const dz = nz - actor.z;
    if (dx * dx + dz * dz > 1e-6) {
      actor.yaw = angleLerp(actor.yaw, Math.atan2(dx, dz), dt * 3.2);
    }
    actor.x = nx;
    actor.z = nz;
    const groundY = sampleGroundSurface(field, actor.x, actor.z);
    const thermalBob = Math.sin(actor.phase * 0.42) * 2.2;
    actor.y = groundY + actor.altOffset + thermalBob;
    actor.bank = dir * 0.24;

    // Sparse distant soaring cry when player explores the surrounding peaks
    if (hasPlayer && !isNight && rain < 0.65 && actor.soundCooldown <= 0) {
      const distP = Math.hypot(playerX - actor.x, playerZ - actor.z);
      if (distP < 120 && sound?.hawkCry) {
        sound.hawkCry(actor.x, actor.z);
        actor.soundCooldown = 30 + rng() * 28;
      } else {
        actor.soundCooldown = 14 + rng() * 12;
      }
    }

    // Periodic 3-beat wingbeat followed by wide outstretched gliding (200 + glideAngle encoding)
    if (actor.flapTimer < 0) {
      animArr[idx4 + 0] = actor.phase * 6.8;
    } else {
      animArr[idx4 + 0] = 200.0 + 0.14 + Math.sin(actor.phase * 0.9) * 0.06;
    }
    animArr[idx4 + 1] = 0;
    animArr[idx4 + 2] = 0;
    animArr[idx4 + 3] = 0;

    dummyObj.position.set(actor.x, actor.y, actor.z);
    dummyObj.rotation.set(0, actor.yaw, actor.bank);
    dummyObj.scale.setScalar(actor.scale);
    dummyObj.updateMatrix();
  }

  function update(dt, t, playerPos, env = {}) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const stepDt = Math.min(dt, 0.08);
    const hasPlayer = Boolean(playerPos && Number.isFinite(playerPos.x) && Number.isFinite(playerPos.z));
    if (hasPlayer) {
      lastPlayerX = playerPos.x;
      lastPlayerZ = playerPos.z;
    }
    const rain = Number.isFinite(env.rain) ? env.rain : 0;
    const isNight = Boolean(env.isNight);

    for (let s = 0; s < speciesList.length; s++) {
      const entry = speciesList[s];
      const { mesh, animArr, animAttr, actors } = entry;
      for (let i = 0; i < actors.length; i++) {
        const actor = actors[i];
        actor.phase += stepDt;
        const idx4 = i * 4;
        if (actor.mode === 'cat') {
          updateCat(actor, stepDt, lastPlayerX, lastPlayerZ, hasPlayer, rain, isNight, animArr, idx4);
        } else if (actor.mode === 'hawk') {
          updateHawk(actor, stepDt, lastPlayerX, lastPlayerZ, hasPlayer, rain, isNight, animArr, idx4);
        } else {
          updateGroundWildlife(actor, stepDt, lastPlayerX, lastPlayerZ, hasPlayer, rain, isNight, animArr, idx4);
        }
        mesh.setMatrixAt(i, dummyObj.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      animAttr.needsUpdate = true;
    }
  }

  function getNearestInteractable(px, pz, maxRange = 5.5) {
    if (!Number.isFinite(px) || !Number.isFinite(pz)) return null;
    let best = null;
    let bestD = Infinity;
    for (let s = 0; s < speciesList.length; s++) {
      const { spec, actors } = speciesList[s];
      const range = Math.min(maxRange, spec.interactRange || 4.8);
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        const d = Math.hypot(a.x - px, a.z - pz);
        if (d <= range && d < bestD) {
          bestD = d;
          best = {
            id: spec.id,
            name: a.label || spec.name,
            speciesName: spec.name,
            verb: spec.interactVerb || '静观',
            mode: spec.mode,
            habitat: spec.habitat,
            x: a.x,
            y: a.y,
            z: a.z,
            dist: d,
            actor: a
          };
        }
      }
    }
    return best;
  }

  function interactAt(px, pz, speciesId = null) {
    let target = null;
    let bestD = Infinity;
    for (let s = 0; s < speciesList.length; s++) {
      const { spec, actors } = speciesList[s];
      if (speciesId && spec.id !== speciesId) continue;
      const limit = (spec.interactRange || 5.0) + 2.5;
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        const d = Math.hypot(a.x - px, a.z - pz);
        if (d <= limit && d < bestD) {
          bestD = d;
          target = { spec, actor: a };
        }
      }
    }
    if (!target) return null;
    const { spec, actor } = target;

    if (spec.mode === 'cat') {
      actor.happyTimer = 3.4;
      actor.soundCooldown = 7.0;
      actor.purrCooldown = 5.5;
      if (sound?.catMeow) sound.catMeow(actor.x, actor.z, { mood: 'pet', pitch: actor.pitchMul });
      if (sound?.catPurr) sound.catPurr(actor.x, actor.z, { duration: 1.25 });
      const lines = spec.petLines || ['村中狸奴轻蹭你的衣角，发出柔软的呼噜声。'];
      const caption = lines[Math.floor(rng() * lines.length) % lines.length];
      return {
        id: spec.id,
        name: actor.label || spec.name,
        caption,
        mode: 'cat'
      };
    }

    actor.alertTimer = Math.max(actor.alertTimer, 1.8);
    if (spec.mode === 'deer' && sound?.stagCall) sound.stagCall(actor.x, actor.z);
    else if (spec.mode === 'macaque' && sound?.monkeyChatter) sound.monkeyChatter(actor.x, actor.z);
    else if (spec.mode === 'hawk' && sound?.hawkCry) sound.hawkCry(actor.x, actor.z);
    else if (spec.mode === 'crane' && sound?.craneCall) sound.craneCall(actor.x, actor.z);
    else if (spec.mode === 'partridge' && sound?.cluck) sound.cluck(actor.x, actor.z);

    const lines = spec.observeLines || [`山野间${spec.name}自在游息，颇具林泉生气。`];
    const caption = lines[Math.floor(rng() * lines.length) % lines.length];
    return {
      id: spec.id,
      name: spec.name,
      caption,
      mode: spec.mode
    };
  }

  function react(x, z, radius = 8) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    let reacted = false;
    for (let i = 0; i < allActors.length; i++) {
      const a = allActors[i];
      const d = Math.hypot(a.x - x, a.z - z);
      if (d > radius) continue;
      if (a.mode === 'cat') {
        a.happyTimer = Math.max(a.happyTimer, 2.2);
        if (a.soundCooldown <= 0 && sound?.catMeow) {
          sound.catMeow(a.x, a.z, { mood: 'greet', pitch: a.pitchMul });
          a.soundCooldown = 8.0;
        }
        reacted = true;
      } else if (a.mode !== 'hawk') {
        a.alertTimer = Math.max(a.alertTimer, 2.6);
        a.state = 'retreat';
        reacted = true;
      }
    }
    return reacted;
  }

  function setPhenology(id) {
    if (!id) return;
    activePhenology = id;
    // Gentle winter coat warmth on sika deer & cats (100% reversible on return to spring)
    const winterTint = id === 'winter';
    for (let s = 0; s < speciesList.length; s++) {
      const { spec, mesh, actors } = speciesList[s];
      if (spec.mode !== 'deer' && spec.mode !== 'cat') continue;
      for (let i = 0; i < actors.length; i++) {
        tmpColor.set(actors[i].coatHex);
        if (winterTint && spec.mode === 'deer') {
          tmpColor.multiplyScalar(0.92);
        }
        mesh.setColorAt(i, tmpColor);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  const catCount = allActors.filter((a) => a.mode === 'cat').length;
  const mountainCount = allActors.length - catCount;

  // Pre-allocated list of ground-interactable actors (zero per-frame heap allocation)
  const interactableActors = [];
  for (let s = 0; s < speciesList.length; s++) {
    const { spec, actors } = speciesList[s];
    if (spec.mode === 'hawk') continue;
    const h = spec.mode === 'deer' ? 1.15 : (spec.mode === 'crane' ? 1.05 : (spec.mode === 'macaque' ? 0.55 : 0.36));
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      a.key = `mv:${spec.id}:${i}`;
      a.name = a.label || spec.name;
      a.verb = spec.interactVerb || (spec.mode === 'cat' ? '轻抚乡猫' : '静观山灵');
      a.height = h;
      interactableActors.push(a);
    }
  }
  function getActiveActors() {
    return interactableActors;
  }

  function getStats() {
    return {
      enabled: true,
      phenology: activePhenology,
      totalCount: allActors.length,
      catCount,
      mountainCount,
      speciesCount: speciesList.length,
      speciesIds: speciesList.map((e) => e.spec.id)
    };
  }

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (let i = 0; i < geometries.length; i++) geometries[i].dispose();
    for (let i = 0; i < materials.length; i++) materials[i].dispose();
    group.removeFromParent?.();
  }

  return {
    group,
    count: allActors.length,
    catCount,
    mountainCount,
    species: speciesList.map((e) => e.spec.id),
    targets,
    getActiveActors,
    update,
    react,
    getNearestInteractable,
    interactAt,
    setPhenology,
    getStats,
    dispose
  };
}
