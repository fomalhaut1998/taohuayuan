import { Color } from 'three';
import inkLighting from '../data/ink-lighting.json' with { type: 'json' };

const { phaseStrength, seasonStrength, sun, hemiSky, hemiGround, intensityScale } = inkLighting;
const luminance = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

function unitLuminanceTint(hex) {
  const color = new Color(hex);
  const y = luminance(color);
  return y > 0 ? color.multiplyScalar(1 / y) : color.setRGB(1, 1, 1);
}

// Read the display palette once. Light colors use linear RGB (including HDR).
const warmSun = unitLuminanceTint(sun.tint);
const coolSky = unitLuminanceTint(hemiSky.tint);
const coolGround = unitLuminanceTint(hemiGround.tint);

function tintLight(out, base, tint, amount) {
  if (amount <= 0) { out.copy(base); return; }
  // Change hue without relighting neutral surfaces or brightening dusk shadows.
  const y = luminance(base);
  out.setRGB(
    base.r + (tint.r * y - base.r) * amount,
    base.g + (tint.g * y - base.g) * amount,
    base.b + (tint.b * y - base.b) * amount
  );
}

export function applyInkLightColors(lights, state, season) {
  if (!lights.sun && !lights.hemi) return;
  // Borrow the eased phase, season and clear-air/cloud weights. At night or
  // settled winter the overlay is absent; the original moonlight/snow wins.
  const phase = state.day * phaseStrength.day + state.dawn * phaseStrength.dawn + state.dusk * phaseStrength.dusk;
  const phen = season.spring * seasonStrength.spring + season.summer * seasonStrength.summer +
    season.autumn * seasonStrength.autumn + season.winter * seasonStrength.winter;
  const gate = Math.min(1, phen * state.twilightGate);
  const amount = Math.min(1, phase * gate);
  if (lights.sun) tintLight(lights.sun.color, state.sun, warmSun, sun.strength * amount);
  if (lights.hemi) {
    tintLight(lights.hemi.color, state.hemiSky, coolSky, hemiSky.strength * amount);
    tintLight(lights.hemi.groundColor, state.hemiGround, coolGround, hemiGround.strength * amount);
  }
  if (intensityScale && gate > 0) {
    const dayW = state.day || 0;
    const dawnW = state.dawn || 0;
    const duskW = state.dusk || 0;
    const sunDelta = (
      dayW * ((intensityScale.day?.sun ?? 1) - 1) +
      dawnW * ((intensityScale.dawn?.sun ?? 1) - 1) +
      duskW * ((intensityScale.dusk?.sun ?? 1) - 1)
    ) * gate;
    const hemiDelta = (
      dayW * ((intensityScale.day?.hemi ?? 1) - 1) +
      dawnW * ((intensityScale.dawn?.hemi ?? 1) - 1) +
      duskW * ((intensityScale.dusk?.hemi ?? 1) - 1)
    ) * gate;
    if (lights.sun) lights.sun.intensity *= 1 + sunDelta;
    if (lights.hemi) lights.hemi.intensity *= 1 + hemiDelta;
  }
}
