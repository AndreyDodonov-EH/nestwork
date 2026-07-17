import type { Layer, PacketState } from "./model.ts";

export type LayerGeometry = {
  id: string;
  layer: Layer;
  x: number;
  y: number;
  width: number;
  height: number;
  headerWidth: number;
  depth: number;
};

export type PayloadGeometry = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type Extents = { width: number; height: number };

export type PacketGeometry = {
  viewWidth: number;
  viewHeight: number;
  layers: readonly LayerGeometry[];
  payload: PayloadGeometry;
  packetLeft: number;
  wireY: number;
  guide?: { x1: number; x2: number; y: number };
};

const LEAF_WIDTH = 240;
const LEAF_HEIGHT = 116;
const INSET_Y = 12;
const PAYLOAD_PAD_RIGHT = 10;
const PAD = 26;

function headerWidth(layer: Layer): number {
  const field = layer.fields[0];
  const fieldWidth = field ? 42 + `${field.name}: ${field.value}`.length * 5.7 : 0;
  const nameWidth = 26 + layer.name.length * 8.6 + (layer.encryptsPayload ? 22 : 0);
  const osiWidth = 26 + layer.osi.length * 6.4;
  return Math.round(Math.min(178, Math.max(92, nameWidth, fieldWidth, osiWidth)));
}

function measureState(state: PacketState): Extents {
  return {
    width:
      LEAF_WIDTH +
      state.layers.reduce((sum, layer) => sum + headerWidth(layer), 0) +
      state.layers.length * PAYLOAD_PAD_RIGHT,
    height: LEAF_HEIGHT + state.layers.length * INSET_Y * 2,
  };
}

/** The bounding size of the largest state in a journey; every step is laid out
 * inside this fixed box so the payload never moves and the scale never changes. */
export function maxExtents(states: readonly PacketState[]): Extents {
  return states.reduce(
    (acc, state) => {
      const measured = measureState(state);
      return {
        width: Math.max(acc.width, measured.width),
        height: Math.max(acc.height, measured.height),
      };
    },
    { width: LEAF_WIDTH, height: LEAF_HEIGHT },
  );
}

export function layoutPacket(state: PacketState, extents: Extents = measureState(state)): PacketGeometry {
  const own = measureState(state);
  const outerFirst = [...state.layers].reverse();
  // Anchor: right-align horizontally, center vertically. Pushes then grow the
  // packet leftward/outward while every existing box keeps its exact position.
  let x = PAD + (extents.width - own.width);
  let y = PAD + (extents.height - own.height) / 2;
  const packetLeft = x;
  let remainingWidth = own.width;
  let remainingHeight = own.height;
  const layers: LayerGeometry[] = [];

  outerFirst.forEach((current, depth) => {
    const currentHeaderWidth = headerWidth(current);
    layers.push({
      id: current.id,
      layer: current,
      x,
      y,
      width: remainingWidth,
      height: remainingHeight,
      headerWidth: currentHeaderWidth,
      depth,
    });
    x += currentHeaderWidth;
    y += INSET_Y;
    remainingWidth -= currentHeaderWidth + PAYLOAD_PAD_RIGHT;
    remainingHeight -= INSET_Y * 2;
  });

  const wireY = y + LEAF_HEIGHT / 2;

  return {
    viewWidth: extents.width + PAD * 2,
    viewHeight: extents.height + PAD * 2,
    layers,
    payload: { x, y, width: LEAF_WIDTH, height: LEAF_HEIGHT },
    packetLeft,
    wireY,
    guide:
      packetLeft - PAD > 44
        ? { x1: PAD + 2, x2: packetLeft - 12, y: wireY }
        : undefined,
  };
}
