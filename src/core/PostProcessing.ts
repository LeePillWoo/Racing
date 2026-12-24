import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import type { ColorGrade, TrackDef } from "../track/TrackCatalog";
import type { Quality } from "./Quality";

/**
 * By day the threshold sits above anything daylight alone can produce — a white kerb in full sun
 * lands near 1.5 in HDR — so only a mirrored sun, chrome, glass and the exhaust flame ever bloom.
 * In the city the lights are the scene, and every sign and lamp is meant to spill.
 */
const BLOOM = {
  circuit: { threshold: 2.4, strength: 0.55, radius: 0.4 },
  city: { threshold: 1.0, strength: 0.3, radius: 0.45 },
};
/**
 * The most a single pixel may feed into the bloom. With the sun low, a flat lacquered panel
 * mirrors it straight at the camera at thousands of times white, and unclamped that one glint
 * blooms into a ball of light bigger than the car. The glint itself is left alone.
 */
const BLOOM_CEILING = 6;

/**
 * The last pass, all in one so the picture is only copied across memory once: speed blur towards
 * the edges, tone mapping, then the circuit's colour grade — a split tone, saturation, contrast
 * and a vignette. The grade runs after tone mapping on purpose; it adjusts the picture, not the light.
 */
const FinishShader = {
  uniforms: {
    tDiffuse: { value: null }, saturation: { value: 1 }, contrast: { value: 1 }, vignette: { value: 0 }, rush: { value: 0 },
    /** Screen position of the hot air over the exhaust, its radius and how hard it shimmers. */
    heat: { value: new THREE.Vector4(0, 0, 0, 0) }, texel: { value: new THREE.Vector2(1, 1) }, aspect: { value: 1 }, time: { value: 0 },
    shadows: { value: new THREE.Vector3(1, 1, 1) }, highlights: { value: new THREE.Vector3(1, 1, 1) },
  },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float saturation;
    uniform float contrast;
    uniform float vignette;
    uniform float rush;
    uniform vec4 heat;
    uniform float aspect;
    uniform float time;
    uniform vec3 shadows;
    uniform vec3 highlights;
    varying vec2 vUv;
    #ifdef SMOOTH_EDGES
      uniform vec2 texel;
      float bright(vec3 c) { return sqrt(min(1.0, dot(c, vec3(0.299, 0.587, 0.114)))); }
      // FXAA, the short version: find which way the edge runs, then blend along it.
      vec3 picture(vec2 at) {
        vec3 middle = texture2D(tDiffuse, at).rgb;
        float nw = bright(texture2D(tDiffuse, at + texel * vec2(-0.5, 0.5)).rgb), ne = bright(texture2D(tDiffuse, at + texel * vec2(0.5, 0.5)).rgb);
        float sw = bright(texture2D(tDiffuse, at + texel * vec2(-0.5, -0.5)).rgb), se = bright(texture2D(tDiffuse, at + texel * vec2(0.5, -0.5)).rgb);
        float m = bright(middle), low = min(m, min(min(nw, ne), min(sw, se))), high = max(m, max(max(nw, ne), max(sw, se)));
        if (high - low < max(0.04, high * 0.11)) return middle;
        vec2 run = vec2(sw + se - nw - ne, nw + sw - ne - se);
        run = clamp(run / (min(abs(run.x), abs(run.y)) + max((nw + ne + sw + se) * 0.03, 0.008)), -8.0, 8.0) * texel;
        vec3 near = 0.5 * (min(texture2D(tDiffuse, at - run / 6.0).rgb, 4.0) + min(texture2D(tDiffuse, at + run / 6.0).rgb, 4.0));
        vec3 wide = near * 0.5 + 0.25 * (min(texture2D(tDiffuse, at - run * 0.5).rgb, 4.0) + min(texture2D(tDiffuse, at + run * 0.5).rgb, 4.0));
        float w = bright(wide);
        return w < low || w > high ? near : wide;
      }
    #else
      vec3 picture(vec2 at) { return texture2D(tDiffuse, at).rgb; }
    #endif
    void main() {
      // Streaks away from the vanishing point. The middle of the picture, where the car and the
      // next corner are, stays sharp.
      vec2 out_ = vUv - vec2(0.5, 0.54);
      float amount = rush * 0.06 * smoothstep(0.16, 0.62, length(out_));
      vec2 at = vUv;
      if (heat.w > 0.0) {
        vec2 off = (vUv - heat.xy) * vec2(aspect, 1.0) / heat.z;
        float near = max(0.0, 1.0 - dot(off, off));
        at += near * near * heat.w * vec2(sin(vUv.y * 310.0 - time * 31.0 + sin(vUv.x * 190.0) * 1.7), sin(vUv.x * 240.0 + time * 23.0)) * 0.0013;
      }
      vec3 color = picture(at);
      if (amount > 0.0015) {
        for (int i = 1; i < 6; i++) color += texture2D(tDiffuse, vUv - out_ * amount * float(i) / 5.0).rgb;
        color /= 6.0;
      }
      gl_FragColor = vec4(color, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      color = gl_FragColor.rgb;
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color *= mix(shadows, highlights, smoothstep(0.12, 0.78, luma));
      color = mix(vec3(luma), color, saturation);
      color = (color - 0.5) * contrast + 0.5;
      color *= 1.0 - vignette * smoothstep(0.35, 0.95, distance(vUv, vec2(0.5)) * 1.25);
      gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
    }`,
};

/**
 * Whether the picture goes through a buffer of its own on the way to the canvas. By day the low setting
 * skips it. The city never can: its road mirror is drawn to a buffer too, and materials shared between
 * a buffer and the canvas are set up again on every switch, which costs far more than the copy.
 */
export const buffered = (quality: Quality, scenery: TrackDef["scenery"]): boolean => quality.post || scenery === "city";

/**
 * Puts every shape in the scene in the picture: hidden, behind the camera, or not in use yet. Returns the way back.
 *
 * A shader that is ready is still not finished on Windows: Direct3D completes it at the first shape drawn with it,
 * which for car paint takes seconds. A rival coming into view for the first time would freeze the race.
 */
function showEverything(scene: THREE.Scene): () => void {
  const undo: (() => void)[] = [], lit = new Set<THREE.Object3D>();
  scene.traverseVisible(object => { if (object instanceof THREE.Light) lit.add(object); });
  scene.traverse(object => {
    const { visible, frustumCulled } = object;
    undo.push(() => { object.visible = visible; object.frustumCulled = frustumCulled; });
    // The number of lights is part of every shader, so those that are off stay off.
    object.visible = !(object instanceof THREE.Light) || lit.has(object);
    object.frustumCulled = false;
    // Skid marks and sparks start with nothing to draw.
    if (object instanceof THREE.InstancedMesh && object.count === 0) { object.count = 1; undo.push(() => { object.count = 0; }); }
    const range = (object as Partial<THREE.Mesh>).geometry?.drawRange;
    if (range?.count === 0) { range.count = 3; undo.push(() => { range.count = 0; }); }
  });
  return () => undo.forEach(step => step());
}

/** Draws the finished frame: through the post chain, or straight to the canvas. */
export class PostProcessing {
  private readonly composer?: EffectComposer;
  private readonly bloom?: UnrealBloomPass;
  private readonly finish = new ShaderPass(FinishShader);
  private readonly bloomScale: number;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly camera: THREE.Camera,
              private readonly quality: Quality, scenery: NonNullable<TrackDef["scenery"]>) {
    this.bloomScale = quality.bloomScale;
    if (!buffered(quality, scenery)) return;
    if (quality.samples === 0) this.finish.material.defines.SMOOTH_EDGES = 1;
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    target.samples = Math.min(quality.samples, renderer.capabilities.maxSamples);
    this.composer = new EffectComposer(renderer, target);
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.addPass(new RenderPass(scene, camera));
    if (!quality.post) { this.composer.addPass(this.finish); return; }
    const { threshold, strength, radius } = BLOOM[scenery];
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), strength, radius, threshold);
    // ponytail: patches one line of three's own high-pass shader. If an upgrade rewords that line
    // the clamp silently stops applying and the flare comes back; write our own high-pass then.
    const highPass = this.bloom.materialHighPassFilter;
    highPass.fragmentShader = highPass.fragmentShader.replace("mix( outputColor, texel, alpha )",
      `mix( outputColor, min( texel, vec4( ${BLOOM_CEILING.toFixed(1)} ) ), alpha )`);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.finish);
  }

  setSize(width: number, height: number): void {
    this.composer?.setSize(width, height);
    this.finish.uniforms.aspect.value = width / height;
    this.finish.uniforms.texel.value.set(1 / width, 1 / height).divideScalar(this.renderer.getPixelRatio());
    const scale = this.bloomScale * this.renderer.getPixelRatio();
    this.bloom?.setSize(width * scale, height * scale);
  }
  setGrade(grade: ColorGrade): void {
    const uniforms = this.finish.uniforms;
    uniforms.saturation.value = grade.saturation;
    uniforms.contrast.value = grade.contrast;
    uniforms.vignette.value = grade.vignette;
    uniforms.shadows.value.fromArray(grade.shadows);
    uniforms.highlights.value.fromArray(grade.highlights);
  }
  /** Hot air over a point in the world. `strength` 0 turns it off. */
  setHeat(at: THREE.Vector3, strength: number, elapsed: number): void {
    const { heat, time } = this.finish.uniforms, range = at.distanceTo(this.camera.position);
    const spot = at.clone().project(this.camera), ahead = spot.z < 1 && range > 1.5;
    if (!this.quality.post) return;
    heat.value.set(spot.x * 0.5 + 0.5, spot.y * 0.5 + 0.5, 0.75 / Math.max(range, 1.5), ahead ? strength : 0);
    time.value = elapsed % 60;
  }
  /** Gets every shader ready while the loading screen is up, those not yet in sight included, so none stalls the race. */
  async prepare(): Promise<void> {
    // Shaders differ between a buffer and the canvas, so point at the one the race will draw to.
    this.renderer.setRenderTarget(this.composer?.renderTarget1 ?? null);
    const ready = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    await ready;
    const restore = showEverything(this.scene);
    this.render(0);
    restore();
    await this.drawn();
  }
  /** Resolves once the graphics card has worked through all it was given, without holding up the page. */
  private async drawn(): Promise<void> {
    const gl = this.renderer.getContext() as WebGL2RenderingContext, done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!done) return;
    gl.flush();
    while (!gl.isContextLost() && gl.getSyncParameter(done, gl.SYNC_STATUS) !== gl.SIGNALED) await new Promise(resolve => setTimeout(resolve, 30));
    gl.deleteSync(done);
  }
  /** `blur` is how hard the edges streak, 0 for none; the camera decides. */
  render(blur: number): void {
    this.finish.uniforms.rush.value = this.quality.post ? blur : 0;
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
}
