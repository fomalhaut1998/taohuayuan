import foliageLod from '../data/foliage-lod.json' with { type: 'json' };
import {
  createFarBambooGeometry, createFarPineGeometry, createFarHillBambooGeometry,
  createFarBlossomTreeGeometry, createFarMapleGeometry, createFarCragGeometry,
  createFarShrubGeometry, createFarPeachTreeGeometry, createFarGrassGeometry,
  createFarMilletGeometry, syncLodVertexColors
} from './lod-geometries.js';

function profile(rule, build, splitY) {
  return {
    rule, build,
    syncGeometry: (source, geometry) => syncLodVertexColors(source, geometry, splitY ?? geometry.userData.splitY ?? 2.2)
  };
}

const hillsPine = profile(foliageLod.hillPines, createFarPineGeometry, 1.85);
const hillsBamboo = profile(foliageLod.hillBamboo, createFarHillBambooGeometry, 1.8);
const hillsCrag = profile(foliageLod.hillCrags, createFarCragGeometry, 0.25);
const farPeach = profile(foliageLod.farPeaches, createFarPeachTreeGeometry);
const profiles = new Map([
  ['bamboo', profile(foliageLod.villageBamboo, createFarBambooGeometry, 2.3)],
  ['outer-wilds-pines', hillsPine],
  ['valley-borderlands-pines', hillsPine],
  ['outer-wilds-bamboo', hillsBamboo],
  ['valley-borderlands-bamboo', hillsBamboo],
  ['outer-wilds-blossoms', profile(foliageLod.outerBlossoms, createFarBlossomTreeGeometry, 1.75)],
  ['valley-borderlands-blossoms', profile(foliageLod.valleyBlossoms, createFarBlossomTreeGeometry, 1.75)],
  ['outer-wilds-maples', profile(foliageLod.outerMaples, createFarMapleGeometry, 1.75)],
  ['outer-wilds-crags', hillsCrag],
  ['valley-borderlands-crags', hillsCrag],
  ['outer-wilds-tea-shrubs', profile(foliageLod.outerTea, createFarShrubGeometry, 0.05)],
  ['valley-borderlands-shrubs', profile(foliageLod.valleyShrubs, createFarShrubGeometry, 0.05)],
  ['grass-near', profile(foliageLod.grassNear, createFarGrassGeometry, 0.18)],
  ['grass', profile(foliageLod.grass, createFarGrassGeometry, 0.18)],
  ['qin-han-millet-crops', profile(foliageLod.millet, createFarMilletGeometry, 0.30)]
]);

// Queried once per source by the static compactor. Mixed baked scenery is not foliage.
export function getFoliageLod(mesh) {
  const name = mesh?.name;
  if (!name) return null;
  const entry = profiles.get(name) ?? (name.startsWith('tree-far-') ? farPeach : null);
  if (!entry) return null;
  const { rule, build, syncGeometry } = entry;
  return { geometry: build(mesh, rule.blades), distance: rule.distance, hysteresis: rule.hysteresis, syncGeometry };
}
