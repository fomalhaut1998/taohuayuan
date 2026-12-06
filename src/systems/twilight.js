// Visual-only defaults: never mutate world.json or logical time/weather settings.
// CSS colours are converted to linear RGB by the sky's existing THREE.Color.set.
const PALETTES = {
  dawn: {
    top: '#5E86BC',
    bottom: '#F4C8A2',
    fog: '#D6B8A4',
    cloud: '#FBE1CA',
    sun: '#FFD9A4',
    hemi: '#E6D2C5',
    hemiGround: '#8B986E',
    glow: '#FFC78A',
    glowI: 0.44,
    fogNear: 53,
    fogFar: 298,
    hillBlend: 0.43
  },
  dusk: {
    top: '#3B5182',
    bottom: '#EA9D74',
    fog: '#BE8E82',
    cloud: '#F3BCA0',
    sun: '#FFB37B',
    hemi: '#CFA9A2',
    hemiGround: '#747C62',
    glow: '#FF9B64',
    glowI: 0.52,
    fogNear: 55,
    fogFar: 294,
    hillBlend: 0.48
  }
};
export function applyTwilightPalette(target, timeId) {
  const p = PALETTES[timeId];
  if (!p) return;
  target.skyTop.set(p.top); target.skyBottom.set(p.bottom); target.fog.set(p.fog);
  target.cloud.set(p.cloud); target.sun.set(p.sun); target.hemiSky.set(p.hemi);
  if (p.hemiGround && target.hemiGround) target.hemiGround.set(p.hemiGround);
  target.glow.set(p.glow); target.glowI = p.glowI;
  if (Number.isFinite(p.fogNear)) target.fogNear = p.fogNear;
  if (Number.isFinite(p.fogFar)) target.fogFar = p.fogFar;
  if (Number.isFinite(p.hillBlend)) target.hillBlend = p.hillBlend;
}
export function twilightWeatherGate(cover, low, extinction) {
  const clearAir = Math.max(0, Math.min(1, 1 - extinction));
  return clearAir * Math.max(0, 1 - low * .85) * Math.max(0, 1 - Math.max(0, cover - .5) * .6);
}
