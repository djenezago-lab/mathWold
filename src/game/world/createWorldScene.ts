import {
  Color3,
  Color4,
  DirectionalLight,
  HemisphericLight,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Quaternion,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import type {
  GraphicsSettings,
  TimeOfDayPreset,
  WalkableDeck,
  WorldCollider,
} from '../../shared/types';
import {
  createCobbleTexture,
  createProceduralEnvironmentTexture,
  createRoofShingleTexture,
  createTimberPlasterTexture,
  createWaterBumpTexture,
} from '../assets/proceduralTextures';
import {
  classifySurface,
  groundHeightAt,
  riverCenterZ,
  WATER_LEVEL,
  WORLD_RADIUS,
} from './terrainMath';
import { createBoxCollider, createCylinderCollider } from './worldColliders';

export interface WorldEnvironmentHandle {
  sunLight: DirectionalLight;
  hemiLight: HemisphericLight;
  shadowGenerator: ShadowGenerator | null;
  lanternLights: PointLight[];
  sunDisc: Mesh;
  skyDome: Mesh;
  colliders: WorldCollider[];
  walkableDecks: WalkableDeck[];
  update: (elapsed: number) => void;
  applyTimeOfDay: (preset: TimeOfDayPreset) => void;
}

interface TimeOfDayPalette {
  sunPos: Vector3;
  sunColor: string;
  sunIntensity: number;
  skyTop: string;
  skyHorizon: string;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fogColor: string;
  fogDensity: number;
  lanternIntensity: number;
  envIntensity: number;
}

const TIME_PALETTES: Record<TimeOfDayPreset, TimeOfDayPalette> = {
  dawn: {
    sunPos: new Vector3(48, 22, 36),
    sunColor: '#ffbe82',
    sunIntensity: 2.2,
    skyTop: '#2e4e7e',
    skyHorizon: '#e9a984',
    hemiSky: '#a8bce0',
    hemiGround: '#4a403a',
    hemiIntensity: 0.72,
    fogColor: '#c9a495',
    fogDensity: 0.0082,
    lanternIntensity: 1.4,
    envIntensity: 0.68,
  },
  noon: {
    sunPos: new Vector3(38, 56, 32),
    sunColor: '#fff5e0',
    sunIntensity: 2.9,
    skyTop: '#3574b8',
    skyHorizon: '#c5e0f5',
    hemiSky: '#c7e2ff',
    hemiGround: '#546148',
    hemiIntensity: 0.85,
    fogColor: '#bfd9ee',
    fogDensity: 0.0065,
    lanternIntensity: 0.35,
    envIntensity: 0.85,
  },
  golden: {
    sunPos: new Vector3(-52, 18, 34),
    sunColor: '#ffb35c',
    sunIntensity: 2.65,
    skyTop: '#2a4a78',
    skyHorizon: '#f2b06d',
    hemiSky: '#ffd7b0',
    hemiGround: '#504639',
    hemiIntensity: 0.72,
    fogColor: '#d9ac82',
    fogDensity: 0.0078,
    lanternIntensity: 1.5,
    envIntensity: 0.75,
  },
  dusk: {
    sunPos: new Vector3(-56, 9, -24),
    sunColor: '#8d9ce8',
    sunIntensity: 1.15,
    skyTop: '#101b33',
    skyHorizon: '#4e5b82',
    hemiSky: '#6a7db5',
    hemiGround: '#242936',
    hemiIntensity: 0.56,
    fogColor: '#2d3957',
    fogDensity: 0.0095,
    lanternIntensity: 3.4,
    envIntensity: 0.45,
  },
};

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createWorldScene(
  scene: Scene,
  settings: GraphicsSettings,
  initialTimeOfDay: TimeOfDayPreset
): WorldEnvironmentHandle {
  // Procedural IBL reflection texture (works offline & on SwiftShader with zero external CDN requests)
  const envTex = createProceduralEnvironmentTexture(scene);
  scene.environmentTexture = envTex;
  scene.environmentIntensity = 0.78;
  scene.fogMode = Scene.FOGMODE_EXP2;

  // Lighting rig (warm directional sun + cool sky/ground hemispheric fill)
  const hemiLight = new HemisphericLight('sky_hemi', new Vector3(0, 1, 0), scene);
  const sunLight = new DirectionalLight('sun_dir', new Vector3(-0.5, -0.8, -0.4), scene);
  sunLight.position = new Vector3(38, 56, 32);
  sunLight.shadowMinZ = 5;
  sunLight.shadowMaxZ = 140;

  let shadowGenerator: ShadowGenerator | null = null;
  if (settings.shadowsEnabled) {
    shadowGenerator = new ShadowGenerator(settings.shadowMapSize, sunLight);
    shadowGenerator.usePercentageCloserFiltering = true;
    shadowGenerator.bias = 0.0006;
    shadowGenerator.normalBias = 0.025;
  }

  // Sky Dome (vertex-colored atmospheric gradient)
  const skyDome = MeshBuilder.CreateSphere('sky_dome', { diameter: 260, segments: 24 }, scene);
  skyDome.isPickable = false;
  skyDome.infiniteDistance = true;
  const skyMat = new StandardMaterial('sky_dome_mat', scene);
  skyMat.backFaceCulling = false;
  skyMat.disableLighting = true;
  skyMat.emissiveColor = Color3.White();
  skyDome.material = skyMat;

  // Glowing Sun Disc
  const sunDisc = MeshBuilder.CreateSphere('sun_disc', { diameter: 9, segments: 16 }, scene);
  sunDisc.isPickable = false;
  const sunDiscMat = new StandardMaterial('sun_disc_mat', scene);
  sunDiscMat.disableLighting = true;
  sunDiscMat.emissiveColor = Color3.FromHexString('#ffe7b0');
  sunDisc.material = sunDiscMat;

  // 1. Sculpted 3D Terrain Mesh (VertexData with surface-matched vertex colors)
  const terrain = buildTerrainMesh(scene, settings.terrainSubdivisions);
  terrain.receiveShadows = settings.shadowsEnabled;

  // 2. Central Cobblestone Plaza & Brass Meridian Inlay
  const plazaMat = new PBRMaterial('plaza_cobble_mat', scene);
  plazaMat.albedoTexture = createCobbleTexture(scene);
  plazaMat.roughness = 0.86;
  plazaMat.metallic = 0.04;

  const plazaDisc = MeshBuilder.CreateDisc('village_plaza_disc', { radius: 10.6, tessellation: 48 }, scene);
  plazaDisc.rotation.x = Math.PI / 2;
  plazaDisc.position.set(0, 1.22, 0); // +0.02 above 1.2m plaza plane to prevent Z-fighting
  plazaDisc.material = plazaMat;
  plazaDisc.receiveShadows = settings.shadowsEnabled;

  // Inlaid brass compass ring around center
  const brassMat = new PBRMaterial('world_brass_mat', scene);
  brassMat.albedoColor = Color3.FromHexString('#cfa14a');
  brassMat.roughness = 0.28;
  brassMat.metallic = 0.88;

  const compassRing = MeshBuilder.CreateTorus('plaza_compass_ring', { diameter: 7.4, thickness: 0.14, tessellation: 48 }, scene);
  compassRing.position.set(0, 1.24, 0);
  compassRing.scaling.y = 0.25;
  compassRing.material = brassMat;

  // 3. Reflective River Water Plane
  const waterBump = createWaterBumpTexture(scene);
  const waterMat = new PBRMaterial('river_water_mat', scene);
  waterMat.albedoColor = Color3.FromHexString('#1e5f74');
  waterMat.roughness = 0.14;
  waterMat.metallic = 0.25;
  waterMat.alpha = 0.86;
  waterMat.bumpTexture = waterBump;
  waterMat.bumpTexture.level = 0.35;

  const waterPlane = MeshBuilder.CreateGround('river_water', { width: WORLD_RADIUS * 2, height: 24, subdivisions: 4 }, scene);
  waterPlane.position.set(0, WATER_LEVEL, -23);
  waterPlane.material = waterMat;

  // 4. Composite Landmarks (Villaggio, Bridge, Accademia, Biblioteca, Astrolabe Sundial)
  const lanternLights: PointLight[] = [];
  const colliders: WorldCollider[] = [];
  const walkableDecks: WalkableDeck[] = [];
  const timberTex = createTimberPlasterTexture(scene);
  const roofTex = createRoofShingleTexture(scene);

  buildAstrolabeSundial(scene, 7.2, -5.2, brassMat, shadowGenerator, colliders);
  buildStoneArchBridge(scene, 0, riverCenterZ(0), brassMat, lanternLights, shadowGenerator, colliders, walkableDecks);

  buildVillageCottage(scene, -11.5, -5.8, 0.42, timberTex, roofTex, lanternLights, shadowGenerator, colliders);
  buildVillageCottage(scene, 12.2, -2.5, -0.58, timberTex, roofTex, lanternLights, shadowGenerator, colliders);
  buildVillageCottage(scene, -9.8, 10.5, 2.35, timberTex, roofTex, lanternLights, shadowGenerator, colliders);

  buildAcademyPortico(scene, 27, 16, -2.35, brassMat, shadowGenerator, colliders);
  buildLibraryRotunda(scene, -25, 15, brassMat, shadowGenerator, colliders);

  // 5. Thin-Instanced Pine/Oak Groves & Granite Boulders (minimal draw calls for 60fps mobile)
  buildInstancedForestAndRocks(scene, settings, shadowGenerator, colliders);

  // Update sky gradient colors on vertex buffer
  const updateSkyColors = (topHex: string, horizonHex: string) => {
    const positions = skyDome.getVerticesData('position');
    if (!positions) return;
    const topColor = Color3.FromHexString(topHex);
    const horizonColor = Color3.FromHexString(horizonHex);
    const colors = new Float32Array((positions.length / 3) * 4);
    for (let i = 0; i < positions.length / 3; i++) {
      const y = positions[i * 3 + 1] / 130;
      const t = Math.max(0, Math.min(1, y * 1.15));
      const c = Color3.Lerp(horizonColor, topColor, Math.pow(t, 0.7));
      colors[i * 4] = c.r;
      colors[i * 4 + 1] = c.g;
      colors[i * 4 + 2] = c.b;
      colors[i * 4 + 3] = 1;
    }
    skyDome.setVerticesData('color', colors, true);
  };

  const applyTimeOfDay = (preset: TimeOfDayPreset) => {
    const p = TIME_PALETTES[preset];
    sunLight.position = p.sunPos.clone();
    sunLight.direction = p.sunPos.scale(-1).normalize();
    sunLight.diffuse = Color3.FromHexString(p.sunColor);
    sunLight.intensity = p.sunIntensity;

    sunDisc.position = p.sunPos.normalizeToNew().scale(112);
    sunDiscMat.emissiveColor = Color3.FromHexString(p.sunColor);

    hemiLight.diffuse = Color3.FromHexString(p.hemiSky);
    hemiLight.groundColor = Color3.FromHexString(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;

    const fogC = Color3.FromHexString(p.fogColor);
    scene.fogColor = fogC;
    scene.fogDensity = p.fogDensity;
    scene.clearColor = new Color4(fogC.r, fogC.g, fogC.b, 1);
    scene.environmentIntensity = p.envIntensity;

    updateSkyColors(p.skyTop, p.skyHorizon);

    lanternLights.forEach((light) => {
      light.intensity = p.lanternIntensity;
    });
  };

  applyTimeOfDay(initialTimeOfDay);

  const update = (elapsed: number) => {
    waterBump.uOffset = elapsed * 0.028;
    waterBump.vOffset = Math.sin(elapsed * 0.35) * 0.04;
  };

  return {
    sunLight,
    hemiLight,
    shadowGenerator,
    lanternLights,
    sunDisc,
    skyDome,
    colliders,
    walkableDecks,
    update,
    applyTimeOfDay,
  };
}

function buildTerrainMesh(scene: Scene, subdivisions: number): Mesh {
  const size = WORLD_RADIUS * 2;
  const cols = subdivisions;
  const rows = subdivisions;
  const positions: number[] = [];
  const indices: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];

  const meadowLow = Color3.FromHexString('#4c6b3c');
  const meadowHigh = Color3.FromHexString('#6b8a47');
  const pathColor = Color3.FromHexString('#9c8769');
  const riverSand = Color3.FromHexString('#877a63');
  const cliffRock = Color3.FromHexString('#6d6b66');
  const snowTip = Color3.FromHexString('#b6bdc4');

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const z = (v - 0.5) * size;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const x = (u - 0.5) * size;
      const y = groundHeightAt(x, z);
      positions.push(x, y, z);
      uvs.push(u * 12, v * 12);

      const surface = classifySurface(x, z, y);
      let col: Color3;
      if (surface === 'riverbed') {
        col = riverSand;
      } else if (surface === 'path' || surface === 'plaza') {
        col = pathColor;
      } else if (surface === 'mountain') {
        const t = Math.max(0, Math.min(1, (y - 6.5) / 10));
        col = Color3.Lerp(cliffRock, snowTip, t * 0.45);
      } else {
        const blend = Math.max(0, Math.min(1, (y - 0.6) / 3.5));
        col = Color3.Lerp(meadowLow, meadowHigh, blend);
      }
      colors.push(col.r, col.g, col.b, 1);
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i0 = r * (cols + 1) + c;
      const i1 = i0 + 1;
      const i2 = i0 + (cols + 1);
      const i3 = i2 + 1;
      indices.push(i0, i2, i1);
      indices.push(i1, i2, i3);
    }
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);

  const terrain = new Mesh('valley_terrain', scene);
  const vData = new VertexData();
  vData.positions = positions;
  vData.indices = indices;
  vData.normals = normals;
  vData.colors = colors;
  vData.uvs = uvs;
  vData.applyToMesh(terrain);

  const terrainMat = new PBRMaterial('terrain_pbr_mat', scene);
  terrainMat.albedoColor = Color3.White();
  terrainMat.roughness = 0.94;
  terrainMat.metallic = 0.0;
  terrain.material = terrainMat;

  return terrain;
}

function buildAstrolabeSundial(
  scene: Scene,
  x: number,
  z: number,
  brassMat: PBRMaterial,
  shadowGenerator: ShadowGenerator | null,
  colliders: WorldCollider[]
): void {
  const y = groundHeightAt(x, z);
  const root = new TransformNode('astrolabe_monument', scene);
  root.position.set(x, y, z);
  colliders.push(createCylinderCollider('astrolabe_monument', x, z, 1.32, y - 0.5, y + 3.2));

  const stoneMat = new PBRMaterial('sundial_stone_mat', scene);
  stoneMat.albedoColor = Color3.FromHexString('#9b958a');
  stoneMat.roughness = 0.82;
  stoneMat.metallic = 0.04;

  const base1 = MeshBuilder.CreateCylinder('sundial_base_1', { diameter: 2.6, height: 0.24, tessellation: 8 }, scene);
  base1.position.y = 0.12;
  base1.material = stoneMat;
  base1.parent = root;

  const base2 = MeshBuilder.CreateCylinder('sundial_base_2', { diameter: 1.8, height: 0.26, tessellation: 8 }, scene);
  base2.position.y = 0.37;
  base2.material = stoneMat;
  base2.parent = root;

  const pedestal = MeshBuilder.CreateCylinder('sundial_pedestal', { diameterTop: 0.62, diameterBottom: 0.84, height: 1.05, tessellation: 12 }, scene);
  pedestal.position.y = 1.02;
  pedestal.material = stoneMat;
  pedestal.parent = root;

  const ringOuter = MeshBuilder.CreateTorus('sundial_ring_outer', { diameter: 1.15, thickness: 0.07, tessellation: 24 }, scene);
  ringOuter.position.y = 2.05;
  ringOuter.rotation.z = 0.35;
  ringOuter.material = brassMat;
  ringOuter.parent = root;

  const ringInner = MeshBuilder.CreateTorus('sundial_ring_inner', { diameter: 0.85, thickness: 0.055, tessellation: 24 }, scene);
  ringInner.position.y = 2.05;
  ringInner.rotation.x = 0.72;
  ringInner.material = brassMat;
  ringInner.parent = root;

  const crystalMat = new PBRMaterial('sundial_crystal_mat', scene);
  crystalMat.albedoColor = Color3.FromHexString('#ffd074');
  crystalMat.emissiveColor = Color3.FromHexString('#c98624');
  crystalMat.roughness = 0.15;
  crystalMat.metallic = 0.25;

  const core = MeshBuilder.CreatePolyhedron('sundial_core', { type: 1, size: 0.2 }, scene);
  core.position.y = 2.05;
  core.material = crystalMat;
  core.parent = root;

  if (shadowGenerator) {
    [base1, base2, pedestal, ringOuter, ringInner].forEach((m) => shadowGenerator.addShadowCaster(m));
  }
}

function buildVillageCottage(
  scene: Scene,
  x: number,
  z: number,
  rotY: number,
  timberTex: ReturnType<typeof createTimberPlasterTexture>,
  roofTex: ReturnType<typeof createRoofShingleTexture>,
  lanternLights: PointLight[],
  shadowGenerator: ShadowGenerator | null,
  colliders: WorldCollider[]
): void {
  const y = groundHeightAt(x, z);
  const root = new TransformNode(`cottage_${x}_${z}`, scene);
  root.position.set(x, y - 0.15, z); // Sink foundation slightly so sloped terrain never shows gaps
  root.rotation.y = rotY;
  colliders.push(createBoxCollider(`cottage_${x}_${z}`, x, z, 5.4, 4.4, rotY, y - 1, y + 6.5));

  const stoneMat = new PBRMaterial(`cottage_stone_${x}`, scene);
  stoneMat.albedoColor = Color3.FromHexString('#6e6b65');
  stoneMat.roughness = 0.9;
  stoneMat.metallic = 0.02;

  const wallMat = new PBRMaterial(`cottage_wall_${x}`, scene);
  wallMat.albedoTexture = timberTex;
  wallMat.roughness = 0.84;
  wallMat.metallic = 0.02;

  const roofMat = new PBRMaterial(`cottage_roof_${x}`, scene);
  roofMat.albedoTexture = roofTex;
  roofMat.roughness = 0.76;
  roofMat.metallic = 0.06;

  const woodMat = new PBRMaterial(`cottage_wood_${x}`, scene);
  woodMat.albedoColor = Color3.FromHexString('#4a3322');
  woodMat.roughness = 0.75;
  woodMat.metallic = 0.04;

  const windowGlowMat = new PBRMaterial(`cottage_win_${x}`, scene);
  windowGlowMat.albedoColor = Color3.FromHexString('#ffdca0');
  windowGlowMat.emissiveColor = Color3.FromHexString('#d6933a');
  windowGlowMat.roughness = 0.25;
  windowGlowMat.metallic = 0.1;

  // Foundation plinth
  const plinth = MeshBuilder.CreateBox('cottage_plinth', { width: 5.4, height: 0.7, depth: 4.4 }, scene);
  plinth.position.y = 0.35;
  plinth.material = stoneMat;
  plinth.parent = root;

  // Main timber-plaster body
  const body = MeshBuilder.CreateBox('cottage_body', { width: 5.0, height: 2.8, depth: 4.0 }, scene);
  body.position.y = 2.05;
  body.material = wallMat;
  body.parent = root;

  // Pitched roof (3-sided prism)
  const roof = MeshBuilder.CreateCylinder('cottage_roof', { diameter: 4.9, height: 5.6, tessellation: 3 }, scene);
  roof.rotation.z = Math.PI / 2;
  roof.rotation.x = Math.PI / 6;
  roof.scaling.set(1.05, 1, 0.96);
  roof.position.y = 4.28;
  roof.material = roofMat;
  roof.parent = root;

  // Stone chimney
  const chimney = MeshBuilder.CreateBox('cottage_chimney', { width: 0.72, height: 2.2, depth: 0.72 }, scene);
  chimney.position.set(1.5, 4.7, -0.9);
  chimney.material = stoneMat;
  chimney.parent = root;

  // Wooden door & porch awning
  const door = MeshBuilder.CreateBox('cottage_door', { width: 1.05, height: 1.9, depth: 0.14 }, scene);
  door.position.set(0, 1.55, 2.02);
  door.material = woodMat;
  door.parent = root;

  // Warm glowing windows
  [-1.45, 1.45].forEach((wx, idx) => {
    const win = MeshBuilder.CreateBox(`cottage_win_${idx}`, { width: 0.85, height: 0.9, depth: 0.12 }, scene);
    win.position.set(wx, 2.25, 2.01);
    win.material = windowGlowMat;
    win.parent = root;
  });

  // Porch lantern light
  const porchLight = new PointLight(`cottage_light_${x}`, new Vector3(0, 2.7, 2.6), scene);
  porchLight.parent = root;
  porchLight.diffuse = Color3.FromHexString('#ffb65c');
  porchLight.range = 10;
  lanternLights.push(porchLight);

  if (shadowGenerator) {
    [plinth, body, roof, chimney].forEach((m) => shadowGenerator.addShadowCaster(m));
  }
}

function buildAcademyPortico(
  scene: Scene,
  x: number,
  z: number,
  rotY: number,
  brassMat: PBRMaterial,
  shadowGenerator: ShadowGenerator | null,
  colliders: WorldCollider[]
): void {
  const y = groundHeightAt(x, z);
  const root = new TransformNode('academy_portico', scene);
  root.position.set(x, y - 0.2, z);
  root.rotation.y = rotY;
  colliders.push(createBoxCollider('academy_portico', x, z, 10.6, 8.6, rotY, y - 1, y + 8));

  const marbleMat = new PBRMaterial('academy_marble_mat', scene);
  marbleMat.albedoColor = Color3.FromHexString('#e5ded0');
  marbleMat.roughness = 0.45;
  marbleMat.metallic = 0.05;

  const slateMat = new PBRMaterial('academy_slate_mat', scene);
  slateMat.albedoColor = Color3.FromHexString('#36495c');
  slateMat.roughness = 0.62;
  slateMat.metallic = 0.15;

  // Stepped terrace
  const step1 = MeshBuilder.CreateBox('acad_step1', { width: 10.6, height: 0.6, depth: 8.6 }, scene);
  step1.position.y = 0.3;
  step1.material = marbleMat;
  step1.parent = root;

  const step2 = MeshBuilder.CreateBox('acad_step2', { width: 9.6, height: 0.4, depth: 7.6 }, scene);
  step2.position.y = 0.8;
  step2.material = marbleMat;
  step2.parent = root;

  // Main hall volume
  const hall = MeshBuilder.CreateBox('acad_hall', { width: 8.4, height: 4.2, depth: 5.2 }, scene);
  hall.position.set(0, 3.1, -0.8);
  hall.material = marbleMat;
  hall.parent = root;

  // 4 Portico Columns
  [-3.4, -1.2, 1.2, 3.4].forEach((cx, idx) => {
    const col = MeshBuilder.CreateCylinder(`acad_col_${idx}`, { diameterTop: 0.5, diameterBottom: 0.62, height: 4.1, tessellation: 14 }, scene);
    col.position.set(cx, 3.05, 2.8);
    col.material = marbleMat;
    col.parent = root;
    if (shadowGenerator) shadowGenerator.addShadowCaster(col);
  });

  // Roof & Pediment
  const roof = MeshBuilder.CreateCylinder('acad_pediment', { diameter: 8.8, height: 10.2, tessellation: 3 }, scene);
  roof.rotation.z = Math.PI / 2;
  roof.rotation.x = Math.PI / 6;
  roof.scaling.set(0.62, 1, 1.05);
  roof.position.set(0, 6.1, 0.4);
  roof.material = slateMat;
  roof.parent = root;

  const emblem = MeshBuilder.CreateTorus('acad_emblem', { diameter: 1.4, thickness: 0.12, tessellation: 24 }, scene);
  emblem.position.set(0, 6.2, 3.45);
  emblem.material = brassMat;
  emblem.parent = root;

  if (shadowGenerator) {
    [step1, hall, roof].forEach((m) => shadowGenerator.addShadowCaster(m));
  }
}

function buildLibraryRotunda(
  scene: Scene,
  x: number,
  z: number,
  brassMat: PBRMaterial,
  shadowGenerator: ShadowGenerator | null,
  colliders: WorldCollider[]
): void {
  const y = groundHeightAt(x, z);
  const root = new TransformNode('library_rotunda', scene);
  root.position.set(x, y - 0.2, z);
  colliders.push(createCylinderCollider('library_rotunda', x, z, 4.4, y - 1, y + 8));

  const stoneMat = new PBRMaterial('lib_stone_mat', scene);
  stoneMat.albedoColor = Color3.FromHexString('#cfc5b4');
  stoneMat.roughness = 0.72;
  stoneMat.metallic = 0.04;

  const domeMat = new PBRMaterial('lib_dome_mat', scene);
  domeMat.albedoColor = Color3.FromHexString('#2e6f68'); // Verdigris copper dome
  domeMat.roughness = 0.36;
  domeMat.metallic = 0.65;

  const plinth = MeshBuilder.CreateCylinder('lib_plinth', { diameter: 8.8, height: 0.7, tessellation: 8 }, scene);
  plinth.position.y = 0.35;
  plinth.material = stoneMat;
  plinth.parent = root;

  const cylinder = MeshBuilder.CreateCylinder('lib_body', { diameter: 7.4, height: 3.8, tessellation: 12 }, scene);
  cylinder.position.y = 2.6;
  cylinder.material = stoneMat;
  cylinder.parent = root;

  const dome = MeshBuilder.CreateSphere('lib_dome', { diameter: 7.6, segments: 16 }, scene);
  dome.position.y = 4.4;
  dome.scaling.y = 0.72;
  dome.material = domeMat;
  dome.parent = root;

  const spire = MeshBuilder.CreateCylinder('lib_spire', { diameterTop: 0.06, diameterBottom: 0.28, height: 1.4, tessellation: 10 }, scene);
  spire.position.y = 7.5;
  spire.material = brassMat;
  spire.parent = root;

  if (shadowGenerator) {
    [plinth, cylinder, dome].forEach((m) => shadowGenerator.addShadowCaster(m));
  }
}

function buildStoneArchBridge(
  scene: Scene,
  x: number,
  z: number,
  brassMat: PBRMaterial,
  lanternLights: PointLight[],
  shadowGenerator: ShadowGenerator | null,
  colliders: WorldCollider[],
  walkableDecks: WalkableDeck[]
): void {
  const root = new TransformNode('stone_bridge', scene);
  root.position.set(x, 0.85, z);

  // Walkable bridge deck spanning the river
  walkableDecks.push({
    id: 'stone_bridge_deck',
    minX: x - 2.1,
    maxX: x + 2.1,
    minZ: z - 5.7,
    maxZ: z + 5.7,
    topY: 0.85 + 0.22 + 0.225,
    rampZ: 1.8,
  });

  // Solid side parapets so player stays on bridge
  colliders.push(createBoxCollider('bridge_rail_L', x - 2.0, z, 0.45, 11.4, 0, 0.5, 3.2));
  colliders.push(createBoxCollider('bridge_rail_R', x + 2.0, z, 0.45, 11.4, 0, 0.5, 3.2));

  const stoneMat = new PBRMaterial('bridge_stone_mat', scene);
  stoneMat.albedoColor = Color3.FromHexString('#878178');
  stoneMat.roughness = 0.88;
  stoneMat.metallic = 0.03;

  const deck = MeshBuilder.CreateBox('bridge_deck', { width: 4.4, height: 0.45, depth: 11.4 }, scene);
  deck.position.y = 0.22;
  deck.material = stoneMat;
  deck.parent = root;

  // Side parapets & corner lantern pillars
  [-2.0, 2.0].forEach((px, idx) => {
    const rail = MeshBuilder.CreateBox(`bridge_rail_${idx}`, { width: 0.38, height: 0.9, depth: 11.4 }, scene);
    rail.position.set(px, 0.85, 0);
    rail.material = stoneMat;
    rail.parent = root;
    if (shadowGenerator) shadowGenerator.addShadowCaster(rail);
  });

  [[-2.0, 5.2], [2.0, 5.2], [-2.0, -5.2], [2.0, -5.2]].forEach(([lx, lz], idx) => {
    const post = MeshBuilder.CreateBox(`bridge_post_${idx}`, { width: 0.52, height: 1.55, depth: 0.52 }, scene);
    post.position.set(lx, 1.15, lz);
    post.material = stoneMat;
    post.parent = root;

    const lantern = MeshBuilder.CreateSphere(`bridge_orb_${idx}`, { diameter: 0.34, segments: 10 }, scene);
    lantern.position.set(lx, 2.05, lz);
    lantern.material = brassMat;
    lantern.parent = root;
  });

  const bridgeLight = new PointLight('bridge_center_light', new Vector3(0, 3.0, 0), scene);
  bridgeLight.parent = root;
  bridgeLight.diffuse = Color3.FromHexString('#ffbd6b');
  bridgeLight.range = 14;
  lanternLights.push(bridgeLight);

  if (shadowGenerator) shadowGenerator.addShadowCaster(deck);
}

function buildInstancedForestAndRocks(
  scene: Scene,
  settings: GraphicsSettings,
  shadowGenerator: ShadowGenerator | null,
  colliders: WorldCollider[]
): void {
  const rand = seededRand(2026);

  // Base composite pine tree prototypes (3 parts: trunk, lower crown, upper crown)
  const barkMat = new PBRMaterial('pine_bark_mat', scene);
  barkMat.albedoColor = Color3.FromHexString('#4d3625');
  barkMat.roughness = 0.92;
  barkMat.metallic = 0.0;

  const foliageLowerMat = new PBRMaterial('pine_foliage_lower_mat', scene);
  foliageLowerMat.albedoColor = Color3.FromHexString('#2e5232');
  foliageLowerMat.roughness = 0.86;
  foliageLowerMat.metallic = 0.02;

  const foliageUpperMat = new PBRMaterial('pine_foliage_upper_mat', scene);
  foliageUpperMat.albedoColor = Color3.FromHexString('#3b693c');
  foliageUpperMat.roughness = 0.84;
  foliageUpperMat.metallic = 0.02;

  const trunkProto = MeshBuilder.CreateCylinder('tree_trunk_proto', { diameterTop: 0.28, diameterBottom: 0.52, height: 2.2, tessellation: 8 }, scene);
  trunkProto.material = barkMat;

  const crownLowProto = MeshBuilder.CreateCylinder('tree_crown_low_proto', { diameterTop: 0.4, diameterBottom: 2.8, height: 2.6, tessellation: 9 }, scene);
  crownLowProto.material = foliageLowerMat;

  const crownTopProto = MeshBuilder.CreateCylinder('tree_crown_top_proto', { diameterTop: 0.05, diameterBottom: 2.0, height: 2.3, tessellation: 9 }, scene);
  crownTopProto.material = foliageUpperMat;

  const trunkMatrices: Matrix[] = [];
  const lowMatrices: Matrix[] = [];
  const topMatrices: Matrix[] = [];
  const foliageColors: number[] = [];

  let placed = 0;
  let attempts = 0;
  while (placed < settings.treeCount && attempts < 800) {
    attempts++;
    const angle = rand() * Math.PI * 2;
    const radius = 17 + rand() * 52;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const y = groundHeightAt(x, z);
    const surface = classifySurface(x, z, y);

    if (surface !== 'meadow' && surface !== 'mountain') continue;
    // Keep clear of cottages, academy, library, and bridge
    if (Math.hypot(x - 27, z - 16) < 11) continue;
    if (Math.hypot(x + 25, z - 15) < 10) continue;
    if (Math.hypot(x + 11.5, z + 5.8) < 6) continue;
    if (Math.hypot(x - 12.2, z + 2.5) < 6) continue;
    if (Math.hypot(x + 9.8, z - 10.5) < 6) continue;
    if (Math.abs(x) < 6 && Math.abs(z - riverCenterZ(0)) < 10) continue;

    const scale = 0.82 + rand() * 0.52;
    const rotY = rand() * Math.PI * 2;
    const tint = 0.82 + rand() * 0.34;

    const rotQuat = Quaternion.RotationYawPitchRoll(rotY, 0, 0);
    const trunkMat = Matrix.Compose(
      new Vector3(scale, scale, scale),
      rotQuat,
      new Vector3(x, y + 1.0 * scale, z)
    );
    const lowMat = Matrix.Compose(
      new Vector3(scale, scale, scale),
      rotQuat,
      new Vector3(x, y + 2.75 * scale, z)
    );
    const topMat = Matrix.Compose(
      new Vector3(scale, scale, scale),
      rotQuat,
      new Vector3(x, y + 4.25 * scale, z)
    );

    trunkMatrices.push(trunkMat);
    lowMatrices.push(lowMat);
    topMatrices.push(topMat);
    foliageColors.push(0.24 * tint, 0.45 * tint, 0.25 * tint, 1);
    colliders.push(createCylinderCollider(`tree_${placed}`, x, z, 0.38 * scale, y - 0.5, y + 6 * scale));
    placed++;
  }

  const pushMatrices = (mesh: Mesh, mats: Matrix[]) => {
    const buf = new Float32Array(mats.length * 16);
    mats.forEach((m, i) => m.copyToArray(buf, i * 16));
    mesh.thinInstanceSetBuffer('matrix', buf, 16, true);
    mesh.thinInstanceRefreshBoundingInfo(true);
  };

  if (trunkMatrices.length > 0) {
    pushMatrices(trunkProto, trunkMatrices);
    pushMatrices(crownLowProto, lowMatrices);
    pushMatrices(crownTopProto, topMatrices);
    crownLowProto.thinInstanceSetBuffer('color', new Float32Array(foliageColors), 4, true);
    crownTopProto.thinInstanceSetBuffer('color', new Float32Array(foliageColors), 4, true);
    if (shadowGenerator) {
      shadowGenerator.addShadowCaster(trunkProto);
      shadowGenerator.addShadowCaster(crownLowProto);
    }
  } else {
    trunkProto.setEnabled(false);
    crownLowProto.setEnabled(false);
    crownTopProto.setEnabled(false);
  }

  // Granite Boulders along riverbanks & mountain foothills
  const rockMat = new PBRMaterial('boulder_mat', scene);
  rockMat.albedoColor = Color3.FromHexString('#77756f');
  rockMat.roughness = 0.9;
  rockMat.metallic = 0.04;

  const rockProto = MeshBuilder.CreatePolyhedron('rock_proto', { type: 2, size: 1.1 }, scene);
  rockProto.material = rockMat;

  const rockMatrices: Matrix[] = [];
  for (let i = 0; i < settings.rockCount; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = 15 + rand() * 58;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const y = groundHeightAt(x, z);
    const sx = 0.6 + rand() * 1.4;
    const sy = 0.45 + rand() * 0.9;
    const sz = 0.6 + rand() * 1.3;
    rockMatrices.push(
      Matrix.Compose(
        new Vector3(sx, sy, sz),
        Quaternion.RotationYawPitchRoll(rand() * 6, rand() * 0.5, rand() * 0.5),
        new Vector3(x, y + 0.2 * sy, z)
      )
    );
    colliders.push(createCylinderCollider(`rock_${i}`, x, z, Math.max(sx, sz) * 0.88, y - 0.5, y + sy * 1.6));
  }

  if (rockMatrices.length > 0) {
    pushMatrices(rockProto, rockMatrices);
    if (shadowGenerator) shadowGenerator.addShadowCaster(rockProto);
  } else {
    rockProto.setEnabled(false);
  }
}
