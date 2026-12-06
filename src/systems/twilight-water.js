import * as THREE from 'three';
import inkWater from '../data/ink-water.json' with { type: 'json' };
import { SKY_RADIANCE_GLSL } from './sky-radiance.js';
import { installWaterBed, WATER_BED_GLSL } from './water-bed.js';

// Both modes remain ordinary transparent Lambert draws, with no static-audit
// exemption. The default twilight path is unchanged; optional ink attributes
// are owned and restored by createWaterSurface without changing topology.
const installed = new WeakMap();
const PROJECT = '#include <project_vertex>';
const OUTPUT = '#include <opaque_fragment>';
const VARYING = 'varying vec3 vTwilightWaterPosition;\n';
const MAX_GAIN = 0.18;
const FRAGMENT = /* glsl */`
uniform float uTwilightWaterAmount;
uniform float uTwilightWaterClock;
uniform vec3 uTwilightWaterDirection;
uniform vec3 uTwilightWaterColor;
varying vec3 vTwilightWaterPosition;

// Scalar, guarded math also permits a focused numeric oracle of this exact GLSL.
// p and eye are world-space: projection, geometry and existing CPU waves are not
// touched. The small analytic normal only controls fragment highlights.
float twilightWaterGain(vec3 p, vec3 eye, vec3 sun, float clock) {
  float dx = eye.x - p.x;
  float dy = eye.y - p.y;
  float dz = eye.z - p.z;
  float horizontal2 = dx * dx + dz * dz;
  float sunHorizontal2 = sun.x * sun.x + sun.z * sun.z;
  if (horizontal2 < 0.000001 || sunHorizontal2 < 0.000001 || dy <= 0.0 || sun.y <= 0.0) return 0.0;
  float facing = -(dx * sun.x + dz * sun.z) / sqrt(horizontal2 * sunHorizontal2);
  float path = smoothstep(0.25, 0.90, facing);
  if (path <= 0.0) return 0.0;
  float distance = sqrt(horizontal2 + dy * dy);
  float hx = dx / distance + sun.x;
  float hy = dy / distance + sun.y;
  float hz = dz / distance + sun.z;
  float half2 = max(hx * hx + hy * hy + hz * hz, 0.000001);
  float nx = 0.11 * sin(p.z * 2.1 + sin(p.x * 0.45) * 1.6 + clock * 1.3) + 0.065 * sin(p.x * 3.4 - p.z * 1.1 - clock * 0.85);
  float nz = 0.10 * cos(p.x * 1.9 + cos(p.z * 0.52) * 1.5 + clock * 0.9) + 0.048 * sin(p.z * 3.9 + p.x * 1.7 + clock * 1.65);
  float normal2 = nx * nx + 1.0 + nz * nz;
  float specular = pow(clamp((nx * hx + hy + nz * hz) / sqrt(normal2 * half2), 0.0, 1.0), 68.0);
  float wA = sin(p.x * 1.35 + p.z * 3.65 + sin(p.x * 0.58 - p.z * 0.44) * 2.1 + clock * 1.65);
  float wB = cos(p.x * 2.85 - p.z * 2.25 + cos(p.z * 0.72 + p.x * 0.42) * 1.8 - clock * 1.20);
  float wC = sin(p.x * 5.10 + p.z * 6.20 - clock * 2.25);
  float fleck = 0.46 * wA + 0.36 * wB + 0.18 * wC;
  float ripple = smoothstep(0.22, 0.78, 0.5 + 0.5 * fleck);
  return 0.18 * path * specular * ripple;
}
`;
const ADD_LIGHT = /* glsl */`
// Zero amount bypasses the addition entirely: settled day/night keep the
// original Lambert output (including its existing appearance/texture/alpha).
if (uTwilightWaterAmount > 0.0) {
  outgoingLight += uTwilightWaterColor * (uTwilightWaterAmount * twilightWaterGain(
    vTwilightWaterPosition, cameraPosition, uTwilightWaterDirection, uTwilightWaterClock));
}
`;

const unit = value => Math.max(0, Math.min(1, value));


// Shared by stream and pond: shader-only reflection, no new draw or texture.
const MAX_REFLECTORS = 8;
const INK_VARYINGS = 'varying vec4 vInkBedA;\nvarying vec4 vInkBedB;\n';
const INK_VERTEX = 'attribute vec4 inkWaterDepth;\nattribute vec4 inkWaterProfile;\n' + INK_VARYINGS;
const INK_FRAGMENT = /* glsl */`
uniform float uInkWaterClock;
uniform float uInkWaterKind;
uniform float uInkWaterDepthScale;
uniform float uInkWaterMix;
uniform float uInkWaterRipple;
uniform float uInkWaterContrast;
uniform vec3 uInkWaterShallow;
uniform vec3 uInkWaterDeep;
uniform vec3 uInkSkyTop;
uniform vec3 uInkSkyHorizon;
uniform vec3 uInkSkyCloud;
uniform vec4 uInkCloudDeck; // cover, softness, low deck, weather-weighted opacity
uniform float uInkCloudClock;
uniform vec4 uInkShore; // shallow depth, alpha floor, wash depth, wash gain
uniform float uInkStrokeGain;
uniform vec3 uInkSilColor;
uniform vec4 uInkReflParams;
uniform vec2 uInkReflStretch;
uniform int uInkReflectCount;
uniform vec4 uInkReflectPos[8];
uniform vec4 uInkReflectShape[8];
float inkWaterFbm2(vec2 p) {
  return cnoise(p) * 0.64 + cnoise(p * 2.07 + vec2(5.3, 1.7)) * 0.36;
}
float inkShoalAlpha(float depth, float viewCos, float shallowDepth, float floorAlpha) {
  float grazing = 1.0 - smoothstep(0.06, 0.64, viewCos);
  float nearAlpha = mix(floorAlpha, 1.0, grazing * 0.58);
  return mix(nearAlpha, 1.0, smoothstep(0.02, shallowDepth, depth));
}
float inkShoreWash(float depth, float washDepth, float grain) {
  float reach = washDepth * mix(0.69, 1.22, grain);
  float inside = smoothstep(-0.03, 0.055, depth);
  return inside * (1.0 - smoothstep(0.08, reach, depth)) * mix(0.48, 1.0, grain);
}
float inkWaterLines(vec2 p) {
  vec2 flowWarp = vec2(
    cnoise(p * 0.28 + vec2(1.4, -uInkWaterClock * 0.24)),
    cnoise(p * 0.28 + vec2(-6.3, 3.8 - uInkWaterClock * 0.19))
  ) - 0.5;
  vec2 wp = p + flowWarp * 2.55;
  float phase = dot(wp, vec2(1.15, 4.35)) + 1.42 * sin(dot(wp, vec2(0.84, -0.54)) - uInkWaterClock * 0.50) - uInkWaterClock * 1.36;
  float crest = smoothstep(0.68, 0.97, 0.5 + 0.5 * sin(phase));
  float resolved = 1.0 - smoothstep(0.68, 2.2, fwidth(phase));
  float broken = smoothstep(0.32, 0.80, cnoise(wp * vec2(0.56, 0.44) + vec2(0.0, -uInkWaterClock * 0.16)));
  return (crest - 0.26) * resolved * broken;
}
float inkWaterFlow(vec3 p) {
  float wWarp = cnoise(p.xz * 0.24 + vec2(0.0, -uInkWaterClock * 0.18)) - 0.5;
  return 0.52 * sin(p.x * 0.42 + p.z * 0.58 + wWarp * 2.4 - uInkWaterClock)
       + 0.33 * sin(p.x * -0.78 + p.z * 1.18 - wWarp * 1.8 - uInkWaterClock * 0.68)
       + 0.15 * cos(p.x * 1.85 + p.z * 2.15 + uInkWaterClock * 1.25);
}
float inkCasterMask(vec3 p, vec2 hDir, float effSlope, vec4 rPos, vec4 rShape) {
  vec2 rel = rPos.xz - p.xz;
  float t = dot(rel, hDir);
  if (t <= 0.35 || t >= 48.0) return 0.0;
  vec2 closest = p.xz + hDir * t - rPos.xz;
  float latSigned = closest.x * (-hDir.y) + closest.y * hDir.x;
  float lat = abs(latSigned);
  float rad = max(rPos.w, 0.35);
  if (lat > rad * 1.45) return 0.0;
  float h = max(rShape.x, 0.5);
  float bankSetback = clamp((rPos.y - p.y) * 5.6, 0.0, t * 0.72);
  float localY = (t - bankSetback) * effSlope;
  if (localY < -0.12 || localY > h * 1.06) return 0.0;
  float uY = clamp(localY / h, 0.0, 1.0);
  float kind = rShape.y;
  float mask = 0.0;
  if (kind > 0.5 && kind < 1.5) {
    float posts = (1.0 - smoothstep(0.11, 0.34, abs(lat - rad * 0.72))) * (1.0 - smoothstep(0.58, 0.64, uY)) * 0.86;
    float tableCore = (1.0 - smoothstep(0.10, 0.42, lat)) * (1.0 - smoothstep(0.24, 0.34, uY)) * 0.45;
    float tieBeam = smoothstep(0.51, 0.58, uY) * (1.0 - smoothstep(0.60, 0.65, uY)) * (1.0 - smoothstep(rad * 0.76, rad * 0.96, lat)) * 0.82;
    float roofT = clamp((uY - 0.56) / 0.44, 0.0, 1.0);
    float roofHalf = rad * mix(1.20, 0.14, pow(roofT, 0.80));
    float roof = (1.0 - smoothstep(roofHalf * 0.76, roofHalf * 1.06, lat)) * smoothstep(0.53, 0.60, uY) * (1.0 - smoothstep(0.95, 1.05, uY));
    mask = max(max(posts, tableCore), max(tieBeam, roof));
  } else if (kind >= 1.5 && kind < 2.5) {
    float sway = sin(uY * 2.5 + uInkWaterClock * 0.42 + rPos.x * 0.3) * 0.16 * uY * uY * rad;
    float shifted = latSigned - sway;
    float comb = 0.5 + 0.5 * cos(shifted * 8.2 + rPos.z * 1.7);
    float stalks = smoothstep(0.46, 0.90, comb) * (1.0 - smoothstep(rad * 0.58, rad * 1.02, abs(shifted))) * (1.0 - smoothstep(0.88, 1.02, uY)) * 0.80;
    float leafR = rad * (0.98 - 0.34 * abs(uY - 0.74) / 0.30);
    float leaves = (1.0 - smoothstep(leafR * 0.52, leafR * 1.12, abs(shifted))) * smoothstep(0.44, 0.60, uY) * (1.0 - smoothstep(0.94, 1.05, uY)) * (0.70 + 0.30 * sin(shifted * 5.4 + localY * 4.2));
    mask = max(stalks, leaves);
  } else if (kind >= 2.5) {
    float wall = (1.0 - smoothstep(rad * 0.76, rad * 0.95, lat)) * (1.0 - smoothstep(0.56, 0.62, uY)) * 0.72;
    float rHalf = rad * mix(1.12, 0.16, clamp((uY - 0.56) / 0.44, 0.0, 1.0));
    float gable = (1.0 - smoothstep(rHalf * 0.78, rHalf * 1.05, lat)) * smoothstep(0.54, 0.61, uY) * (1.0 - smoothstep(0.95, 1.04, uY)) * 0.88;
    mask = max(wall, gable);
  } else {
    float trunk = (1.0 - smoothstep(rad * 0.10, rad * 0.24, lat)) * (1.0 - smoothstep(0.50, 0.60, uY)) * 0.72;
    vec2 crownD = vec2(lat / (rad * 1.06), (uY - 0.68) / 0.35);
    float droop = 0.78 + 0.22 * sin(latSigned * 6.2 - uInkWaterClock * 0.48);
    float crown = (1.0 - smoothstep(0.60, 1.08, length(crownD))) * smoothstep(0.32, 0.46, uY) * droop * 0.88;
    mask = max(trunk, crown);
  }
  float distFade = 1.0 - smoothstep(26.0, 46.0, t);
  return mask * rShape.z * distFade;
}
`;
const INK_NOON = /* glsl */`
uniform float uInkDayWeight;
uniform vec4 uInkNoon;
uniform vec4 uInkMoonSheen;
uniform vec4 uInkSunGlint;
uniform vec3 uInkSunTint;
uniform vec4 uInkBankTint;
// Day-weighted noon brushwork: deeper mid-channel read and a foam line that
// hugs the true bank. day=0 reproduces the legacy formulas exactly.
float inkNoonDepth(float depth, float bank, float day, float clarity) {
  float d = clamp(depth / max(0.2, 1.0 - day * clarity), 0.0, 1.0);
  return d * (1.0 - smoothstep(0.38, 1.0, bank));
}
float inkNoonFoam(float bank, float wave, float day, float foamEdge) {
  float edge = mix(0.76, foamEdge, day);
  return smoothstep(edge, 0.99, bank) * smoothstep(0.16, 0.88, wave) * 0.16;
}
`;
const INK_COLOR = /* glsl */`
// Keep locals away from independent fog/seasonal Lambert hooks.
float inkWaterShoal;
float inkMeniscus = 1.0;
vec2 inkWaterSlopes;
vec3 inkWaterSkyMirror = vec3(0.0);
float inkWaterSkyWeight = 0.0;
vec3 inkDaySparkle = vec3(0.0);
{
  vec2 inkWaterXZ = vTwilightWaterPosition.xz;
  float inkBedY = uInkWaterKind > 0.5 ? inkRiverBed(vInkBedA, vInkBedB) : inkPondBed(vInkBedA, vInkBedB);
  float inkSignedDepth = vTwilightWaterPosition.y - inkBedY;
  float inkBank = 1.0 - smoothstep(0.0, uInkShore.z * 2.8, inkSignedDepth);
  float inkDepth = inkNoonDepth(inkSignedDepth / uInkWaterDepthScale, inkBank, uInkDayWeight, uInkNoon.x);
  vec3 inkTint = mix(uInkWaterShallow, uInkWaterDeep, inkDepth);
  diffuseColor.rgb = mix(diffuseColor.rgb, inkTint, uInkWaterMix);
  float inkWavelet = inkWaterFlow(vTwilightWaterPosition);
  float inkStroke = inkWaterLines(inkWaterXZ);
  float inkShoalFoam = inkNoonFoam(inkBank, inkWavelet, uInkDayWeight, uInkNoon.y);
  // 弱化程序化画布横纹的机械条带感，强化有机流动水波与浅滩透底鹅卵石微斑
  diffuseColor.rgb = mix(diffuseColor.rgb, inkTint, uInkWaterMix * 0.24);
  diffuseColor.rgb *= 1.0 + uInkStrokeGain * (uInkWaterContrast * inkWavelet * 0.48 + 0.085 * inkStroke);
  float inkShoreNoise = inkWaterFbm2(inkWaterXZ * 0.88 + vec2(0.0, -uInkWaterClock * 0.14));
  float inkPebbleZone = smoothstep(0.02, 0.16, inkSignedDepth) * (1.0 - smoothstep(0.26, 0.62, inkSignedDepth));
  float inkPebble = smoothstep(0.56, 0.86, cnoise(inkWaterXZ * 3.65 + vec2(inkShoreNoise * 1.2, -inkShoreNoise * 0.9)));
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(uInkWaterShallow * 0.86, vec3(0.56, 0.54, 0.45), 0.46), inkPebble * inkPebbleZone * 0.28 * uInkWaterMix);
  float inkShoreLap = smoothstep(0.03, 0.12, inkSignedDepth) * (1.0 - smoothstep(0.15, 0.38, inkSignedDepth)) * smoothstep(0.42, 0.78, inkShoreNoise + 0.18 * inkWavelet);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.94, 0.92), clamp(inkShoalFoam * 0.68 + inkShoreLap * 0.22, 0.0, 0.55) * uInkWaterMix);
  float inkEdge = inkShoreWash(inkSignedDepth, uInkShore.z, cnoise(inkWaterXZ * 0.43));
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(uInkWaterDeep, uInkSilColor, 0.56), inkEdge * uInkShore.w);

  vec3 inkToEye = cameraPosition - vTwilightWaterPosition;
  vec3 inkV = inkToEye * inversesqrt(max(dot(inkToEye, inkToEye), 0.0001));
  float inkHoriz2 = dot(inkToEye.xz, inkToEye.xz);
  inkWaterShoal = inkShoalAlpha(inkSignedDepth, abs(inkV.y), uInkShore.x, uInkShore.y);
  inkMeniscus = smoothstep(-0.02, 0.24 + inkShoreNoise * 0.24, inkSignedDepth);
  float rw1 = sin(inkWaterXZ.x * 2.15 + inkWaterXZ.y * 1.65 - uInkWaterClock * 1.18);
  float rw2 = cos(inkWaterXZ.x * 1.45 - inkWaterXZ.y * 2.35 + uInkWaterClock * 0.86);
  inkWaterSlopes = vec2(rw1 * 0.64 + inkWavelet * 0.22, rw2 * 0.64 - inkWavelet * 0.18);

  // Shallow clear-water sun caustics (pond & shallow shoals in clear daytime)
  if (uInkSunGlint.w > 0.01 && inkSignedDepth > 0.03) {
    float causticZone = (1.0 - inkDepth * 0.85) * smoothstep(0.03, 0.26, inkSignedDepth);
    vec2 cUV = inkWaterXZ * 0.62;
    float ca1 = inkWaterFbm2(cUV + vec2(uInkWaterClock * 0.28, -uInkWaterClock * 0.22));
    float ca2 = inkWaterFbm2(cUV * 1.45 + vec2(-uInkWaterClock * 0.24, uInkWaterClock * 0.31) + vec2(ca1 * 0.9, -ca1 * 0.7));
    float causticWeb = pow(clamp(1.0 - abs(ca1 - ca2) * 3.1, 0.0, 1.0), 2.4) * smoothstep(0.32, 0.76, ca1 + ca2 - 0.35);
    diffuseColor.rgb += uInkSunTint * (causticWeb * causticZone * uInkSunGlint.w * 0.16);
  }

  // Stream bank blossom/foliage color reflection (e.g. spring peach-pink mirror along Wuling banks)
  if (uInkWaterKind > 0.5 && uInkBankTint.w > 0.005) {
    float groveBand = smoothstep(-10.0, 24.0, inkWaterXZ.y);
    float bankReach = smoothstep(0.04, 0.68, inkBank) * (1.0 - smoothstep(0.93, 1.0, inkBank) * 0.38);
    float mirrorPatch = smoothstep(0.24, 0.78, inkWaterFbm2(vec2(inkWaterXZ.x * 0.32 + rw1 * 0.26, inkWaterXZ.y * 0.12 - uInkWaterClock * 0.14)));
    float rippleSlice = 0.58 + 0.42 * sin(inkWaterXZ.y * 3.6 + inkWaterXZ.x * 0.9 + rw1 * 1.8 - uInkWaterClock * 1.35);
    float bankRefl = groveBand * bankReach * (0.48 + 0.52 * mirrorPatch) * rippleSlice * uInkBankTint.w;
    diffuseColor.rgb = mix(diffuseColor.rgb, uInkBankTint.rgb, clamp(bankRefl, 0.0, 0.52));
  }

  if (inkToEye.y > 0.001) {
    // Reflect against the same small, world-space wave slope used for lighting.
    // A vertical view sees the zenith; only the directional glints need XZ.
    vec3 mirrorN = normalize(vec3(inkWaterSlopes.x * uInkReflParams.w, 1.0, inkWaterSlopes.y * uInkReflParams.w));
    vec3 ray = reflect(-inkV, mirrorN);
    float calmMirror = mix(1.0, 0.69, uInkWaterKind);
    float fresnel = (0.30 + 0.70 * pow(1.0 - clamp(inkV.y, 0.0, 1.0), 2.3)) * calmMirror;
    inkWaterSkyMirror = mix(uInkSkyHorizon, uInkSkyTop, skyGradientWeight(ray.y));
    float cloudVis = skyCloudVisibility(ray.y, uInkCloudDeck.z, uInkCloudDeck.w);
    if (cloudVis > 0.002 && uInkReflParams.y > 0.0) {
      vec2 warp;
      vec2 cloudUV = skyCloudDeck(ray, uInkCloudClock, warp);
      float thr = skyCloudThreshold(uInkCloudDeck.x);
      float soft = max(0.085, uInkCloudDeck.y * 1.45);
      float cloudVeil = smoothstep(thr - soft, thr + soft, skyCloudMacro(cloudUV)) * cloudVis;
      inkWaterSkyMirror = mix(inkWaterSkyMirror, uInkSkyCloud, clamp(cloudVeil * uInkReflParams.y, 0.0, 0.65));
    }
    // Tinted sky reflection near spring peach stream banks keeps blossoms glowing even at grazing angles
    if (uInkWaterKind > 0.5 && uInkBankTint.w > 0.005) {
      float groveSky = smoothstep(-10.0, 24.0, inkWaterXZ.y) * smoothstep(0.08, 0.72, inkBank);
      inkWaterSkyMirror = mix(inkWaterSkyMirror, mix(inkWaterSkyMirror, uInkBankTint.rgb, 0.72), groveSky * uInkBankTint.w * 0.65);
    }
    inkWaterSkyWeight = min(0.58, uInkReflParams.x * fresnel) * mix(0.67, 1.0, inkWaterShoal);
    if (uInkSunGlint.w > 0.005) {
      vec3 sunL = normalize(uInkSunGlint.xyz);
      vec3 halfV = normalize(inkV + sunL);
      float sparkleDist = length(inkToEye);
      float distSoft = 1.0 - smoothstep(130.0, 290.0, sparkleDist);
      // Fine anisotropic sunlit water-crest needles (细碎粼粼波光, no large oval blobs)
      vec2 spUV = vec2(inkWaterXZ.x * 2.15, inkWaterXZ.y * 4.40);
      float spF1 = inkWaterFbm2(spUV + vec2(uInkWaterClock * 0.62, -uInkWaterClock * 0.95));
      float spF2 = inkWaterFbm2(spUV * vec2(1.95, 2.35) + vec2(-uInkWaterClock * 0.78, uInkWaterClock * 1.12) + vec2(spF1 * 1.15, -spF1 * 0.85));
      float spWave = 0.5 + 0.5 * sin(inkWaterXZ.y * 9.5 + inkWaterXZ.x * 2.2 + spF1 * 4.2 - uInkWaterClock * 2.6);
      float spResolve = 1.0 - smoothstep(0.55, 2.1, fwidth(inkWaterXZ.y * 4.4));
      vec3 crispN = normalize(vec3(
        inkWaterSlopes.x * 0.14 + (spF1 - 0.5) * 0.34 + (spF2 - 0.5) * 0.24,
        1.0,
        inkWaterSlopes.y * 0.14 + (spF2 - 0.5) * 0.36 - (spF1 - 0.5) * 0.20
      ));
      float ndh = max(dot(crispN, halfV), 0.0);
      float sunCorridor = pow(ndh, 52.0) * 0.24 + pow(ndh, 220.0) * 0.95;
      float crestNeedle = smoothstep(0.76, 0.97, spWave) * smoothstep(0.60, 0.86, spF1 * 0.45 + spF2 * 0.55);
      float fineTwinkle = smoothstep(0.78, 0.96, spF2) * smoothstep(0.62, 0.88, spF1) * spResolve;
      float shimmerEnv = 0.42 + 0.58 * fresnel;
      float glintTotal = (sunCorridor * (0.35 + 0.65 * crestNeedle) + (fineTwinkle * 0.58 + crestNeedle * 0.28) * shimmerEnv)
        * uInkSunGlint.w * distSoft * mix(0.55, 1.0, inkWaterShoal);
      inkDaySparkle = uInkSunTint * clamp(glintTotal, 0.0, 1.10);
    }
    if (inkHoriz2 > 0.0001) {
      float inkInvHoriz = inversesqrt(inkHoriz2);
      float inkHoriz = inkHoriz2 * inkInvHoriz;
      vec2 inkViewXZ = -inkToEye.xz * inkInvHoriz;
      if (uInkMoonSheen.w > 0.005) {
        // 晴夜月色碎银：基于二维值噪声 FBM 的横向拉丝水纹银光（绝无周期棋盘格），白昼/晨暮严格归零
        vec3 mDir = normalize(uInkMoonSheen.xyz);
        vec2 viewXZ = inkViewXZ;
        vec2 acrossXZ = vec2(-viewXZ.y, viewXZ.x);
        vec2 moonXZ = normalize(mDir.xz + vec2(0.0001));
        float mCorridor = smoothstep(0.24, 0.94, dot(viewXZ, moonXZ));
        vec2 mp = vTwilightWaterPosition.xz;
        vec2 rUV = vec2(dot(mp, acrossXZ) * 0.34, dot(mp, viewXZ) * 1.42);
        float f1 = inkWaterFbm2(rUV + vec2(uInkWaterClock * 0.16, -uInkWaterClock * 0.38));
        float f2 = inkWaterFbm2(rUV * vec2(1.75, 2.25) + vec2(-uInkWaterClock * 0.24, uInkWaterClock * 0.52) + vec2(f1 * 1.35, -f1 * 0.85));
        float silverThread = smoothstep(0.54, 0.88, f1 * 0.46 + f2 * 0.54);
        float fineGlint = smoothstep(0.68, 0.94, f2) * mCorridor;
        float calmSilver = (0.14 + 0.86 * mCorridor) * (0.35 + 0.65 * fresnel);
        float mPath = (fineGlint * 0.52 + silverThread * calmSilver * 0.34 + mCorridor * fresnel * 0.09) * uInkMoonSheen.w;
        diffuseColor.rgb += vec3(0.58, 0.73, 0.87) * clamp(mPath, 0.0, 0.34);
      }
      if (uInkReflectCount > 0 && uInkWaterKind < 0.5) {
        vec2 rawRay = inkViewXZ;
        vec2 perpRay = vec2(-rawRay.y, rawRay.x);
        vec2 hDir = normalize(rawRay + perpRay * (rw1 * 0.65 + rw2 * 0.35) * uInkReflParams.w);
        float viewSlope = inkToEye.y / max(inkHoriz, 0.5);
        float effSlope = max(0.05, viewSlope * uInkReflStretch.x + uInkReflStretch.y + (rw2 * 0.5 + inkWavelet * 0.25) * uInkReflParams.w * 0.55);
        float sil = 0.0;
        for (int i = 0; i < 8; i++) {
          if (i >= uInkReflectCount) break;
          sil = max(sil, inkCasterMask(vTwilightWaterPosition, hDir, effSlope, uInkReflectPos[i], uInkReflectShape[i]));
        }
        float reedAng = atan(vTwilightWaterPosition.z + 152.0, vTwilightWaterPosition.x - 68.0);
        float reedComb = smoothstep(0.54, 0.92, 0.5 + 0.5 * sin(reedAng * 26.0 + rw1 * 1.8));
        float reedRim = smoothstep(0.72, 0.98, inkBank) * reedComb * 0.54;
        float waveStroke = 0.74 + 0.26 * sin(vTwilightWaterPosition.z * 5.8 + vTwilightWaterPosition.x * 2.1 - uInkWaterClock * 1.6);
        float inkWash = clamp(max(sil, reedRim) * waveStroke * uInkReflParams.z, 0.0, 0.54);
        diffuseColor.rgb = mix(diffuseColor.rgb, uInkSilColor, inkWash);
        inkWaterSkyWeight *= 1.0 - inkWash;
      }
    }
  }
}
`;
const INK_ALPHA = 'diffuseColor.a *= inkWaterShoal;\ndiffuseColor.a *= inkMeniscus;';
const INK_NORMAL = /* glsl */`
vec3 inkRipple = vec3(inkWaterSlopes.x, 0.0, inkWaterSlopes.y);
normal = normalize(normal + mat3(viewMatrix) * (inkRipple * uInkWaterRipple));
`;
// Reflected radiance is already lit by the sky, not Lambert-lit a second time.
const INK_OUTPUT = 'outgoingLight = mix(outgoingLight, inkWaterSkyMirror, inkWaterSkyWeight);\noutgoingLight += inkDaySparkle;\n';


// Use instead of, not in addition to, createTwilightWater on a given material.
export function createWaterSurface(mesh, sky, options = {}) {
  return createTwilightWater(mesh, sky, { ...options, inkSurface: true });
}

export function createTwilightWater(mesh, sky, options = {}) {
  let disposed = false;
  let enabled = false;
  let compileCount = 0;
  const uniforms = {
    uTwilightWaterAmount: { value: 0 },
    uTwilightWaterClock: { value: 0 },
    uTwilightWaterDirection: { value: new THREE.Vector3(0, 1, 0) },
    uTwilightWaterColor: { value: new THREE.Color().setRGB(1, 0.55, 0.22) },
  };
  const material = mesh?.material;
  const valid = mesh?.isMesh === true && !mesh.isInstancedMesh &&
    mesh.geometry?.attributes?.position && material?.isMeshLambertMaterial === true &&
    typeof material.onBeforeCompile === 'function' &&
    typeof material.customProgramCacheKey === 'function' && !installed.has(material);
  let previousHook, previousKey, hook, key, record, inkInputs;
  let reflectorCount = 0;
  const inkConfig = options.config?.surface || inkWater.surface;
  const shoreConfig = { ...inkWater.shore, ...options.config?.shore };
  const noon = inkWater.noon;
  const reflConfig = { ...(inkWater.reflection || {}), ...(options.config?.reflection || {}) };
  const baseSilColor = new THREE.Color(reflConfig.inkColor || '#233733');
  if (valid && options.inkSurface === true) {
    inkInputs = installWaterBed(mesh, options);
    const reflectPos = Array.from({ length: MAX_REFLECTORS }, () => new THREE.Vector4());
    const reflectShape = Array.from({ length: MAX_REFLECTORS }, () => new THREE.Vector4());
    const rawReflectors = Array.isArray(options.reflectors) ? options.reflectors : [];
    for (let i = 0; i < rawReflectors.length && reflectorCount < MAX_REFLECTORS; i++) {
      const r = rawReflectors[i];
      if (!r || ![r.x, r.y, r.z].every(Number.isFinite)) continue;
      reflectPos[reflectorCount].set(r.x, r.y, r.z, Math.max(0.35, Number(r.radius) || 1.6));
      reflectShape[reflectorCount].set(
        Math.max(0.6, Number(r.height) || 3.6),
        Number.isFinite(r.kind) ? r.kind : 0,
        unit(Number.isFinite(r.shade) ? r.shade : 0.88),
        0
      );
      reflectorCount++;
    }
    Object.assign(uniforms, {
      uInkWaterClock: { value: 0 }, uInkWaterKind: { value: inkInputs.isStream ? 1 : 0 },
      uInkWaterDepthScale: { value: Math.max(0.1, inkConfig.depthScale) },
      uInkWaterMix: { value: unit(inkConfig.mix) }, uInkWaterRipple: { value: inkConfig.rippleAmplitude },
      uInkWaterContrast: { value: inkConfig.contrast },
      uInkShore: { value: new THREE.Vector4(
        Math.max(0.12, shoreConfig.shallowDepth), unit(shoreConfig.alphaFloor),
        Math.max(0.14, shoreConfig.washDepth), unit(shoreConfig.washGain)
      ) },
      uInkStrokeGain: { value: unit(shoreConfig.strokeGain) },
      uInkDayWeight: { value: 0 },
      uInkNoon: { value: new THREE.Vector4(
        unit(inkWater.noon?.clarity ?? 0.55),
        unit(inkWater.noon?.foamEdge ?? 0.86),
        unit(inkWater.noon?.silhouetteBoost ?? 0.14),
        unit(inkWater.noon?.stretchScale ?? 0.82)
      ) },
      uInkMoonSheen: { value: new THREE.Vector4(0.32, 0.62, 0.71, 0) },
      uInkSunGlint: { value: new THREE.Vector4(0.44, 0.72, 0.39, 0) },
      uInkSunTint: { value: new THREE.Color('#FFF4D6') },
      uInkBankTint: { value: new THREE.Vector4(0.95, 0.63, 0.71, 0.42) },
      uInkWaterShallow: { value: new THREE.Color(inkConfig.shallow) }, uInkWaterDeep: { value: new THREE.Color(inkConfig.deep) },
      uInkSkyTop: { value: new THREE.Color('#B8D0DD') },
      uInkSkyHorizon: { value: new THREE.Color('#E8ECE0') },
      uInkSkyCloud: { value: new THREE.Color('#F3F2ED') },
      uInkCloudDeck: { value: new THREE.Vector4(0.4, 0.10, 0, 0) },
      uInkCloudClock: { value: 0 },
      uInkSilColor: { value: baseSilColor.clone() },
      uInkReflParams: { value: new THREE.Vector4(
        unit(reflConfig.skyStrength ?? 0.24),
        unit(reflConfig.cloudStrength ?? 0.17),
        unit(reflConfig.silhouetteStrength ?? 0.34),
        Math.max(0, reflConfig.rippleDistort ?? 0.055)
      ) },
      uInkReflStretch: { value: new THREE.Vector2(
        Math.max(0.5, reflConfig.verticalStretch ?? 1.65),
        Math.max(0, reflConfig.slopeBias ?? 0.085)
      ) },
      uInkReflectCount: { value: reflectorCount },
      uInkReflectPos: { value: reflectPos },
      uInkReflectShape: { value: reflectShape }
    });
  }
  if (valid) {
    previousHook = material.onBeforeCompile;
    previousKey = material.customProgramCacheKey;
    // Three's default key reads this.onBeforeCompile. Capture BEFORE wrapping,
    // not from inside our key, to avoid recursion and accidental cache drift.
    const baseKey = previousKey.call(material);
    hook = function (shader, renderer) {
      previousHook.call(this, shader, renderer);
      // A later owner may have captured this closure before we were disposed.
      if (disposed) return;
      if (!shader.vertexShader.includes(PROJECT) || !shader.fragmentShader.includes(OUTPUT)) return;
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = VARYING + shader.vertexShader.replace(PROJECT,
        PROJECT + '\nvTwilightWaterPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      const color = '#include <color_fragment>';
      const alpha = '#include <alphamap_fragment>';
      const normal = '#include <normal_fragment_maps>';
      const ink = inkInputs && shader.fragmentShader.includes(color) &&
        shader.fragmentShader.includes(alpha) && shader.fragmentShader.includes(normal);
      shader.fragmentShader = FRAGMENT + shader.fragmentShader.replace(OUTPUT,
        (ink ? INK_OUTPUT : '') + ADD_LIGHT + '\n' + OUTPUT);
      if (ink) {
        shader.vertexShader = INK_VERTEX + shader.vertexShader.replace(PROJECT,
          PROJECT + '\nvInkBedA = inkWaterDepth;\nvInkBedB = inkWaterProfile;');
        shader.fragmentShader = SKY_RADIANCE_GLSL + WATER_BED_GLSL + INK_VARYINGS + INK_FRAGMENT + INK_NOON + shader.fragmentShader
          .replace(color, color + '\n' + INK_COLOR)
          .replace(alpha, alpha + '\n' + INK_ALPHA)
          .replace(normal, normal + '\n' + INK_NORMAL);
      }
      compileCount++;
    };
    key = function () { return baseKey + '|twilight-water-v1' + (inkInputs ? '|ink-surface-v3' : ''); };
    record = { hook, key };
    installed.set(material, record);
    material.onBeforeCompile = hook;
    material.customProgramCacheKey = key;
    material.needsUpdate = true;
    enabled = true;
  }

  function syncInkReflection() {
    if (!inkInputs) return;
    const rain = unit(Number(sky?.rainIntensity) || 0);
    let night = sky?.timeId === 'night' ? 1 : 0;
    // The live view borrows sky-owned LINEAR Colors. Copy into our existing
    // uniforms, avoiding debug object/hex allocations and a color-space roundtrip.
    // Retain string snapshots for old/custom sky adapters.
    const live = typeof sky?.getAppearanceState === 'function' ? sky.getAppearanceState() : null;
    const app = live || (typeof sky?.getAppearance === 'function' ? sky.getAppearance() : null);
    if (app) {
      if (app.skyTop?.isColor) uniforms.uInkSkyTop.value.copy(app.skyTop);
      else if (typeof app.skyTop === 'string' && app.skyTop.length === 6) uniforms.uInkSkyTop.value.set('#' + app.skyTop);
      if (app.skyBottom?.isColor) uniforms.uInkSkyHorizon.value.copy(app.skyBottom);
      else if (typeof app.skyBottom === 'string' && app.skyBottom.length === 6) uniforms.uInkSkyHorizon.value.set('#' + app.skyBottom);
      if (app.cloudColor?.isColor) uniforms.uInkSkyCloud.value.copy(app.cloudColor);
      if (Number.isFinite(app.night)) night = unit(app.night);
    } else if (sky?.timeId === 'dusk') {
      uniforms.uInkSkyTop.value.set('#8D8AA6');
      uniforms.uInkSkyHorizon.value.set('#E2AC88');
    } else if (sky?.timeId === 'dawn') {
      uniforms.uInkSkyTop.value.set('#9DB7C6');
      uniforms.uInkSkyHorizon.value.set('#E8CFC2');
    } else if (night > 0.5) {
      uniforms.uInkSkyTop.value.set('#233244');
      uniforms.uInkSkyHorizon.value.set('#3A4D61');
    } else {
      uniforms.uInkSkyTop.value.set('#B8D0DD');
      uniforms.uInkSkyHorizon.value.set('#E8ECE0');
    }
    // The live dome already accounts for time, season and current weather.
    // Missing cloud data (legacy adapters) means just a sky gradient.
    uniforms.uInkCloudDeck.value.set(
      live?.cloudCover ?? 0.4, live?.cloudSoft ?? 0.10,
      live?.cloudLow ?? 0, live?.cloudOpacity ?? 0
    );
    uniforms.uInkCloudClock.value = live?.cloudClock ?? 0;
    const snow = unit(Number(sky?.snowIntensity) || 0);
    uniforms.uInkStrokeGain.value = unit(shoreConfig.strokeGain) * (1 - rain * 0.38) * (1 - snow * 0.35);
    const rainSoften = 1 - rain * 0.34;
    const nightScale = 1 - night * 0.38;
    // Noon brushwork: day-weighted layer deepens the channel, tightens the foam
    // line and lets shore silhouettes stand up in clear daylight. Dawn keeps a
    // partial wash; dusk/night keep their legacy pigment exactly.
    const dayBase = (live && Number.isFinite(live.day) && Number.isFinite(live.dawn))
      ? (live.day + live.dawn * 0.35)
      : (sky?.timeId === 'day' ? 1 : sky?.timeId === 'dawn' ? 0.35 : 0);
    const day = unit(dayBase * (1 - rain * 0.7));
    uniforms.uInkDayWeight.value = day;
    uniforms.uInkReflParams.value.set(
      unit((reflConfig.skyStrength ?? 0.24) * (1 - rain * 0.22)),
      unit((reflConfig.cloudStrength ?? 0.17) * (1 - rain * 0.45) * nightScale),
      unit(((reflConfig.silhouetteStrength ?? 0.34) + (noon.silhouetteBoost ?? 0.14) * day) * rainSoften * (1 - night * 0.22)),
      Math.max(0.015, (reflConfig.rippleDistort ?? 0.055) * (1 + rain * 0.85))
    );
    uniforms.uInkReflStretch.value.x = Math.max(0.5, (reflConfig.verticalStretch ?? 1.65) * (1 - day * (1 - (noon.stretchScale ?? 0.82))));
    uniforms.uInkSilColor.value.copy(baseSilColor).lerp(uniforms.uInkSkyHorizon.value, 0.14 * (1 - night));
    const lunar = typeof sky?.getLunarState === 'function' ? sky.getLunarState() : null;
    const moonDir = lunar?.direction;
    const fullness = Number.isFinite(lunar?.fullness) ? unit(lunar.fullness) : 1;
    const moonAmt = night > 0.45 ? unit((night - 0.45) / 0.55 * (0.35 + 0.65 * fullness) * (1 - rain * 0.78) * (1 - snow * 0.65)) : 0;
    if (moonDir && Number.isFinite(moonDir.x) && Number.isFinite(moonDir.y) && Number.isFinite(moonDir.z)) {
      uniforms.uInkMoonSheen.value.set(moonDir.x, Math.max(0.18, moonDir.y), moonDir.z, moonAmt);
    } else {
      uniforms.uInkMoonSheen.value.w = moonAmt;
    }

    // Daytime sun-sparkle glints (波光粼粼): active in clear day & sunlit dawn/dusk, suppressed at night/rain/snow/mist.
    const mist = unit(Number(live?.mist ?? sky?.mistIntensity) || 0);
    const duskW = live && Number.isFinite(live.dusk) ? live.dusk : (sky?.timeId === 'dusk' ? 1 : 0);
    const dawnW = live && Number.isFinite(live.dawn) ? live.dawn : (sky?.timeId === 'dawn' ? 1 : 0);
    const dayW = live && Number.isFinite(live.day) ? live.day : (sky?.timeId === 'day' ? 1 : 0);
    const clearFactor = (1 - rain * 0.88) * (1 - snow * 0.82) * (1 - mist * 0.68);
    const glintAmt = unit((dayW + dawnW * 0.55 + duskW * 0.48) * clearFactor * (1 - night));
    const sDir = live?.sunDir || (typeof sky?.getTwilightState === 'function' ? sky.getTwilightState()?.direction : null);
    if (sDir && Number.isFinite(sDir.x) && Number.isFinite(sDir.y) && Number.isFinite(sDir.z) && sDir.y > 0.02) {
      const sl = Math.hypot(sDir.x, sDir.y, sDir.z) || 1;
      uniforms.uInkSunGlint.value.set(sDir.x / sl, sDir.y / sl, sDir.z / sl, glintAmt);
    } else {
      uniforms.uInkSunGlint.value.set(0.44, 0.72, 0.39, glintAmt);
    }
    const twRatio = unit(dawnW * 0.65 + duskW * 0.95);
    uniforms.uInkSunTint.value.setRGB(
      1.0,
      0.94 - twRatio * 0.24,
      0.78 - twRatio * 0.38
    );

    // Seasonal Wuling stream bank reflection (spring peach-blossom pink -> summer jade -> autumn maple -> winter frost)
    const pw = live?.phenWeight;
    const wSp = pw ? (pw.spring || 0) : (live?.phenologyId === 'summer' || live?.phenologyId === 'autumn' || live?.phenologyId === 'winter' ? 0 : 1);
    const wSu = pw ? (pw.summer || 0) : (live?.phenologyId === 'summer' ? 1 : 0);
    const wAu = pw ? (pw.autumn || 0) : (live?.phenologyId === 'autumn' ? 1 : 0);
    const wWi = pw ? (pw.winter || 0) : (live?.phenologyId === 'winter' ? 1 : 0);
    const br = (wSp * 0.88 + wSu * 0.08 + wAu * 0.64 + wWi * 0.56) * (1 + duskW * 0.14 - night * 0.68);
    const bg = (wSp * 0.32 + wSu * 0.22 + wAu * 0.22 + wWi * 0.66) * (1 - duskW * 0.10 - night * 0.64);
    const bb = (wSp * 0.44 + wSu * 0.11 + wAu * 0.07 + wWi * 0.74) * (1 - duskW * 0.18 - night * 0.54);
    const bAmt = unit((wSp * 0.48 + wSu * 0.30 + wAu * 0.40 + wWi * 0.22) * (1 - rain * 0.48) * (1 - night * 0.76));
    uniforms.uInkBankTint.value.set(Math.max(0, br), Math.max(0, bg), Math.max(0, bb), bAmt);
  }

  function update(dt) {
    if (!enabled || disposed) return;
    if (Number.isFinite(dt) && dt > 0) {
      // Independent of the sky clock: dt=0 (paused/inspection) freezes ripples.
      uniforms.uTwilightWaterClock.value = (uniforms.uTwilightWaterClock.value + Math.min(dt, 0.1)) % 4096;
      if (inkInputs) uniforms.uInkWaterClock.value = (uniforms.uInkWaterClock.value + Math.min(dt, 0.1) * inkConfig.flowSpeed) % 4096;
    }
    syncInkReflection();
    uniforms.uTwilightWaterAmount.value = 0;
    if (sky?.enabled === false || sky?.disabled === true || typeof sky?.getTwilightState !== 'function') return;
    let state;
    try { state = sky.getTwilightState(); } catch { return; }
    if (!state || !Number.isFinite(state.amount) || state.amount <= 0) return;
    const direction = state.direction;
    const color = state.color;
    if (!direction || !color || !Number.isFinite(direction.x) || !Number.isFinite(direction.y) ||
        !Number.isFinite(direction.z) || !Number.isFinite(color.r) || !Number.isFinite(color.g) || !Number.isFinite(color.b)) return;
    const length = Math.hypot(direction.x, direction.y, direction.z);
    if (!Number.isFinite(length) || length < 0.000001) return;
    uniforms.uTwilightWaterDirection.value.set(direction.x / length, direction.y / length, direction.z / length);
    // The sky already supplies LINEAR color and weather-attenuated amount. Do
    // not apply another weather curve or color-space conversion here.
    uniforms.uTwilightWaterColor.value.setRGB(unit(color.r), unit(color.g), unit(color.b));
    uniforms.uTwilightWaterAmount.value = unit(state.amount);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    uniforms.uTwilightWaterAmount.value = 0;
    inkInputs?.restore();
    if (!enabled || installed.get(material) !== record) return;
    installed.delete(material);
    let restored = false;
    // Restore only properties still owned by this adapter, independently.
    if (material.onBeforeCompile === hook) { material.onBeforeCompile = previousHook; restored = true; }
    if (material.customProgramCacheKey === key) { material.customProgramCacheKey = previousKey; restored = true; }
    if (restored) material.needsUpdate = true;
  }

  function getStats() {
    return { enabled: enabled && !disposed, disposed, amount: uniforms.uTwilightWaterAmount.value,
      clock: uniforms.uTwilightWaterClock.value, inkEnabled: Boolean(inkInputs) && !disposed,
      inkClock: uniforms.uInkWaterClock?.value ?? 0,
      inkMoonSheen: uniforms.uInkMoonSheen?.value?.w ?? 0,
      reflectors: reflectorCount,
      maxGain: MAX_GAIN, compileCount,
      addedDraws: 0, addedTextures: 0, addedRenderTargets: 0 };
  }
  update(0);
  return { update, dispose, getStats };
}
