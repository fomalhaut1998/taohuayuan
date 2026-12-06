import * as THREE from 'three';

// Translucent dusk/night lantern haze across open Qin-Han windows; invisible by day so windows stay clear.
export function createHouseLight(houses) {
  const material = new THREE.MeshLambertMaterial({
    color: '#534330',
    emissive: '#ffad50',
    emissiveIntensity: 0,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, houses.length * 2);
  mesh.name = 'house-windows';
  mesh.visible = false;
  mesh.renderOrder = 3;
  const dummy = new THREE.Object3D();
  houses.forEach(function (h, i) {
    const winW = h.w * (h.winWFrac ?? 0.168);
    const winH = h.h * (h.winHFrac ?? 0.256);
    const winY = (h.gy - 0.15) + (h.winMidYFrac ?? 0.565) * h.h;
    const winCenter = h.w * (h.winCenterFrac ?? 0.29);
    const front = h.d * 0.5 - 0.015;
    for (let side = 0; side < 2; side++) {
      const localX = (side ? 1 : -1) * winCenter;
      dummy.position.set(
        h.x + Math.cos(h.rot) * localX + Math.sin(h.rot) * front,
        winY,
        h.z - Math.sin(h.rot) * localX + Math.cos(h.rot) * front
      );
      dummy.rotation.set(0, h.rot, 0);
      dummy.scale.set(winW, winH, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i * 2 + side, dummy.matrix);
    }
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  let amount = 0;
  return {
    mesh,
    update(dt, time) {
      const target = time === 'night' ? 1 : time === 'dusk' ? 0.58 : 0;
      amount += (target - amount) * (1 - Math.exp(-dt * 0.8));
      material.emissiveIntensity = amount * 2.25;
      material.opacity = amount * 0.44;
      mesh.visible = amount > 0.015;
    },
    get intensity() { return amount; }
  };
}
