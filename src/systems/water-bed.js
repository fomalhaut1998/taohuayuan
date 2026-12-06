import * as THREE from 'three';

// Initialization only: signed world bed heights in two attributes. Position,
// indices, UVs and the CPU wave stay untouched.
const SHORE_ATTRIBUTES = ['inkWaterDepth', 'inkWaterProfile'];
const FAN_STOPS = [0.40, 0.68, 0.86, 1.0];
const RIVER_STEPS = 6;

function bedY(field, x, z, waterY) {
  const rendered = field?.sampleMesh?.(x, z);
  if (Number.isFinite(rendered)) return rendered;
  const sampled = field?.sample?.(x, z);
  return Number.isFinite(sampled) ? sampled : waterY - 1.2;
}

function isFan(geometry, positions) {
  const index = geometry.index;
  const count = index?.count ?? positions.count;
  if (count < 9 || count % 3 !== 0) return false;
  for (let i = 0; i < count; i += 3) {
    let centers = 0;
    for (let j = 0; j < 3; j++) {
      const v = index ? index.getX(i + j) : i + j;
      if (Math.hypot(positions.getX(v), positions.getZ(v)) < 1e-4) centers++;
    }
    if (centers !== 1) return false;
  }
  return true;
}

export function installWaterBed(mesh, { kind, field }) {
  const geometry = mesh.geometry;
  const positions = geometry.attributes.position;
  const isStream = kind === 'stream' || mesh.name === 'stream';
  const a = new Float32Array(positions.count * 4);
  const b = new Float32Array(positions.count * 4);
  const point = new THREE.Vector3();
  const opposite = new THREE.Vector3();
  mesh.updateWorldMatrix(true, false);
  const matrix = mesh.matrixWorld;

  if (isStream) {
    for (let i = 0; i < positions.count; i += 2) {
      const last = Math.min(i + 1, positions.count - 1);
      point.fromBufferAttribute(positions, i).applyMatrix4(matrix);
      opposite.fromBufferAttribute(positions, last).applyMatrix4(matrix);
      const start = i * 4, end = last * 4;
      for (let s = 0; s <= RIVER_STEPS; s++) {
        const t = s / RIVER_STEPS;
        const y = bedY(field, THREE.MathUtils.lerp(point.x, opposite.x, t),
          THREE.MathUtils.lerp(point.z, opposite.z, t), THREE.MathUtils.lerp(point.y, opposite.y, t));
        const line = s < 4 ? a : b;
        const lane = s < 4 ? s : s - 4;
        line[start + lane] = line[end + lane] = y;
      }
      b[end + 3] = last === i ? 0 : 1;
    }
  } else {
    const fan = isFan(geometry, positions);
    const center = new THREE.Vector3(0, positions.getY(0), 0).applyMatrix4(matrix);
    const centerBed = fan ? bedY(field, center.x, center.z, center.y) : 0;
    let maxRadius = 1e-4;
    if (!fan) for (let i = 0; i < positions.count; i++) maxRadius = Math.max(maxRadius, Math.hypot(positions.getX(i), positions.getZ(i)));
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i);
      const radius = Math.hypot(point.x, point.z);
      point.applyMatrix4(matrix);
      const offset = i * 4;
      if (fan) {
        b[offset] = centerBed;
        b[offset + 1] = 1;
        if (radius < 1e-4) continue;
        // The offsets reach the full profile at the rim, and zero at the
        // center. Dividing by radial weight recovers the per-ray blend.
        b[offset + 3] = 1;
        for (let s = 0; s < FAN_STOPS.length; s++) {
          const t = FAN_STOPS[s];
          a[offset + s] = bedY(field, THREE.MathUtils.lerp(center.x, point.x, t),
            THREE.MathUtils.lerp(center.z, point.z, t), THREE.MathUtils.lerp(center.y, point.y, t)) - centerBed;
        }
      } else {
        b[offset] = bedY(field, point.x, point.z, point.y);
        b[offset + 3] = Math.min(1, radius / maxRadius);
      }
    }
  }

  const previous = SHORE_ATTRIBUTES.map(name => geometry.getAttribute(name));
  const attributes = [new THREE.BufferAttribute(a, 4), new THREE.BufferAttribute(b, 4)];
  SHORE_ATTRIBUTES.forEach((name, i) => geometry.setAttribute(name, attributes[i]));
  return { isStream, restore() {
    SHORE_ATTRIBUTES.forEach((name, i) => {
      if (geometry.getAttribute(name) !== attributes[i]) return;
      if (previous[i]) geometry.setAttribute(name, previous[i]); else geometry.deleteAttribute(name);
    });
  } };
}

export const WATER_BED_GLSL = /* glsl */`
float inkRiverBed(vec4 a, vec4 b) {
  float t = clamp(b.w, 0.0, 1.0) * ${RIVER_STEPS}.0;
  if (t < 1.0) return mix(a.x, a.y, t);
  if (t < 2.0) return mix(a.y, a.z, t - 1.0);
  if (t < 3.0) return mix(a.z, a.w, t - 2.0);
  if (t < 4.0) return mix(a.w, b.x, t - 3.0);
  if (t < 5.0) return mix(b.x, b.y, t - 4.0);
  return mix(b.y, b.z, t - 5.0);
}
float inkPondBed(vec4 a, vec4 b) {
  float t = clamp(b.w, 0.0, 1.0);
  if (b.y < 0.5 || t < 0.0001) return b.x;
  vec4 bed = a / t;
  if (t < ${FAN_STOPS[0].toFixed(2)}) return b.x + bed.x * (t / ${FAN_STOPS[0].toFixed(2)});
  if (t < ${FAN_STOPS[1].toFixed(2)}) return b.x + mix(bed.x, bed.y, (t - ${FAN_STOPS[0].toFixed(2)}) / ${(FAN_STOPS[1] - FAN_STOPS[0]).toFixed(2)});
  if (t < ${FAN_STOPS[2].toFixed(2)}) return b.x + mix(bed.y, bed.z, (t - ${FAN_STOPS[1].toFixed(2)}) / ${(FAN_STOPS[2] - FAN_STOPS[1]).toFixed(2)});
  return b.x + mix(bed.z, bed.w, (t - ${FAN_STOPS[2].toFixed(2)}) / ${(FAN_STOPS[3] - FAN_STOPS[2]).toFixed(2)});
}
`;
