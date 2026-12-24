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
    heat: { value: new THREE.Vector4(0, 0, 0, 0) }, aspect: { value: 1 }, time: { value: 0 },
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
      vec3 color = texture2D(tDiffuse, at).rgb;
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

/** Draws the finished frame: through the post chain, or straight to the canvas on the low setting. */
export class PostProcessing {
  private readonly composer?: EffectComposer;
  private readonly bloom?: UnrealBloomPass;
  private readonly finish = new ShaderPass(FinishShader);
  private readonly bloomScale: number;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly camera: THREE.Camera,
              quality: Quality, scenery: NonNullable<TrackDef["scenery"]>) {
    this.bloomScale = quality.bloomScale;
    if (!quality.post) return;
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    target.samples = Math.min(quality.samples, renderer.capabilities.maxSamples);
    this.composer = new EffectComposer(renderer, target);
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.addPass(new RenderPass(scene, camera));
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
    heat.value.set(spot.x * 0.5 + 0.5, spot.y * 0.5 + 0.5, 0.75 / Math.max(range, 1.5), ahead ? strength : 0);
    time.value = elapsed % 60;
  }
  /** `blur` is how hard the edges streak, 0 for none; the camera decides. */
  render(blur: number): void {
    this.finish.uniforms.rush.value = blur;
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
}
