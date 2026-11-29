import { schema, t, type SchemaType } from '@colyseus/schema';

export const PlayerState = schema(
  {
    sessionId: t.string().default(''),
    x: t.float32().default(0),
    y: t.float32().default(1.2),
    z: t.float32().default(2.5),
    yaw: t.float32().default(Math.PI),
    vx: t.float32().default(0),
    vz: t.float32().default(0),
    locomotion: t.string().default('idle'),
    grounded: t.boolean().default(true),
    colorIndex: t.uint8().default(0),
  },
  'PlayerState'
);

export type PlayerStateType = SchemaType<typeof PlayerState>;

export const MathWorldState = schema(
  {
    players: t.map(PlayerState),
  },
  'MathWorldState'
);

export type MathWorldStateType = SchemaType<typeof MathWorldState>;
