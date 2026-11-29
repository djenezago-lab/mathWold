export const WORLD_BOUNDARY_RADIUS = 82;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function riverCenterZ(x: number): number {
  return -23 + Math.sin(x * 0.085) * 4.2 + Math.cos(x * 0.04) * 1.8;
}

/**
 * Deterministic terrain elevation mirrored from the client world math
 * so the authoritative server validates player elevation without needing Babylon.js.
 */
export function groundHeightAt(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);

  const undulation =
    Math.sin(x * 0.065) * Math.cos(z * 0.065) * 1.35 +
    Math.sin(x * 0.14 + 1.1) * Math.sin(z * 0.12 - 0.4) * 0.45;

  const academyDist = Math.hypot(x - 27, z - 16);
  const academyRise = (1 - smoothstep(7, 22, academyDist)) * 2.8;

  const libraryDist = Math.hypot(x + 25, z - 15);
  const libraryRise = (1 - smoothstep(6, 18, libraryDist)) * 1.9;

  const mountainFactor = smoothstep(48, 86, distFromCenter);
  const ridgeDetail =
    Math.sin(Math.atan2(z, x) * 7 + distFromCenter * 0.08) * 2.6 +
    Math.cos(x * 0.11 - z * 0.09) * 1.8;
  const mountainHeight = mountainFactor * (13.5 + ridgeDetail);

  let baseHeight = 1.2 + undulation + academyRise + libraryRise + mountainHeight;

  const plazaBlend = 1 - smoothstep(9.5, 16.5, distFromCenter);
  baseHeight = baseHeight * (1 - plazaBlend) + 1.2 * plazaBlend;

  const rZ = riverCenterZ(x);
  const distToRiver = Math.abs(z - rZ);
  const bridgeClearance = smoothstep(4.5, 8.5, Math.abs(x));
  const riverCarve = (1 - smoothstep(2.4, 7.2, distToRiver)) * 2.15;
  baseHeight -= riverCarve * (0.85 + 0.15 * bridgeClearance);

  return baseHeight;
}
