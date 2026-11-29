import * as THREE from 'three';

const LOCALIZED_INTERIOR_NAMES = new Set([
  'pond-life',
  'waterworks',
  'leisure-grove',
  'hospitality-feast',
  'qin-han-homestead',
  'qin-han-completion',
  'valley-borderlands',
  'qianmo-paths',
  'outer-wilds-interior',
  'deep-hollows',
  'wilds-easter-eggs',
  'wuling-outskirts-interior',
  'tactile-props',
  'seasonal-gathering',
  'house-light',
  'ox-plowing',
  'smooth-hinterland-paths'
]);

const _tmpBox = new THREE.Box3();
const _tmpWorldBox = new THREE.Box3();
const _tmpMat = new THREE.Matrix4();
const _tmpCamDir = new THREE.Vector3();

function computeGroupXZBounds(group, pad = 3.5) {
  if (!group || typeof group.traverse !== 'function') return null;
  group.updateMatrixWorld(true);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let count = 0;
  group.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const geo = obj.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    if (!geo.boundingBox || geo.boundingBox.isEmpty()) return;
    if (obj.isInstancedMesh && obj.instanceMatrix && obj.count > 0) {
      const n = Math.min(obj.count, obj.instanceMatrix.count);
      for (let i = 0; i < n; i++) {
        _tmpMat.fromArray(obj.instanceMatrix.array, i * 16).premultiply(obj.matrixWorld);
        _tmpWorldBox.copy(geo.boundingBox).applyMatrix4(_tmpMat);
        if (_tmpWorldBox.min.x < minX) minX = _tmpWorldBox.min.x;
        if (_tmpWorldBox.max.x > maxX) maxX = _tmpWorldBox.max.x;
        if (_tmpWorldBox.min.z < minZ) minZ = _tmpWorldBox.min.z;
        if (_tmpWorldBox.max.z > maxZ) maxZ = _tmpWorldBox.max.z;
        count++;
      }
      return;
    }
    _tmpBox.copy(geo.boundingBox).applyMatrix4(obj.matrixWorld);
    if (_tmpBox.min.x < minX) minX = _tmpBox.min.x;
    if (_tmpBox.max.x > maxX) maxX = _tmpBox.max.x;
    if (_tmpBox.min.z < minZ) minZ = _tmpBox.min.z;
    if (_tmpBox.max.z > maxZ) maxZ = _tmpBox.max.z;
    count++;
  });
  if (count === 0 || !Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

export function createPortalVisibility({
  world,
  cliff,
  interiorGroups = [],
  exteriorGroups = [],
  conditionalExterior = []
} = {}) {
  const intList = [];
  const extList = [];
  const condExtList = [];
  const intSet = new Set();
  const extSet = new Set();
  const intBoundsCache = new WeakMap();

  function addInterior(group) {
    if (!group || intSet.has(group)) return group;
    intSet.add(group);
    intList.push(group);
    return group;
  }

  function addExterior(group) {
    if (!group || extSet.has(group)) return group;
    extSet.add(group);
    extList.push(group);
    return group;
  }

  for (const g of interiorGroups) addInterior(g);
  for (const g of exteriorGroups) addExterior(g);
  for (const entry of conditionalExterior) {
    if (entry?.group) condExtList.push(entry);
  }

  const cliffCenter = world?.cliff?.center || [0, 0];
  const cliffRadius = world?.cliff?.radius ?? 100;
  const cliffFlankZ = cliffCenter[1] + Math.sin(world?.cliff?.arcFrom ?? 0.55) * cliffRadius;
  const cx = cliffCenter[0];
  const cz = cliffCenter[1];
  const rOut = cliffRadius + 22;
  const rIn = cliffRadius - 14;
  const slitX = cliff?.slit?.x ?? 0;
  const slitZ = cliff?.slit?.z ?? 0;
  const hasSlitAxis = Number.isFinite(cliff?.slit?.angle);
  const ux = hasSlitAxis ? Math.cos(cliff.slit.angle) : 0;
  const uz = hasSlitAxis ? Math.sin(cliff.slit.angle) : 1;
  const tx = -uz;
  const tz = ux;
  const slitDotU = slitX * ux + slitZ * uz;
  const slitGround = Number.isFinite(cliff?.slit?.ground) ? cliff.slit.ground : 2.0;

  let outerApproachHidden = false;
  let tunnelExtHidden = false;

  const tunnelWedge = {
    active: false,
    ux,
    uz,
    slitDotU,
    sCam: 0,
    wLx: 0,
    wLz: 0,
    wLd: 0,
    wRx: 0,
    wRz: 0,
    wRd: 0
  };

  const _state = {
    slitDist: 0,
    hideExterior: false,
    hideInterior: false,
    tunnelWedge
  };

  function getGroupBounds(group) {
    if (!group || !LOCALIZED_INTERIOR_NAMES.has(group.name)) return null;
    if (intBoundsCache.has(group)) return intBoundsCache.get(group);
    const b = computeGroupXZBounds(group, 3.5);
    intBoundsCache.set(group, b);
    return b;
  }

  function passesWedge(bounds) {
    if (!bounds) return true;
    const sMaxX = ux >= 0 ? bounds.maxX : bounds.minX;
    const sMaxZ = uz >= 0 ? bounds.maxZ : bounds.minZ;
    if (sMaxX * ux + sMaxZ * uz - slitDotU >= -22.5) return true;
    const lx = tunnelWedge.wLx >= 0 ? bounds.maxX : bounds.minX;
    const lz = tunnelWedge.wLz >= 0 ? bounds.maxZ : bounds.minZ;
    if (tunnelWedge.wLx * lx + tunnelWedge.wLz * lz < tunnelWedge.wLd) return false;
    const rx = tunnelWedge.wRx >= 0 ? bounds.maxX : bounds.minX;
    const rz = tunnelWedge.wRz >= 0 ? bounds.maxZ : bounds.minZ;
    if (tunnelWedge.wRx * rx + tunnelWedge.wRz * rz < tunnelWedge.wRd) return false;
    return true;
  }

  function update(camera, isFlying = false) {
    const px = camera?.position?.x ?? 0;
    const py = camera?.position?.y ?? 0;
    const pz = camera?.position?.z ?? 0;

    const slitDist = Math.hypot(px - slitX, pz - slitZ);
    const camR = Math.hypot(px - cx, pz - cz);
    const portalActive = !isFlying && slitDist > 26 && py < 18;
    let hideExterior = portalActive && camR > rOut && pz > cliffFlankZ + 12;
    let hideInterior = portalActive && (camR < rIn || pz < cliffFlankZ - 14);

    tunnelWedge.active = false;
    let sCam = 0;

    if (!isFlying && hasSlitAxis && py < 18) {
      const dx = px - slitX;
      const dz = pz - slitZ;
      sCam = dx * ux + dz * uz;
      const latCam = dx * tx + dz * tz;
      const belowLintel = py < slitGround + 7.5;

      if (hideExterior) {
        outerApproachHidden = true;
        tunnelExtHidden = false;
      } else if (hideInterior) {
        outerApproachHidden = false;
        tunnelExtHidden = true;
      } else if (belowLintel) {
        // Keep interior culled while approaching outside/outer throat where cave-gleam fills the narrow slit (hysteresis 8.0..10.0m).
        const outerThresh = outerApproachHidden ? 8.0 : 10.0;
        if (camR > cliffRadius + 4 && pz > cliffFlankZ + 12 && sCam > outerThresh) {
          outerApproachHidden = true;
          hideExterior = true;
          tunnelExtHidden = false;
        } else {
          outerApproachHidden = false;
          // Inside tunnel: narrow horizontal portal wedge matching actual cave-passage S-curve rock walls.
          if (sCam <= 10.5 && sCam >= -23.6 && Math.abs(latCam) < 4.5) {
            const ds1 = sCam - (-24.8);
            let mMin = (-2.55 - latCam) / ds1;
            let mMax = (3.10 - latCam) / ds1;
            if (sCam > -20.2) {
              const ds1b = sCam - (-21.0);
              const a1b = (-1.18 - latCam) / ds1b;
              const b1b = (2.28 - latCam) / ds1b;
              if (a1b > mMin) mMin = a1b;
              if (b1b < mMax) mMax = b1b;
            }
            if (sCam > -16.0) {
              const ds2 = sCam - (-17.0);
              const a2 = (-0.64 - latCam) / ds2;
              const b2 = (2.08 - latCam) / ds2;
              if (a2 > mMin) mMin = a2;
              if (b2 < mMax) mMax = b2;
            }
            if (sCam > -10.5) {
              const ds2b = sCam - (-11.5);
              const a2b = (-0.84 - latCam) / ds2b;
              const b2b = (1.80 - latCam) / ds2b;
              if (a2b > mMin) mMin = a2b;
              if (b2b < mMax) mMax = b2b;
            }
            if (sCam > -5.5) {
              const ds3 = sCam - (-6.5);
              const a3 = (-1.28 - latCam) / ds3;
              const b3 = (1.32 - latCam) / ds3;
              if (a3 > mMin) mMin = a3;
              if (b3 < mMax) mMax = b3;
            }
            if (mMin >= mMax) {
              const mid = (mMin + mMax) * 0.5;
              mMin = mid - 0.08;
              mMax = mid + 0.08;
            }
            mMin -= 0.022;
            mMax += 0.022;
            if (mMax - mMin < 5.0) {
              const wLx = tx + mMin * ux;
              const wLz = tz + mMin * uz;
              const wRx = -tx - mMax * ux;
              const wRz = -tz - mMax * uz;
              tunnelWedge.active = true;
              tunnelWedge.sCam = sCam;
              tunnelWedge.wLx = wLx;
              tunnelWedge.wLz = wLz;
              tunnelWedge.wLd = wLx * px + wLz * pz;
              tunnelWedge.wRx = wRx;
              tunnelWedge.wRz = wRz;
              tunnelWedge.wRd = wRx * px + wRz * pz;
            }
          }

          // Deep inside tunnel facing inward (or just past inner mouth facing into valley): outer mouth is behind player.
          let lookOutDot = 1;
          if (camera && typeof camera.getWorldDirection === 'function') {
            camera.getWorldDirection(_tmpCamDir);
            lookOutDot = _tmpCamDir.x * ux + _tmpCamDir.z * uz;
          }
          const extSThresh = tunnelExtHidden ? 10.5 : 9.5;
          const extDotThresh = tunnelExtHidden ? 0.15 : 0.05;
          if (
            (sCam < extSThresh && Math.abs(latCam) < 4.5 && lookOutDot < extDotThresh) ||
            (sCam < -23.5 && lookOutDot < extDotThresh)
          ) {
            tunnelExtHidden = true;
            hideInterior = true;
          } else {
            tunnelExtHidden = false;
          }
        }
      } else {
        outerApproachHidden = false;
        tunnelExtHidden = false;
      }
    } else {
      outerApproachHidden = hideExterior;
      tunnelExtHidden = hideInterior;
    }

    for (let i = 0; i < intList.length; i++) {
      const grp = intList[i];
      if (hideExterior) {
        grp.visible = false;
      } else if (tunnelWedge.active) {
        if (grp.name === 'people' && sCam > -5.5) {
          grp.visible = false;
        } else if (grp.name === 'fauna' && sCam > -6.5) {
          grp.visible = false;
        } else if (grp.name === 'house-interiors' && sCam > -15.0) {
          grp.visible = false;
        } else if (grp.name === 'easter-eggs' && sCam > -8.0) {
          grp.visible = false;
        } else {
          grp.visible = passesWedge(getGroupBounds(grp));
        }
      } else {
        grp.visible = true;
      }
    }
    for (let i = 0; i < extList.length; i++) {
      extList[i].visible = !hideInterior;
    }
    for (let i = 0; i < condExtList.length; i++) {
      const item = condExtList[i];
      item.group.visible = !hideInterior && Boolean(item.isVisible?.());
    }

    _state.slitDist = slitDist;
    _state.hideExterior = hideExterior;
    _state.hideInterior = hideInterior;
    return _state;
  }

  function prewarm() {
    let count = 0;
    for (let i = 0; i < intList.length; i++) {
      if (getGroupBounds(intList[i])) count++;
    }
    return count;
  }

  return {
    interiorGroups: intList,
    exteriorGroups: extList,
    addInterior,
    addExterior,
    update,
    prewarm,
    getState: () => _state
  };
}
