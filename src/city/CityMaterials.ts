import * as THREE from "three";
import type { Kind } from "./Batch";
import { createFacadeTexture, createShopAtlas, createSignAtlas } from "./CityTextures";

/** Shared by every city material: moving pictures and the haze read from here. */
export interface CityUniforms { time: { value: number }; fogColor: { value: THREE.Color }; fogDensity: { value: number } }

/** Unlit: the light on a wall is already in the vertex colours by the time it gets here. */
function material(uniforms: CityUniforms, haze: number, map?: THREE.Texture, look: "plain" | "facade" | "screen" = "plain", interiors = false): THREE.ShaderMaterial {
  const defines: Record<string, unknown> = { HAZE: haze.toFixed(2) };
  if (map) defines.MAPPED = 1;
  if (look === "facade") defines.FACADE = 1;
  if (look === "screen") defines.SCREEN = 1;
  if (interiors) defines.INTERIORS = 1;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, defines, uniforms: { ...uniforms, map: { value: map ?? null } },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vColor;
      varying float vDepth;
      #ifdef MAPPED
        varying vec2 vUv;
      #endif
      #ifdef FACADE
        attribute vec3 wash;
        varying vec3 vWash;
      #endif
      #if defined(INTERIORS) || defined(SCREEN)
        varying vec3 vWorld;
      #endif
      void main() {
        vColor = color;
        #ifdef MAPPED
          vUv = uv;
        #endif
        #ifdef FACADE
          vWash = wash;
        #endif
        vec4 world = modelMatrix * vec4(position, 1.0);
        #if defined(INTERIORS) || defined(SCREEN)
          vWorld = world.xyz;
        #endif
        vec4 eye = viewMatrix * world;
        vDepth = -eye.z;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform vec3 fogColor;
      uniform float fogDensity, time;
      varying vec3 vColor;
      varying float vDepth;
      #ifdef MAPPED
        varying vec2 vUv;
      #endif
      #ifdef FACADE
        varying vec3 vWash;
      #endif
      #if defined(INTERIORS) || defined(SCREEN)
        varying vec3 vWorld;
      #endif
      void main() {
        vec3 color = vColor;
        #ifdef MAPPED
          vec4 texel = texture2D(map, vUv);
          #if defined(INTERIORS)
            // Behind the glass the room is sampled where the line of sight meets a wall set back
            // from it, so blinds and lamps slide against the window frame as you pass.
            if (texel.a < 0.10 && vDepth < 120.0) {
              vec3 px = dFdx(vWorld), py = dFdy(vWorld), ray = normalize(vWorld - cameraPosition);
              vec3 n = normalize(cross(px, py));
              vec3 slide = (ray / max(0.45, abs(dot(ray, n))) - n * sign(dot(ray, n))) * 0.42;
              float xx = dot(px, px), xy = dot(px, py), yy = dot(py, py), det = max(1e-9, xx * yy - xy * xy);
              float sx = dot(slide, px), sy = dot(slide, py);
              vec2 shift = (dFdx(vUv) * (sx * yy - sy * xy) + dFdy(vUv) * (sy * xx - sx * xy)) / det;
              vec4 room = textureLod(map, vUv + shift, 1.0);
              texel.rgb = mix(room.rgb, texel.rgb * 0.55, smoothstep(0.05, 0.25, room.a));
            }
          #endif
          #ifdef SCREEN
            // A bright bar rolls up the screen now and then, and the whole picture breathes.
            float roll = fract(vWorld.y * 0.045 - time * 0.11);
            texel.rgb *= 0.86 + 0.14 * sin(time * 2.3 + vWorld.x * 0.05) + smoothstep(0.93, 1.0, roll) * 0.5;
          #endif
          color *= texel.rgb;
        #endif
        #ifdef FACADE
          color += vWash * texel.a;
        #endif
        float haze = vDepth * fogDensity * HAZE;
        gl_FragColor = vec4(mix(fogColor, color, exp(-haze * haze)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function cityMaterials(uniforms: CityUniforms, shops: THREE.Texture, signs: THREE.Texture, interiors: boolean): Record<Kind, THREE.Material> {
  const facades = [0, 1, 2, 3].map(createFacadeTexture);
  const solid = material(uniforms, 1), facade = (i: number): THREE.Material => material(uniforms, 1, facades[i], "facade", interiors);
  return {
    solid, trim: solid, shop: material(uniforms, 1, shops), sign: material(uniforms, 1, signs), screen: material(uniforms, 1, signs, "screen"),
    facade0: facade(0), facade1: facade(1), facade2: facade(2), facade3: facade(3),
    // The skyline stands in half the haze the street does, or nothing past 300 m would show at all.
    farSolid: material(uniforms, 0.42), farFacade: material(uniforms, 0.42, facades[3], "facade"), farSign: material(uniforms, 0.42, signs, "screen"),
  };
}

export { createShopAtlas, createSignAtlas };
