import {
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { createRadialShadowTexture } from '../assets/proceduralTextures';
import { groundHeightAt } from '../world/terrainMath';

export interface CreateCharacterOptions {
  isRemote?: boolean;
  idPrefix?: string;
  tunicColorHex?: string;
  cloakColorHex?: string;
  initialPosition?: { x: number; y: number; z: number };
}

export interface ProvisionalCharacterHandle {
  root: TransformNode;
  torsoPivot: TransformNode;
  headPivot: TransformNode;
  leftArmPivot: TransformNode;
  rightArmPivot: TransformNode;
  leftLegPivot: TransformNode;
  rightLegPivot: TransformNode;
  lanternFrame: Mesh;
  lanternCrystal: Mesh;
  lanternLight: PointLight | null;
  contactDisc: Mesh;
  meshes: Mesh[];
  setLanternIntensity: (intensity: number) => void;
  dispose: () => void;
}

export function createProvisionalCharacter(
  scene: Scene,
  shadowGenerator: ShadowGenerator | null,
  options: CreateCharacterOptions = {}
): ProvisionalCharacterHandle {
  const isRemote = options.isRemote === true;
  const prefix = options.idPrefix ?? (isRemote ? 'remote' : 'char');
  const spawnX = options.initialPosition?.x ?? 0;
  const spawnZ = options.initialPosition?.z ?? 2.5;
  const groundY = options.initialPosition?.y ?? groundHeightAt(spawnX, spawnZ);

  const root = new TransformNode(`${prefix}_root`, scene);
  root.position.set(spawnX, groundY, spawnZ);
  root.rotation.y = Math.PI; // Face south toward plaza & bridge

  const meshes: Mesh[] = [];
  const materials: Array<PBRMaterial | StandardMaterial> = [];
  const registerMesh = (mesh: Mesh, castShadow = true) => {
    meshes.push(mesh);
    if (castShadow && shadowGenerator) {
      shadowGenerator.addShadowCaster(mesh);
    }
    return mesh;
  };

  // Materials with calibrated PBR roughness/metalness contrast
  const tunicMat = new PBRMaterial(`${prefix}_tunic_mat`, scene);
  tunicMat.albedoColor = Color3.FromHexString(options.tunicColorHex ?? '#1f4e5f');
  tunicMat.roughness = 0.78;
  tunicMat.metallic = 0.05;
  materials.push(tunicMat);

  const cloakMat = new PBRMaterial(`${prefix}_cloak_mat`, scene);
  cloakMat.albedoColor = Color3.FromHexString(options.cloakColorHex ?? '#7c2d26');
  cloakMat.roughness = 0.85;
  cloakMat.metallic = 0.02;
  materials.push(cloakMat);

  const trouserMat = new PBRMaterial(`${prefix}_trouser_mat`, scene);
  trouserMat.albedoColor = Color3.FromHexString('#2f3540');
  trouserMat.roughness = 0.86;
  trouserMat.metallic = 0.02;
  materials.push(trouserMat);

  const leatherMat = new PBRMaterial(`${prefix}_leather_mat`, scene);
  leatherMat.albedoColor = Color3.FromHexString('#593823');
  leatherMat.roughness = 0.56;
  leatherMat.metallic = 0.08;
  materials.push(leatherMat);

  const skinMat = new PBRMaterial(`${prefix}_skin_mat`, scene);
  skinMat.albedoColor = Color3.FromHexString('#d8a684');
  skinMat.roughness = 0.65;
  skinMat.metallic = 0.0;
  materials.push(skinMat);

  const hairMat = new PBRMaterial(`${prefix}_hair_mat`, scene);
  hairMat.albedoColor = Color3.FromHexString('#2c211b');
  hairMat.roughness = 0.75;
  hairMat.metallic = 0.04;
  materials.push(hairMat);

  const brassMat = new PBRMaterial(`${prefix}_brass_mat`, scene);
  brassMat.albedoColor = Color3.FromHexString('#d6a84f');
  brassMat.roughness = 0.24;
  brassMat.metallic = 0.92;
  materials.push(brassMat);

  const scrollMat = new PBRMaterial(`${prefix}_scroll_mat`, scene);
  scrollMat.albedoColor = Color3.FromHexString('#e8dcc2');
  scrollMat.roughness = 0.82;
  scrollMat.metallic = 0.0;
  materials.push(scrollMat);

  const crystalMat = new PBRMaterial(`${prefix}_crystal_mat`, scene);
  crystalMat.albedoColor = Color3.FromHexString('#7de2d1');
  crystalMat.emissiveColor = Color3.FromHexString('#34b8a8');
  crystalMat.roughness = 0.12;
  crystalMat.metallic = 0.15;
  materials.push(crystalMat);

  // Ground contact shadow disc (prevents floating appearance)
  const contactDisc = MeshBuilder.CreateDisc(`${prefix}_contact_shadow`, { radius: 0.58, tessellation: 24 }, scene);
  contactDisc.rotation.x = Math.PI / 2;
  contactDisc.position.y = 0.025;
  contactDisc.parent = root;
  const shadowMat = new StandardMaterial(`${prefix}_contact_shadow_mat`, scene);
  shadowMat.diffuseTexture = createRadialShadowTexture(scene);
  shadowMat.opacityTexture = shadowMat.diffuseTexture;
  shadowMat.disableLighting = true;
  shadowMat.emissiveColor = Color3.White();
  shadowMat.useAlphaFromDiffuseTexture = true;
  contactDisc.material = shadowMat;
  contactDisc.isPickable = false;
  materials.push(shadowMat);

  // 1. Articulated Hip Pivots, Legs & Boots (grounded at y = 0)
  const leftLegPivot = new TransformNode('char_leg_L_pivot', scene);
  leftLegPivot.parent = root;
  leftLegPivot.position.set(-0.14, 0.78, 0);

  const rightLegPivot = new TransformNode('char_leg_R_pivot', scene);
  rightLegPivot.parent = root;
  rightLegPivot.position.set(0.14, 0.78, 0);

  [leftLegPivot, rightLegPivot].forEach((legPivot, idx) => {
    const side = idx === 0 ? 'L' : 'R';
    const bootSole = registerMesh(
      MeshBuilder.CreateBox(`char_boot_sole_${side}`, { width: 0.16, height: 0.06, depth: 0.27 }, scene)
    );
    bootSole.material = leatherMat;
    bootSole.position.set(0, -0.75, 0.03);
    bootSole.parent = legPivot;

    const bootUpper = registerMesh(
      MeshBuilder.CreateCylinder(`char_boot_upper_${side}`, { diameterTop: 0.15, diameterBottom: 0.16, height: 0.24, tessellation: 12 }, scene)
    );
    bootUpper.material = leatherMat;
    bootUpper.position.set(0, -0.61, 0);
    bootUpper.parent = legPivot;

    const leg = registerMesh(
      MeshBuilder.CreateCylinder(`char_leg_${side}`, { diameterTop: 0.17, diameterBottom: 0.14, height: 0.54, tessellation: 12 }, scene)
    );
    leg.material = trouserMat;
    leg.position.set(0, -0.24, 0);
    leg.parent = legPivot;
  });

  // 2. Torso & Scholar Coat (pivoted at hips y = 0.8)
  const torsoPivot = new TransformNode('char_torso_pivot', scene);
  torsoPivot.parent = root;
  torsoPivot.position.set(0, 0.8, 0);

  const pelvis = registerMesh(
    MeshBuilder.CreateCylinder('char_pelvis', { diameterTop: 0.36, diameterBottom: 0.42, height: 0.24, tessellation: 14 }, scene)
  );
  pelvis.material = tunicMat;
  pelvis.position.set(0, 0.04, 0);
  pelvis.parent = torsoPivot;

  const torso = registerMesh(
    MeshBuilder.CreateCylinder('char_torso', { diameterTop: 0.44, diameterBottom: 0.36, height: 0.52, tessellation: 14 }, scene)
  );
  torso.material = tunicMat;
  torso.position.set(0, 0.36, 0);
  torso.scaling.set(1.08, 1, 0.78);
  torso.parent = torsoPivot;

  // Leather belt & brass astrolabe buckle
  const belt = registerMesh(
    MeshBuilder.CreateCylinder('char_belt', { diameter: 0.39, height: 0.075, tessellation: 16 }, scene)
  );
  belt.material = leatherMat;
  belt.position.set(0, 0.14, 0);
  belt.scaling.set(1.08, 1, 0.8);
  belt.parent = torsoPivot;

  const buckle = registerMesh(
    MeshBuilder.CreateTorus('char_belt_buckle', { diameter: 0.1, thickness: 0.024, tessellation: 16 }, scene)
  );
  buckle.material = brassMat;
  buckle.rotation.x = Math.PI / 2;
  buckle.position.set(0, 0.14, 0.165);
  buckle.parent = torsoPivot;

  // Shoulder Mantle / Cloak
  const mantle = registerMesh(
    MeshBuilder.CreateCylinder('char_mantle', { diameterTop: 0.46, diameterBottom: 0.56, height: 0.16, tessellation: 16 }, scene)
  );
  mantle.material = cloakMat;
  mantle.position.set(0, 0.58, 0);
  mantle.scaling.set(1.08, 1, 0.84);
  mantle.parent = torsoPivot;

  const backCape = registerMesh(
    MeshBuilder.CreateBox('char_cape', { width: 0.44, height: 0.68, depth: 0.04 }, scene)
  );
  backCape.material = cloakMat;
  backCape.position.set(0, 0.28, -0.19);
  backCape.rotation.x = 0.09;
  backCape.parent = torsoPivot;

  // Scholar Backpack Satchel + Rolled Scroll
  const satchel = registerMesh(
    MeshBuilder.CreateBox('char_satchel', { width: 0.3, height: 0.34, depth: 0.14 }, scene)
  );
  satchel.material = leatherMat;
  satchel.position.set(0, 0.36, -0.22);
  satchel.parent = torsoPivot;

  const scrollTube = registerMesh(
    MeshBuilder.CreateCylinder('char_scroll', { diameter: 0.07, height: 0.36, tessellation: 12 }, scene)
  );
  scrollTube.material = scrollMat;
  scrollTube.rotation.z = Math.PI / 2.2;
  scrollTube.position.set(0, 0.56, -0.24);
  scrollTube.parent = torsoPivot;

  // 3. Arms + Brass Astrolabe Lantern
  const leftArmPivot = new TransformNode('char_arm_L_pivot', scene);
  leftArmPivot.parent = torsoPivot;
  leftArmPivot.position.set(-0.29, 0.56, 0);

  const leftSleeve = registerMesh(
    MeshBuilder.CreateCylinder('char_arm_L', { diameterTop: 0.13, diameterBottom: 0.11, height: 0.46, tessellation: 10 }, scene)
  );
  leftSleeve.material = tunicMat;
  leftSleeve.position.set(0, -0.22, 0);
  leftSleeve.parent = leftArmPivot;

  const leftHand = registerMesh(
    MeshBuilder.CreateSphere('char_hand_L', { diameter: 0.11, segments: 10 }, scene)
  );
  leftHand.material = skinMat;
  leftHand.position.set(0, -0.47, 0);
  leftHand.parent = leftArmPivot;

  const rightArmPivot = new TransformNode('char_arm_R_pivot', scene);
  rightArmPivot.parent = torsoPivot;
  rightArmPivot.position.set(0.29, 0.56, 0);

  const rightSleeve = registerMesh(
    MeshBuilder.CreateCylinder('char_arm_R', { diameterTop: 0.13, diameterBottom: 0.11, height: 0.46, tessellation: 10 }, scene)
  );
  rightSleeve.material = tunicMat;
  rightSleeve.position.set(0, -0.22, 0);
  rightSleeve.parent = rightArmPivot;

  const rightHand = registerMesh(
    MeshBuilder.CreateSphere('char_hand_R', { diameter: 0.11, segments: 10 }, scene)
  );
  rightHand.material = skinMat;
  rightHand.position.set(0, -0.47, 0);
  rightHand.parent = rightArmPivot;

  // Brass Lantern held near right hand
  const lanternFrame = registerMesh(
    MeshBuilder.CreateTorus('char_lantern_ring', { diameter: 0.14, thickness: 0.018, tessellation: 16 }, scene),
    false
  );
  lanternFrame.material = brassMat;
  lanternFrame.position.set(0.02, -0.58, 0.12);
  lanternFrame.parent = rightArmPivot;

  const lanternCrystal = registerMesh(
    MeshBuilder.CreatePolyhedron('char_lantern_crystal', { type: 1, size: 0.05 }, scene),
    false
  );
  lanternCrystal.material = crystalMat;
  lanternCrystal.position.set(0.02, -0.58, 0.12);
  lanternCrystal.parent = rightArmPivot;

  let lanternLight: PointLight | null = null;
  if (!isRemote) {
    lanternLight = new PointLight(`${prefix}_lantern_light`, new Vector3(0.32, 1.0, 0.2), scene);
    lanternLight.parent = root;
    lanternLight.diffuse = Color3.FromHexString('#7de2d1');
    lanternLight.intensity = 0.65;
    lanternLight.range = 6.5;
  }

  // 4. Head, Hair & Scholar Cap
  const headPivot = new TransformNode(`${prefix}_head_pivot`, scene);
  headPivot.parent = torsoPivot;
  headPivot.position.set(0, 0.66, 0);

  const neck = registerMesh(
    MeshBuilder.CreateCylinder(`${prefix}_neck`, { diameter: 0.13, height: 0.1, tessellation: 10 }, scene)
  );
  neck.material = skinMat;
  neck.position.set(0, 0.03, 0);
  neck.parent = headPivot;

  const head = registerMesh(
    MeshBuilder.CreateSphere(`${prefix}_head`, { diameter: 0.29, segments: 14 }, scene)
  );
  head.material = skinMat;
  head.position.set(0, 0.19, 0);
  head.scaling.set(0.94, 1.05, 0.96);
  head.parent = headPivot;

  const hairCrown = registerMesh(
    MeshBuilder.CreateSphere(`${prefix}_hair`, { diameter: 0.305, segments: 12 }, scene)
  );
  hairCrown.material = hairMat;
  hairCrown.position.set(0, 0.23, -0.02);
  hairCrown.scaling.set(0.98, 0.9, 1.02);
  hairCrown.parent = headPivot;

  const scholarHatBrim = registerMesh(
    MeshBuilder.CreateCylinder(`${prefix}_hat_rim`, { diameterTop: 0.33, diameterBottom: 0.35, height: 0.04, tessellation: 16 }, scene)
  );
  scholarHatBrim.material = cloakMat;
  scholarHatBrim.position.set(0, 0.31, -0.01);
  scholarHatBrim.rotation.x = -0.1;
  scholarHatBrim.parent = headPivot;

  const hatPin = registerMesh(
    MeshBuilder.CreateSphere(`${prefix}_hat_pin`, { diameter: 0.055, segments: 8 }, scene),
    false
  );
  hatPin.material = brassMat;
  hatPin.position.set(0.14, 0.32, 0.06);
  hatPin.parent = headPivot;

  const setLanternIntensity = (intensity: number) => {
    if (lanternLight) {
      lanternLight.intensity = intensity;
    }
  };

  const dispose = () => {
    if (shadowGenerator) {
      for (const mesh of meshes) {
        shadowGenerator.removeShadowCaster(mesh);
      }
    }
    if (lanternLight) {
      lanternLight.dispose();
    }
    if (shadowMat.diffuseTexture) {
      shadowMat.diffuseTexture.dispose();
    }
    root.dispose(false, true);
    for (const mat of materials) {
      mat.dispose(true, false);
    }
  };

  return {
    root,
    torsoPivot,
    headPivot,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    lanternFrame,
    lanternCrystal,
    lanternLight,
    contactDisc,
    meshes,
    setLanternIntensity,
    dispose,
  };
}
