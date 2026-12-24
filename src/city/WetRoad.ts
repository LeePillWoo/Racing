import * as THREE from "three";
import type { Quality } from "../core/Quality";
import { TrackPath } from "../track/TrackPath";
import { BARRIER_GAP } from "../track/RoadMesh";
import { createWetNoise } from "./CityTextures";
import type { Districts } from "./Districts";

/** Objects on this layer show up in the wet road. Anything lying on the road itself must not. */
export const REFLECTED = 1;
/** Street lamps stand this far apart, alternating sides. The road shader paints their pools of light. */
export const LAMP_SPACING = 34;

const VERTEX = /* glsl */ `
attribute vec2 road;
varying vec2 vRoad;
varying vec3 vWorld;
void main() {
  vRoad = road;
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

/**
 * Wet asphalt. The mirror image of the street is sampled twice over: once nearly sharp, for the
 * standing puddles, and once smeared up and down the screen, which is what rough wet tarmac does
 * to a light. A noise field decides which of the two a spot shows.
 */
const FRAGMENT = /* glsl */ `
uniform sampler2D mirror;
uniform sampler2D noiseMap;
uniform sampler2D districtMap; // along the lap: light spilling onto the road, and street lamp strength
uniform vec4 water;     // open water where dot(xz, xy) > z; w is 0 when there is none
uniform vec2 resolution;
uniform vec3 fogColor;
uniform float fogDensity;
uniform float time;
uniform float halfWidth;
uniform float lapLength;
uniform vec4 car;       // player: x, z, forward x, forward z
uniform vec3 headlight;
varying vec2 vRoad;     // metres: across from the centreline, along the lap
varying vec3 vWorld;

float line(float d, float width) {
  float blur = fwidth(d);
  return 1.0 - smoothstep(width - blur, width + blur, abs(d));
}
float hash(float n) { return fract(sin(n * 91.73) * 43758.5453); }

vec3 lampPool(float index, vec2 at) {
  float side = mod(index, 2.0) < 0.5 ? 1.0 : -1.0;
  vec2 d = vec2(at.x - side * (halfWidth + 1.4), at.y - (index + 0.5) * ${LAMP_SPACING.toFixed(1)});
  float falloff = 1.0 / (1.0 + dot(d, d) * 0.028);
  vec3 tone = mix(vec3(0.55, 0.82, 1.0), vec3(1.0, 0.72, 0.42), step(0.5, hash(index)));
  return tone * falloff * falloff;
}

#ifdef RIPPLES
// Rings where drops land: one drop per cell, each on its own clock.
vec2 ripple(vec2 p, float t) {
  vec2 cell = floor(p), local = fract(p) - 0.5;
  float seed = hash(cell.x * 1.7 + cell.y * 57.3), age = fract(t + seed);
  vec2 d = local - (vec2(hash(seed + 1.0), hash(seed + 2.0)) - 0.5) * 0.5;
  float r = length(d), ring = (r - age * 0.42) * 34.0;
  return d / max(r, 0.001) * sin(ring) * exp(-ring * ring * 0.12) * (1.0 - age);
}
#endif

void main() {
  vec3 toEye = cameraPosition - vWorld;
  float range = length(toEye);
  toEye /= range;
  vec2 ground = vWorld.xz;
  vec4 grain = texture2D(noiseMap, ground * 0.31);
  float blotch = texture2D(noiseMap, ground * 0.017).b * 0.62 + texture2D(noiseMap, ground * 0.071).b * 0.38;
  float across = abs(vRoad.x);

  #ifdef ROAD
    // Water gathers along the kerbs and in the two worn wheel tracks of each lane.
    blotch += smoothstep(halfWidth - 1.6, halfWidth + 0.2, across) * 0.16 + (1.0 - smoothstep(0.2, 0.9, abs(across - halfWidth * 0.42))) * 0.045;
  #endif
  float puddle = smoothstep(0.50, 0.60, blotch);

  // --- the surface under the water ---
  vec3 surface = vec3(0.020, 0.022, 0.030) * (0.55 + grain.a);
  vec3 light = vec3(0.10, 0.08, 0.18);
  #ifdef ROAD
    float along = vRoad.y;
    float index = floor(along / ${LAMP_SPACING.toFixed(1)});
    vec4 district = texture2D(districtMap, vec2(along / lapLength, 0.5));
    light += (lampPool(index, vRoad) + lampPool(index + 1.0, vRoad) + lampPool(index - 1.0, vRoad)) * 5.0 * district.a;
    // Colour spilling out of the shopfronts; under a roof it comes from straight above instead.
    light += district.rgb * mix(1.9, smoothstep(0.0, halfWidth + 4.0, across) * 1.7, min(1.0, district.a * 1.3));
    float worn = 0.45 + grain.a * 0.75;
    float dash = smoothstep(0.0, 0.3, fract(along / 9.0) * 9.0) * (1.0 - smoothstep(3.7, 4.0, fract(along / 9.0) * 9.0));
    float paint = line(across - halfWidth + 0.35, 0.07) + line(across - halfWidth / 3.0, 0.06) * dash;
    // Zebra crossings at two of the junctions, and the start line.
    float crossing = min(abs(along - lapLength * 0.16), abs(along - lapLength * 0.62));
    paint += (1.0 - smoothstep(1.7, 1.8, crossing)) * step(0.5, fract(vRoad.x / 1.1)) * step(across, halfWidth - 0.8);
    float start = min(along, lapLength - along);
    paint += step(start, 0.8) * step(0.5, fract((floor(vRoad.x / 0.8) + floor(along / 0.8)) * 0.5)) * step(across, halfWidth);
    surface = mix(surface, vec3(0.30, 0.31, 0.34) * worn, clamp(paint, 0.0, 1.0) * (1.0 - puddle * 0.45));
    // Past the kerb the asphalt gives way to a paler gutter slab.
    surface = mix(surface, vec3(0.042, 0.044, 0.056) * (0.6 + grain.a * 0.7), smoothstep(halfWidth, halfWidth + 0.06, across));
    surface = mix(surface, vec3(0.16, 0.15, 0.17), line(across - halfWidth - 0.12, 0.10));
  #else
    float sea = step(water.z, dot(ground, water.xy)) * water.w;
    vec2 slab = abs(fract(ground / 1.6) - 0.5);
    surface *= 1.3 - smoothstep(0.475, 0.49, max(slab.x, slab.y)) * 0.8;
    light += vec3(0.42, 0.22, 0.55);
    // Past the quay it is all one puddle, with a swell on it.
    puddle = max(puddle, sea);
    surface = mix(surface, vec3(0.004, 0.010, 0.016), sea);
  #endif

  // The player's own headlights on the road ahead.
  vec2 rel = ground - car.xy;
  float ahead = dot(rel, car.zw), aside = dot(rel, vec2(car.w, -car.z));
  float beam = smoothstep(1.8, 7.0, ahead) * exp(-ahead * 0.045);
  float spread = 1.1 + ahead * 0.16;
  float cone = exp(-pow((aside - 0.7) / spread, 2.0)) + exp(-pow((aside + 0.7) / spread, 2.0));
  light += headlight * beam * cone;

  // Held under the bloom threshold, or white paint in the headlights flares like a lamp.
  vec3 color = min(surface * light * mix(1.0, 0.45, puddle), vec3(0.8));

  // --- the street, upside down ---
  vec2 slope = (grain.rg - 0.5) * mix(0.085, 0.010, puddle);
  #ifndef ROAD
    if (sea > 0.5) {
      vec2 swell = texture2D(noiseMap, ground * 0.021 + time * vec2(0.012, 0.007)).ba + texture2D(noiseMap, ground * 0.055 - time * vec2(0.010, 0.016)).ba - 1.0;
      slope = swell * vec2(0.035, 0.075);
    }
  #endif
  #ifdef RIPPLES
    if (range < 34.0) slope += (ripple(ground * 1.9, time * 1.5) + ripple(ground * 1.3 + 7.7, time * 1.2)) * 0.012 * (0.25 + puddle) * (1.0 - range / 34.0);
  #endif
  vec2 screen = gl_FragCoord.xy / resolution;
  vec2 at = vec2(screen.x, 1.0 - screen.y) + slope * vec2(0.55, 1.0) * (0.35 + 9.0 / (range + 9.0));
  vec3 sharp = textureLod(mirror, at, 0.4).rgb;
  vec3 smear = vec3(0.0);
  float reach = 0.055 + 0.05 * grain.a, total = 0.0;
  for (int i = 0; i < STREAK_TAPS; i++) {
    float k = (float(i) + 0.5) / float(STREAK_TAPS) * 2.0 - 1.0;
    float weight = 1.0 - abs(k) * 0.55;
    smear += textureLod(mirror, vec2(at.x, clamp(at.y + k * reach, 0.0, 1.0)), 2.2).rgb * weight;
    total += weight;
  }
  smear /= total;
  float fresnel = 0.10 + 0.90 * pow(1.0 - max(toEye.y, 0.0), 4.0);
  color += mix(smear * (0.40 + grain.a * 0.50), sharp * 1.05, puddle) * fresnel;

  float haze = range * fogDensity;
  color = mix(fogColor, color, exp(-haze * haze));
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class WetRoad {
  readonly group = new THREE.Group();
  private readonly target: THREE.WebGLRenderTarget;
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private readonly uniforms: Record<string, THREE.IUniform>;

  constructor(path: TrackPath, private readonly quality: Quality, fog: THREE.FogExp2, districts: Districts) {
    this.group.name = "wet-road";
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.mirrorCamera.layers.set(REFLECTED);
    this.mirrorCamera.matrixAutoUpdate = this.mirrorCamera.matrixWorldAutoUpdate = false;
    const water = path.def.city?.water;
    this.uniforms = {
      districtMap: { value: districts.lightMap() }, water: { value: new THREE.Vector4(water?.nx, water?.nz, water?.reach, water ? 1 : 0) },
      mirror: { value: this.target.texture }, noiseMap: { value: createWetNoise() }, resolution: { value: new THREE.Vector2(1, 1) },
      fogColor: { value: fog.color }, fogDensity: { value: fog.density }, time: { value: 0 },
      halfWidth: { value: path.halfWidth }, lapLength: { value: path.totalLength },
      car: { value: new THREE.Vector4(0, 0, 0, 1) }, headlight: { value: new THREE.Color(13, 14, 17) },
    };

    const edge = path.halfWidth + BARRIER_GAP + 0.3, count = Math.ceil(path.totalLength / 2.5);
    const positions: number[] = [], road: number[] = [], indices: number[] = [];
    for (let i = 0; i <= count; i++) {
      const u = i / count * path.totalLength, frame = path.frameAtDistance(u);
      for (const offset of [-edge, edge]) {
        const p = frame.point.clone().addScaledVector(frame.right, offset);
        positions.push(p.x, 0.018, p.z); road.push(offset, u);
      }
      if (i < count) { const v = i * 2; indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); }
    }
    this.add(positions, road, indices, true);

    const box = new THREE.Box3().setFromPoints([...path.getSamplePoints()]).expandByScalar(420);
    this.add([box.min.x, 0, box.min.z, box.min.x, 0, box.max.z, box.max.x, 0, box.min.z, box.max.x, 0, box.max.z],
      [999, 0, 999, 0, 999, 0, 999, 0], [0, 1, 2, 2, 1, 3], false);
  }

  private add(positions: number[], road: number[], indices: number[], isRoad: boolean): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("road", new THREE.Float32BufferAttribute(road, 2));
    geometry.setIndex(indices);
    const defines: Record<string, unknown> = { STREAK_TAPS: this.quality.streakTaps };
    if (isRoad) defines.ROAD = 1;
    if (this.quality.ripples) defines.RIPPLES = 1;
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: this.uniforms, defines, vertexShader: VERTEX, fragmentShader: FRAGMENT }));
    // The costliest pixels in the scene, so they are drawn after everything that might cover them,
    // and the road before the ground plane it lies on.
    mesh.renderOrder = isRoad ? 5 : 6;
    if (!isRoad) Object.assign(mesh.material, { polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 });
    this.group.add(mesh);
  }

  setCar(position: THREE.Vector3, forward: THREE.Vector3): void {
    this.uniforms.car.value.set(position.x, position.z, forward.x, forward.z);
  }

  /** Draws the street as the puddles see it. Call once per frame, before the main picture. */
  renderMirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, elapsed: number): void {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.uniforms.resolution.value.copy(size);
    this.uniforms.time.value = elapsed;
    const width = Math.max(1, Math.round(size.x * this.quality.reflectionScale)), height = Math.max(1, Math.round(size.y * this.quality.reflectionScale));
    if (this.target.width !== width || this.target.height !== height) this.target.setSize(width, height);

    // The camera reflected in the road plane, then flipped the right way up again so triangles keep
    // their winding. The picture comes out upside down and the shader reads it that way.
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    this.mirrorCamera.matrixWorld.set(
      e[0], -e[4], e[8], e[12],
      -e[1], e[5], -e[9], 0.036 - e[13],
      e[2], -e[6], e[10], e[14],
      0, 0, 0, 1);
    this.mirrorCamera.matrixWorldInverse.copy(this.mirrorCamera.matrixWorld).invert();
    this.mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
    this.mirrorCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);

    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.clear();
    // Nothing moves between here and the main picture, so that one can use the positions worked out for this.
    scene.matrixWorldAutoUpdate = true;
    renderer.render(scene, this.mirrorCamera);
    scene.matrixWorldAutoUpdate = false;
    renderer.setRenderTarget(previous);
  }
}
