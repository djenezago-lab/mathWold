import type { BoxCollider, CylinderCollider, WalkableDeck, WorldCollider } from '../../shared/types';
import { groundHeightAt } from './terrainMath';

export function createBoxCollider(
  id: string,
  x: number,
  z: number,
  width: number,
  depth: number,
  rotY: number,
  minY: number,
  maxY: number
): BoxCollider {
  return {
    kind: 'box',
    id,
    x,
    z,
    halfW: width * 0.5,
    halfD: depth * 0.5,
    cosYaw: Math.cos(-rotY),
    sinYaw: Math.sin(-rotY),
    minY,
    maxY,
  };
}

export function createCylinderCollider(
  id: string,
  x: number,
  z: number,
  radius: number,
  minY: number,
  maxY: number
): CylinderCollider {
  return {
    kind: 'cylinder',
    id,
    x,
    z,
    radius,
    minY,
    maxY,
  };
}

/**
 * Returns the effective walkable floor elevation at (x, z), accounting for
 * the underlying terrain height and any elevated walkable structures (e.g. bridge deck, academy terrace).
 */
export function getWalkableFloorHeight(
  x: number,
  z: number,
  currentY: number,
  decks: WalkableDeck[]
): number {
  let floorY = groundHeightAt(x, z);

  for (let i = 0; i < decks.length; i++) {
    const deck = decks[i];
    if (x < deck.minX || x > deck.maxX) continue;

    if (z >= deck.minZ && z <= deck.maxZ) {
      // Only snap onto deck if player is near or above the deck plane (prevents teleporting up from underneath)
      if (currentY >= deck.topY - 0.85 && deck.topY > floorY) {
        floorY = deck.topY;
      }
    } else if (deck.rampZ && deck.rampZ > 0) {
      // Smooth entry/exit ramp along Z ends of the stone bridge
      const distOutside = z < deck.minZ ? deck.minZ - z : z - deck.maxZ;
      if (distOutside < deck.rampZ) {
        const t = 1 - distOutside / deck.rampZ;
        const rampY = floorY + (deck.topY - floorY) * (t * t * (3 - 2 * t));
        if (currentY >= rampY - 0.85 && rampY > floorY) {
          floorY = rampY;
        }
      }
    }
  }

  return floorY;
}

/**
 * Tests whether a 3D point (px, py, pz) intersects any solid world collider.
 * Used by camera collision checks to avoid clipping inside buildings.
 */
export function isPointInsideCollider(
  px: number,
  py: number,
  pz: number,
  padding: number,
  colliders: WorldCollider[]
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (py < c.minY || py > c.maxY) continue;

    if (c.kind === 'cylinder') {
      const dx = px - c.x;
      const dz = pz - c.z;
      const r = c.radius + padding;
      if (dx * dx + dz * dz < r * r) return true;
    } else {
      const dx = px - c.x;
      const dz = pz - c.z;
      const localX = dx * c.cosYaw - dz * c.sinYaw;
      const localZ = dx * c.sinYaw + dz * c.cosYaw;
      if (
        Math.abs(localX) < c.halfW + padding &&
        Math.abs(localZ) < c.halfD + padding
      ) {
        return true;
      }
    }
  }
  return false;
}
