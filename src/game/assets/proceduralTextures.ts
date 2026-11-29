import {
  Constants,
  DynamicTexture,
  RawCubeTexture,
  Scene,
  Texture,
} from '@babylonjs/core';

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Generates a procedural 6-face sky & studio bounce cubemap (zero external URLs)
 * so Babylon PBRMaterials render rich metallic and dielectric reflections.
 */
export function createProceduralEnvironmentTexture(scene: Scene): RawCubeTexture {
  const size = 32;
  const faces: Uint8Array[] = [];

  // Cube face basis vectors: [right, up, forward]
  const faceAxes: Array<[number[], number[], number[]]> = [
    [[0, 0, -1], [0, -1, 0], [1, 0, 0]],   // +X
    [[0, 0, 1], [0, -1, 0], [-1, 0, 0]],   // -X
    [[1, 0, 0], [0, 0, 1], [0, 1, 0]],     // +Y
    [[1, 0, 0], [0, 0, -1], [0, -1, 0]],   // -Y
    [[1, 0, 0], [0, -1, 0], [0, 0, 1]],    // +Z
    [[-1, 0, 0], [0, -1, 0], [0, 0, -1]],  // -Z
  ];

  const sunDir = [0.55, 0.62, 0.56];
  const sunLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]);
  sunDir[0] /= sunLen;
  sunDir[1] /= sunLen;
  sunDir[2] /= sunLen;

  for (let f = 0; f < 6; f++) {
    const data = new Uint8Array(size * size * 4);
    const [right, up, forward] = faceAxes[f];

    for (let y = 0; y < size; y++) {
      const v = (2 * (y + 0.5)) / size - 1;
      for (let x = 0; x < size; x++) {
        const u = (2 * (x + 0.5)) / size - 1;
        const dx = forward[0] + u * right[0] + v * up[0];
        const dy = forward[1] + u * right[1] + v * up[1];
        const dz = forward[2] + u * right[2] + v * up[2];
        const len = Math.hypot(dx, dy, dz) || 1;
        const nx = dx / len;
        const ny = dy / len;
        const nz = dz / len;

        let r: number;
        let g: number;
        let b: number;

        if (ny >= 0) {
          // Sky zenith to warm horizon gradient
          const t = Math.pow(ny, 0.55);
          r = 212 * (1 - t) + 74 * t;
          g = 224 * (1 - t) + 132 * t;
          b = 235 * (1 - t) + 214 * t;

          const sunDot = Math.max(0, nx * sunDir[0] + ny * sunDir[1] + nz * sunDir[2]);
          const sunGlow = Math.pow(sunDot, 14) * 110 + Math.pow(sunDot, 4) * 35;
          r = Math.min(255, r + sunGlow * 1.05);
          g = Math.min(255, g + sunGlow * 0.92);
          b = Math.min(255, b + sunGlow * 0.72);
        } else {
          // Ground meadow / stone bounce
          const t = Math.pow(-ny, 0.6);
          r = 148 * (1 - t) + 64 * t;
          g = 152 * (1 - t) + 84 * t;
          b = 132 * (1 - t) + 54 * t;
        }

        const idx = (y * size + x) * 4;
        data[idx] = Math.round(r);
        data[idx + 1] = Math.round(g);
        data[idx + 2] = Math.round(b);
        data[idx + 3] = 255;
      }
    }
    faces.push(data);
  }

  const cube = new RawCubeTexture(
    scene,
    faces,
    size,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE
  );
  cube.name = 'procedural_env_cubemap';
  cube.gammaSpace = true;
  return cube;
}

export function createCobbleTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('cobble_albedo', { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const rand = seededRandom(1042);

  ctx.fillStyle = '#5c5852';
  ctx.fillRect(0, 0, 512, 512);

  const rows = 10;
  const cols = 10;
  const cellW = 512 / cols;
  const cellH = 512 / rows;

  for (let row = 0; row < rows; row++) {
    const offset = row % 2 === 0 ? 0 : cellW * 0.5;
    for (let col = -1; col <= cols; col++) {
      const x = col * cellW + offset + (rand() - 0.5) * 4;
      const y = row * cellH + (rand() - 0.5) * 3;
      const w = cellW - 6;
      const h = cellH - 6;

      const shade = 128 + Math.floor((rand() - 0.5) * 38);
      const warm = Math.floor(rand() * 14);
      ctx.fillStyle = `rgb(${shade + warm}, ${shade + Math.floor(warm * 0.6)}, ${shade - 4})`;
      ctx.beginPath();
      ctx.roundRect(x + 3, y + 3, w, h, 8);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,250,240,0.16)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 5;
  tex.vScale = 5;
  tex.anisotropicFilteringLevel = 8;
  tex.update();
  return tex;
}

export function createTimberPlasterTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('timber_plaster', { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext();
  const rand = seededRandom(773);

  // Warm lime plaster base
  ctx.fillStyle = '#dfd5c3';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle plaster grain
  for (let i = 0; i < 1400; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const alpha = 0.03 + rand() * 0.05;
    ctx.fillStyle = rand() > 0.5 ? `rgba(120,104,84,${alpha})` : `rgba(255,250,240,${alpha})`;
    ctx.fillRect(x, y, 3, 3);
  }

  // Timber frame beams
  ctx.fillStyle = '#4f3827';
  ctx.fillRect(0, 0, 512, 34);
  ctx.fillRect(0, 478, 512, 34);
  ctx.fillRect(0, 236, 512, 28);
  ctx.fillRect(0, 0, 32, 512);
  ctx.fillRect(480, 0, 32, 512);
  ctx.fillRect(242, 0, 28, 512);

  // Diagonal bracing
  ctx.strokeStyle = '#4f3827';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(28, 250);
  ctx.lineTo(246, 30);
  ctx.moveTo(484, 250);
  ctx.lineTo(266, 30);
  ctx.stroke();

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 8;
  tex.update();
  return tex;
}

export function createRoofShingleTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('roof_shingles', { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext();
  const rand = seededRandom(308);

  ctx.fillStyle = '#5a3326';
  ctx.fillRect(0, 0, 512, 512);

  const rows = 14;
  const cols = 12;
  const w = 512 / cols;
  const h = 512 / rows;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : w * 0.5;
    for (let c = -1; c <= cols; c++) {
      const shadeR = 112 + Math.floor((rand() - 0.5) * 28);
      const shadeG = 58 + Math.floor((rand() - 0.5) * 16);
      const shadeB = 44 + Math.floor((rand() - 0.5) * 12);
      ctx.fillStyle = `rgb(${shadeR}, ${shadeG}, ${shadeB})`;
      ctx.fillRect(c * w + offset + 1, r * h + 1, w - 2, h - 3);
    }
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 2;
  tex.vScale = 2;
  tex.anisotropicFilteringLevel = 8;
  tex.update();
  return tex;
}

export function createWaterBumpTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('water_normal_pattern', { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = '#8080ff';
  ctx.fillRect(0, 0, 256, 256);

  const rand = seededRandom(991);
  for (let i = 0; i < 160; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const rx = 10 + rand() * 26;
    const ry = 4 + rand() * 10;
    const grad = ctx.createRadialGradient(x, y, 1, x, y, rx);
    grad.addColorStop(0, 'rgba(155, 165, 255, 0.45)');
    grad.addColorStop(0.5, 'rgba(105, 115, 245, 0.25)');
    grad.addColorStop(1, 'rgba(128, 128, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 6;
  tex.vScale = 6;
  tex.update();
  return tex;
}

export function createRadialShadowTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('contact_shadow', { width: 128, height: 128 }, scene, true);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 128, 128);
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(12, 16, 22, 0.55)');
  grad.addColorStop(0.55, 'rgba(12, 16, 22, 0.22)');
  grad.addColorStop(1, 'rgba(12, 16, 22, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  tex.hasAlpha = true;
  tex.update();
  return tex;
}
