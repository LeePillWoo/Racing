import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { VehicleConfig } from "./VehicleConfig";

/** The shells that go over the shared chassis, one model file each. */
export const CAR_STYLES = ["nalgae", "thorne", "kkoma", "naru", "cassian", "harbor", "dolmen", "facet", "noctis"] as const;
export type CarStyle = typeof CAR_STYLES[number];

/** A shell's model file, relative to the site root. Built by tools/blender/build_car.py. */
export const modelFile = (style: CarStyle): string => `models/cars/${style}.glb`;

/**
 * How much of the physics' steering angle the front wheels show. Full lock is 33 degrees there, which swings
 * the tyres far out of their arches; drawn at 20 they stay with the bodywork. Handling is not affected.
 */
export const VISIBLE_STEER = 0.6;

/** How far the car's weight presses the wheels up into the body once it has stopped bouncing. */
const SAG = 0.087;
/** Height of the axles, seen from the car, once it stands on its springs. */
export const axleHeight = (config: VehicleConfig): number => config.connectionPointY - config.suspensionRestLength + SAG;
/** Height of the road, seen the same way. */
export const roadHeight = (config: VehicleConfig): number => axleHeight(config) - config.wheelRadius;

export interface CarPaint {
  body: THREE.ColorRepresentation;
  accent: THREE.ColorRepresentation;
}

export interface CarMeshSet {
  root: THREE.Group;
  wheels: THREE.Group[];
  brakeLights: THREE.Mesh[];
  bodyMaterial: THREE.MeshStandardMaterial;
  /**
   * The two pieces a crash can work loose, kept as their own groups rather than welded into the
   * body: the wings on the cars that have them, the nose or tail panel on the ones that do not.
   */
  frontWing: THREE.Group;
  rearWing: THREE.Group;
  /**
   * Half the distance between the left and right wheels as drawn. The physics runs every car on
   * one wide track; a shell is narrower than that and draws its wheels where its arches are.
   */
  trackHalfWidth: number;
  /** Where the tailpipe sits on this shell, for the boost flame. */
  exhaust: THREE.Vector3;
  /** Camera positions on the car itself. */
  eyes: { driver: THREE.Vector3; bonnet: THREE.Vector3 };
  /** What the driver sees instead of the outer body, on the shells that have one modelled. */
  cockpit?: THREE.Group;
  /** The steering wheel, mounted at its rake; turn it about its own z. */
  steering?: THREE.Object3D;
  /** Head lamps and light lines, turned up for a race at night. */
  nightLights: THREE.MeshStandardMaterial[];
}

/**
 * One material per surface *kind*, not per part.
 *
 * The split is what sells the car: sprayed panels are a clearcoat over colour and pick up the sky,
 * while rubber, carbon and moulded trim are rough and reflect nothing. Keeping the list this short
 * matters too — each part is one mesh per kind, so every extra material is another draw call on
 * every one of the twelve cars.
 */
interface Palette {
  /** Sprayed bodywork: glossy, lacquered, reflective. */
  paint: THREE.MeshPhysicalMaterial;
  /** Second livery colour, same lacquer. */
  accent: THREE.MeshPhysicalMaterial;
  /** Bare carbon and moulded plastic: matte, no highlight to speak of. */
  carbon: THREE.MeshStandardMaterial;
  /** Rubber. The most matte thing on the car. */
  rubber: THREE.MeshStandardMaterial;
  /** Machined suspension, rims and brackets. */
  metal: THREE.MeshStandardMaterial;
  /** Polished pipes, wheel nuts and mirror faces. */
  chrome: THREE.MeshStandardMaterial;
  /** Dark glass, near mirror. */
  glass: THREE.MeshStandardMaterial;
  /** Headlamp lenses, faintly lit. */
  light: THREE.MeshStandardMaterial;
  /** Light lines in the car's accent colour. */
  neon: THREE.MeshStandardMaterial;
}

/** One surface of one part: its geometry, and which palette entry (or "lamp") paints it. */
interface Surface {
  geometry: THREE.BufferGeometry;
  kind: string;
}

/** A shell as it comes out of its model file, already fitted to the chassis. */
interface ShellModel {
  body: Surface[];
  front: Surface[];
  rear: Surface[];
  /** A single right-hand wheel, centred on its own axle. */
  wheel: Surface[];
  track: number;
  exhaust: number[];
  cockpit: Surface[];
  steering: Surface[];
  /** Hub x, y, z and rake in degrees. */
  steeringMount?: number[];
  eyes: { driver: number[]; bonnet: number[] };
}

let models: Map<string, ShellModel> | undefined;

/**
 * Loads the shells. Has to finish before the first `buildCarMesh`. The models carry no
 * textures — every surface is painted here, by kind — so the same file parses under Node for the
 * regression tests, which hand it over as a buffer. Sources and licences are in CREDITS.md.
 */
export async function loadCarModels(sources: (string | ArrayBuffer)[] = CAR_STYLES.map(style => import.meta.env.BASE_URL + modelFile(style))): Promise<void> {
  const loader = new GLTFLoader();
  const files = await Promise.all(sources.map(source => typeof source === "string" ? loader.loadAsync(source) : loader.parseAsync(source, "")));
  models ??= new Map();
  for (const shell of files.flatMap(gltf => gltf.scene.children)) {
    const part = (name: string): Surface[] => {
      const surfaces: Surface[] = [];
      // The loader renames repeats, so the second shell's "body" arrives as "body_1".
      shell.children.find(child => child.name.split("_")[0] === name)?.traverse(node => {
        if (node instanceof THREE.Mesh) surfaces.push({ geometry: node.geometry, kind: node.material.name });
      });
      return surfaces;
    };
    models.set(shell.name, {
      body: part("body"), front: part("front"), rear: part("rear"), wheel: part("wheel"),
      track: shell.userData.track, exhaust: shell.userData.exhaust,
      cockpit: part("cockpit"), steering: part("steering"), steeringMount: shell.userData.steering,
      eyes: { driver: shell.userData.driver, bonnet: shell.userData.bonnet },
    });
  }
}

function lampMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: "#8c0a18", emissive: "#ff0418", emissiveIntensity: 0.15, roughness: 0.4, side: THREE.DoubleSide });
}

function buildPalette(paint: CarPaint): Palette {
  // Lacquer over colour: a clearcoat is what makes a sprayed panel read as sprayed rather than
  // as plastic, and the low roughness is what lets the baked sky show up in it at all.
  // Two layers, as on a real car: a pigment coat that stays matte enough to keep its colour, and
  // a lacquer over it that does the shining. Pushing the pigment layer glossy instead just floods
  // it with sky light and the paint washes out to pastel.
  const sprayed = (color: THREE.ColorRepresentation): THREE.MeshPhysicalMaterial =>
    new THREE.MeshPhysicalMaterial({
      color, roughness: 0.44, metalness: 0.06,
      clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.5,
    });
  const palette: Palette = {
    paint: sprayed(paint.body),
    accent: sprayed(paint.accent),
    carbon: new THREE.MeshStandardMaterial({ color: "#171c25", roughness: 0.92, metalness: 0.04, envMapIntensity: 0.25 }),
    rubber: new THREE.MeshStandardMaterial({ color: "#1a1b1e", roughness: 0.99, metalness: 0, envMapIntensity: 0.1 }),
    metal: new THREE.MeshStandardMaterial({ color: "#7e8a96", roughness: 0.28, metalness: 0.95, envMapIntensity: 2.4 }),
    chrome: new THREE.MeshStandardMaterial({ color: "#eef4f8", roughness: 0.05, metalness: 1, envMapIntensity: 3.4 }),
    glass: new THREE.MeshStandardMaterial({ color: "#0f1720", roughness: 0.04, metalness: 0.95, envMapIntensity: 3.2 }),
    light: new THREE.MeshStandardMaterial({ color: "#fff4dc", emissive: "#ffe9b8", emissiveIntensity: 0.7, roughness: 0.3 }),
    neon: new THREE.MeshStandardMaterial({ color: "#05070a", emissive: paint.accent, emissiveIntensity: 0.6, roughness: 0.4 }),
  };
  // The shells are modelled as open sheets — a wing is one layer, and a panel that has come away
  // shows the inside of the car — so every surface has to draw from both sides.
  for (const material of Object.values(palette)) material.side = THREE.DoubleSide;
  return palette;
}

/**
 * Z-forward racer; the wheels sit where the physics chassis has them whatever the shell. `light`
 * asks for the model's cheaper version, if it has one, for cars that are mostly seen from afar.
 */
export function buildCarMesh(config: VehicleConfig, paint: CarPaint, style: CarStyle = "nalgae", light = false): CarMeshSet {
  const model = (light ? models?.get(style + "_lod") : undefined) ?? models?.get(style);
  if (!model) throw new Error(`No "${style}" shell: loadCarModels() has to finish before a car is built`);
  const palette = buildPalette(paint), mat = palette;
  const brakeLights: THREE.Mesh[] = [];
  const assemble = (group: THREE.Group, surfaces: Surface[], mat = palette): THREE.Group => {
    for (const { geometry, kind } of surfaces) {
      // A tail light gets a material of its own: braking lights them one car at a time.
      const mesh = new THREE.Mesh(geometry, kind === "lamp" ? lampMaterial() : mat[kind as keyof Palette]);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.userData.kind = kind;
      if (kind === "lamp") brakeLights.push(mesh);
      group.add(mesh);
    }
    return group;
  };
  const root = assemble(new THREE.Group(), model.body);
  root.name = "racer-" + style;
  const frontWing = assemble(new THREE.Group(), model.front);
  frontWing.name = "front-wing";
  const rearWing = assemble(new THREE.Group(), model.rear);
  rearWing.name = "rear-wing";
  root.add(frontWing, rearWing);

  const wheelY = axleHeight(config);
  const wheels = Array.from({ length: 4 }, (_, i) => {
    // The hub is what the chassis steers and spins; the tyre inside it is the one modelled wheel,
    // turned round on the left-hand side so its face still points outwards.
    const hub = new THREE.Group(), tyre = assemble(new THREE.Group(), model.wheel);
    if (i % 2 === 0) tyre.rotation.y = Math.PI;
    hub.add(tyre);
    hub.position.set((i % 2 === 0 ? -1 : 1) * model.track, wheelY, i < 2 ? config.wheelBaseFront : config.wheelBaseRear);
    root.add(hub);
    return hub;
  });
  // Only the player ever sits inside, and only in one view, so the cockpit starts hidden.
  let cockpit: THREE.Group | undefined, steering: THREE.Object3D | undefined;
  if (model.cockpit.length > 0) {
    // Gauges and trim lines get lamps of their own that stay dim: turned up with the headlights
    // they would outshine the road.
    // The dash and wheel are satin rather than dead matte: up close, the street's lights running
    // over them are all that gives them a shape.
    const trim = { ...palette, light: palette.light.clone(), neon: palette.neon.clone(), carbon: palette.carbon.clone(), rubber: palette.rubber.clone(), metal: palette.metal.clone() };
    trim.light.emissiveIntensity = 0.35; trim.neon.emissiveIntensity = 0.45;
    trim.carbon.setValues({ color: "#1f2430", roughness: 0.5, metalness: 0.25, envMapIntensity: 1.0 });
    trim.rubber.setValues({ color: "#3a4152", roughness: 0.42, metalness: 0.2, envMapIntensity: 1.9 });
    trim.metal.setValues({ roughness: 0.34, envMapIntensity: 1.5 });
    cockpit = assemble(new THREE.Group(), model.cockpit, trim);
    cockpit.name = "cockpit"; cockpit.visible = false;
    if (model.steeringMount) {
      const [x, y, z, rake] = model.steeringMount, mount = new THREE.Group();
      steering = assemble(new THREE.Group(), model.steering, trim);
      mount.position.set(x, y, z); mount.rotation.x = THREE.MathUtils.degToRad(rake);
      mount.add(steering); cockpit.add(mount);
    }
    root.add(cockpit);
  }
  return {
    cockpit, steering, nightLights: [mat.light, mat.neon],
    eyes: { driver: new THREE.Vector3().fromArray(model.eyes.driver), bonnet: new THREE.Vector3().fromArray(model.eyes.bonnet) },
    root, wheels, brakeLights, bodyMaterial: mat.paint, frontWing, rearWing,
    trackHalfWidth: model.track, exhaust: new THREE.Vector3().fromArray(model.exhaust),
  };
}
