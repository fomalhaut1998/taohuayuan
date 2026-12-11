import * as THREE from 'three';

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 卷曲桃花瓣造型（8 顶点 6 三角形，微凹瓣腹 + 两侧舒卷弧 + 桃花双裂微缺瓣尖 + 柔和瓣基渐白顶点色）
function buildCurvedPetalGeometry(length, width, flatOnGround) {
  const hl = length * 0.5;
  const hw = width * 0.5;
  const cup = (flatOnGround ? 0.16 : 0.30) * hw;

  // Local coordinates in XY (for drifting petals, +Y toward tip, +Z curl) or XZ (when flatOnGround)
  const pts = [
    [0.00 * hw,  0.02 * hl, -0.45 * cup], // 0: cupped center hollow
    [0.00 * hw, -1.00 * hl,  0.42 * cup], // 1: tapered petal base (curled gently)
    [0.78 * hw, -0.34 * hl,  0.22 * cup], // 2: right lower shoulder
    [0.98 * hw,  0.34 * hl,  0.62 * cup], // 3: right upper lobe
    [0.42 * hw,  0.98 * hl,  0.92 * cup], // 4: right rounded tip
    [0.00 * hw,  0.76 * hl,  0.34 * cup], // 5: peach-petal delicate center notch
    [-0.42 * hw, 0.98 * hl,  0.92 * cup], // 6: left rounded tip
    [-0.98 * hw, 0.34 * hl,  0.62 * cup], // 7: left upper lobe
    [-0.78 * hw, -0.34 * hl, 0.22 * cup]  // 8: left lower shoulder
  ];

  // Subtle base-to-tip tonal modulation (near-white so seasonal material/instance color tints stay 100% faithful)
  const tones = [
    [0.95, 0.92, 0.94], // 0: center hollow slightly deeper
    [0.88, 0.80, 0.84], // 1: warm rose base
    [0.95, 0.90, 0.92], // 2
    [0.99, 0.96, 0.97], // 3
    [1.00, 0.99, 1.00], // 4: pearlescent tip
    [0.98, 0.96, 0.98], // 5: notch
    [1.00, 0.99, 1.00], // 6: pearlescent tip
    [0.99, 0.96, 0.97], // 7
    [0.95, 0.90, 0.92]  // 8
  ];

  const pos = new Float32Array(pts.length * 3);
  const col = new Float32Array(pts.length * 3);
  for (let i = 0; i < pts.length; i++) {
    const [x, y, z] = pts[i];
    if (flatOnGround) {
      // Rotate -90 deg around X so petal lies gently cupped on XZ ground plane
      pos[i * 3] = x;
      pos[i * 3 + 1] = z + 0.48 * cup;
      pos[i * 3 + 2] = -y;
    } else {
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
    }
    col[i * 3] = tones[i][0];
    col[i * 3 + 1] = tones[i][1];
    col[i * 3 + 2] = tones[i][2];
  }

  const idx = [
    0, 1, 2,
    0, 2, 3,
    0, 3, 4,
    0, 4, 5,
    0, 5, 6,
    0, 6, 7,
    0, 7, 8,
    0, 8, 1
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function createPetals(cfg, field) {
  const rand = mulberry32(776611);
  const count = cfg.count;

  const geo = buildCurvedPetalGeometry(cfg.size * 1.12, cfg.size * 0.86, false);
  const mat = new THREE.MeshBasicMaterial({
    color: cfg.color,
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.96
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'petals';
  mesh.frustumCulled = false;

  const px = new Float32Array(count);
  const py = new Float32Array(count);
  const pz = new Float32Array(count);
  const phase = new Float32Array(count);
  const spin = new Float32Array(count);
  const fall = new Float32Array(count);

  function place(i, cx, cy, cz, initial) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * cfg.radius;
    px[i] = cx + Math.cos(a) * r;
    pz[i] = cz + Math.sin(a) * r;
    py[i] = initial ? cy + rand() * cfg.height : cy + cfg.height * (0.72 + rand() * 0.28);
    phase[i] = rand() * Math.PI * 2;
    spin[i] = 0.6 + rand() * cfg.spin;
    fall[i] = cfg.fallSpeed * (0.7 + rand() * 0.6);
  }

  const dummy = new THREE.Object3D();

  function fill(cx, cy, cz) {
    for (let i = 0; i < count; i++) place(i, cx, cy, cz, true);
  }

  function update(dt, elapsed, cx, cy, cz, windX, windZ) {
    const activeCount = Math.min(count, Math.max(0, mesh.count | 0));
    if (activeCount <= 0 || !mesh.visible) return;
    const r2 = cfg.radius * cfg.radius * 2.56;
    const wx = (windX || 0) * dt;
    const wz = (windZ || 0) * dt;
    for (let i = 0; i < activeCount; i++) {
      py[i] -= fall[i] * dt;
      px[i] += Math.cos(elapsed * cfg.swirlSpeed + phase[i]) * cfg.swirlRadius * dt + wx;
      pz[i] += Math.sin(elapsed * cfg.swirlSpeed * 1.27 + phase[i] * 1.7) * cfg.swirlRadius * dt + wz;

      const dx = px[i] - cx;
      const dz = pz[i] - cz;
      if (py[i] < field.sample(px[i], pz[i]) - 0.4 || dx * dx + dz * dz > r2) {
        place(i, cx, cy, cz, false);
      }

      dummy.position.set(px[i], py[i], pz[i]);
      dummy.rotation.set(
        elapsed * spin[i] * 0.8 + phase[i],
        phase[i] + elapsed * spin[i] * 0.55,
        phase[i] * 0.6
      );
      dummy.scale.setScalar(0.85 + (i % 7) * 0.04);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { mesh: mesh, fill: fill, update: update, count: count };
}
// 落英：铺在桃树下的地面花瓣（静态，一次摆好）
export function createFallenPetals(cfg, field, spots, curve, waterLevel) {
  const rand = mulberry32(918273);
  const count = cfg.count;

  const geo = buildCurvedPetalGeometry(1.08, 0.84, true);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'fallen-petals';
  mesh.frustumCulled = false;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const palette = cfg.colors.map(function (c) { return new THREE.Color(c); });

  let placed = 0;
  let guard = 0;
  while (placed < count && guard < count * 12) {
    guard++;
    let x;
    let z;
    if (rand() < (cfg.bandRatio || 0.5)) {
      const tt = rand();
      const p = curve.getPointAt(tt);
      const tan = curve.getTangentAt(tt);
      const nl = Math.hypot(tan.x, tan.z) || 1;
      const side = rand() < 0.5 ? -1 : 1;
      const off = cfg.bandInner + rand() * (cfg.bandOuter - cfg.bandInner);
      x = p.x + (tan.z / nl) * off * side;
      z = p.z - (tan.x / nl) * off * side;
    } else {
      const s = spots[Math.floor(rand() * spots.length)];
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * cfg.spread;
      x = s[0] + Math.cos(a) * r;
      z = s[2] + Math.sin(a) * r;
    }
    const h = field.sample(x, z);
    if (h < waterLevel + 0.15) continue;

    const size = cfg.sizeRange[0] + rand() * (cfg.sizeRange[1] - cfg.sizeRange[0]);
    dummy.position.set(x, h + 0.05, z);
    dummy.rotation.set((rand() - 0.5) * 0.22, rand() * Math.PI * 2, (rand() - 0.5) * 0.22);
    dummy.scale.set(size, size, size);
    dummy.updateMatrix();
    mesh.setMatrixAt(placed, dummy.matrix);

    color.copy(palette[Math.floor(rand() * palette.length)]);
    color.offsetHSL(0, 0, (rand() - 0.5) * 0.05);
    mesh.setColorAt(placed, color);
    placed++;
  }
  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return { mesh: mesh, count: placed };
}