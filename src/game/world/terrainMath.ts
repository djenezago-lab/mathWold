export type SurfaceKind = 'plaza' | 'path' | 'riverbed' | 'meadow' | 'mountain';

export const WORLD_RADIUS = 88;
export const WATER_LEVEL = 0.18;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Centerline Z coordinate of the river running across the southern valley.
 */
export function riverCenterZ(x: number): number {
  return -23 + Math.sin(x * 0.085) * 4.2 + Math.cos(x * 0.04) * 1.8;
}

/**
 * Deterministic terrain elevation at any world (x, z) coordinate.
 * Ensures all characters, buildings, trees, and camera collision share the exact ground surface.
 */
export function groundHeightAt(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);

  // Rolling meadow hills (gentle undulation)
  const undulation =
    Math.sin(x * 0.065) * Math.cos(z * 0.065) * 1.35 +
    Math.sin(x * 0.14 + 1.1) * Math.sin(z * 0.12 - 0.4) * 0.45;

  // Elevated Academy plateau on the east-northeast rise
  const academyDist = Math.hypot(x - 27, z - 16);
  const academyRise = (1 - smoothstep(7, 22, academyDist)) * 2.8;

  // Library knoll on the northwest rise
  const libraryDist = Math.hypot(x + 25, z - 15);
  const libraryRise = (1 - smoothstep(6, 18, libraryDist)) * 1.9;

  // Outer natural mountain ring (replaces artificial walls)
  const mountainFactor = smoothstep(48, 86, distFromCenter);
  const ridgeDetail =
    Math.sin(Math.atan2(z, x) * 7 + distFromCenter * 0.08) * 2.6 +
    Math.cos(x * 0.11 - z * 0.09) * 1.8;
  const mountainHeight = mountainFactor * (13.5 + ridgeDetail);

  let baseHeight = 1.2 + undulation + academyRise + libraryRise + mountainHeight;

  // Flatten the central Villaggio dei Numeri plaza around (0, 0)
  const plazaBlend = 1 - smoothstep(9.5, 16.5, distFromCenter);
  baseHeight = baseHeight * (1 - plazaBlend) + 1.2 * plazaBlend;

  // Carve river channel south of the village
  const rZ = riverCenterZ(x);
  const distToRiver = Math.abs(z - rZ);
  const bridgeClearance = smoothstep(4.5, 8.5, Math.abs(x));
  const riverCarve = (1 - smoothstep(2.4, 7.2, distToRiver)) * 2.15;
  baseHeight -= riverCarve * (0.85 + 0.15 * bridgeClearance);

  return baseHeight;
}

export function classifySurface(x: number, z: number, height: number): SurfaceKind {
  const distFromCenter = Math.hypot(x, z);
  const rZ = riverCenterZ(x);
  const distToRiver = Math.abs(z - rZ);

  if (distToRiver < 4.3 && height < WATER_LEVEL + 0.25) {
    return 'riverbed';
  }
  if (distFromCenter < 11.2) {
    return 'plaza';
  }

  // Cobble / stone pathways connecting plaza -> bridge, academy, and library
  const onSouthBridgePath = Math.abs(x) < 2.2 && z < -9 && z > -32;
  const distToAcademyPath = pointToSegmentDistance(x, z, 8, 5, 24, 14);
  const distToLibraryPath = pointToSegmentDistance(x, z, -8, 5, -22, 13);

  if (onSouthBridgePath || distToAcademyPath < 2.1 || distToLibraryPath < 2.1) {
    return 'path';
  }

  if (distFromCenter > 56 || height > 6.4) {
    return 'mountain';
  }

  return 'meadow';
}

function pointToSegmentDistance(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const apx = px - ax;
  const apz = pz - az;
  const lenSq = abx * abx + abz * abz;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, (apx * abx + apz * abz) / lenSq)) : 0;
  const cx = ax + t * abx;
  const cz = az + t * abz;
  return Math.hypot(px - cx, pz - cz);
}
