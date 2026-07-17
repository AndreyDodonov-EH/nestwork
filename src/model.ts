export type Value = string | number;

export type Family =
  | "application"
  | "security"
  | "transport"
  | "network"
  | "link"
  | "tunnel";

export type Field = { name: string; value: Value };

export type Source = { label: string; url: string };

export type Layer = {
  id: string;
  name: string;
  family: Family;
  osi: string;
  fields: Field[];
  purpose: string;
  sources: Source[];
  encryptsPayload?: boolean;
};

export type Payload = { id: string; label: string; detail: string };

export type PacketState = {
  payload: Payload;
  layers: readonly Layer[];
};

export type FieldChange = {
  layer: string;
  field: string;
  from?: Value;
  to: Value;
};

export type Op =
  | { kind: "structural"; op: "push"; node: string; layer: Layer; narration: string }
  | { kind: "structural"; op: "pop"; node: string; layer: string; narration: string }
  | { kind: "value"; op: "rewrite"; node: string; changes: readonly FieldChange[]; narration: string; sources?: readonly Source[] };

export type NodeRole = "sender" | "transit" | "nat" | "proxy" | "router" | "receiver";

export type JourneyNode = {
  id: string;
  role: NodeRole;
  label: string;
  detail: string;
};

export type Scenario = {
  id: string;
  name: string;
  eyebrow: string;
  summary: string;
  payload: Payload;
  nodes: readonly JourneyNode[];
  ops: readonly Op[];
};

export type Step = {
  index: number;
  state: PacketState;
  op?: Op;
  node: string;
  label: string;
  phase: "payload" | "encapsulating" | "on-wire" | "transforming" | "decapsulating" | "delivered";
};

export class FixtureError extends Error {
  constructor(scenario: string, opIndex: number, message: string) {
    super(`${scenario}: op ${opIndex + 1}: ${message}`);
    this.name = "FixtureError";
  }
}

function freezeState(payload: Payload, layers: Layer[]): PacketState {
  return Object.freeze({ payload, layers: Object.freeze([...layers]) });
}

function snapshotLayer(layer: Layer): Layer {
  return Object.freeze({
    ...layer,
    fields: Object.freeze(layer.fields.map((field) => Object.freeze({ ...field }))),
    sources: Object.freeze(layer.sources.map((source) => Object.freeze({ ...source }))),
  }) as Layer;
}

export function foldScenario(scenario: Scenario): readonly Step[] {
  if (scenario.nodes.length === 0) {
    throw new FixtureError(scenario.id, 0, "scenario must contain at least one journey node");
  }
  const nodeIndexes = new Map<string, number>();
  scenario.nodes.forEach((node, index) => {
    if (nodeIndexes.has(node.id)) {
      throw new FixtureError(scenario.id, 0, `journey node id “${node.id}” is duplicated`);
    }
    nodeIndexes.set(node.id, index);
  });

  const seen = new Set<string>();
  const stack: Layer[] = [];
  const states: Step[] = [
    Object.freeze({
      index: 0,
      state: freezeState(scenario.payload, stack),
      node: scenario.nodes[0].id,
      label: "Original payload",
      phase: "payload" as const,
    }),
  ];
  const pushCount = scenario.ops.filter((op) => op.op === "push").length;
  let lastNodeIndex = 0;

  scenario.ops.forEach((op, opIndex) => {
    const nodeIndex = nodeIndexes.get(op.node);
    if (nodeIndex === undefined) {
      throw new FixtureError(scenario.id, opIndex, `operation references missing journey node “${op.node}”`);
    }
    if (nodeIndex < lastNodeIndex) {
      throw new FixtureError(scenario.id, opIndex, `operation moves backward to journey node “${op.node}”`);
    }
    lastNodeIndex = nodeIndex;

    let removedLayerName: string | undefined;
    if (op.op === "push") {
      if (seen.has(op.layer.id)) {
        throw new FixtureError(scenario.id, opIndex, `layer id “${op.layer.id}” is pushed twice`);
      }
      seen.add(op.layer.id);
      stack.push(snapshotLayer(op.layer));
    } else if (op.op === "pop") {
      const outer = stack.at(-1);
      if (!outer) {
        throw new FixtureError(scenario.id, opIndex, `cannot pop “${op.layer}”; the stack is empty`);
      }
      if (outer.id !== op.layer) {
        throw new FixtureError(
          scenario.id,
          opIndex,
          `cannot pop “${op.layer}”; outermost layer is “${outer.id}”`,
        );
      }
      removedLayerName = outer.name;
      stack.pop();
    } else {
      if (op.changes.length === 0) {
        throw new FixtureError(scenario.id, opIndex, "rewrite must contain at least one field change");
      }

      for (const change of op.changes) {
        const layerIndex = stack.findIndex((candidate) => candidate.id === change.layer);
        if (layerIndex === -1) {
          throw new FixtureError(scenario.id, opIndex, `cannot rewrite missing layer “${change.layer}”`);
        }
        const current = stack[layerIndex];
        const fieldIndex = current.fields.findIndex((field) => field.name === change.field);
        if (fieldIndex === -1) {
          throw new FixtureError(
            scenario.id,
            opIndex,
            `cannot rewrite missing field “${change.field}” on layer “${change.layer}”`,
          );
        }
        const field = current.fields[fieldIndex];
        if (change.from !== undefined && field.value !== change.from) {
          throw new FixtureError(
            scenario.id,
            opIndex,
            `expected “${change.layer}.${change.field}” to be “${change.from}”, found “${field.value}”`,
          );
        }
        const fields = current.fields.map((candidate, index) =>
          index === fieldIndex ? { ...candidate, value: change.to } : candidate,
        );
        stack[layerIndex] = snapshotLayer({ ...current, fields });
      }
    }

    const stepNumber = opIndex + 1;
    let phase: Step["phase"];
    if (op.op === "push") phase = seen.size < pushCount ? "encapsulating" : "on-wire";
    else if (op.op === "rewrite") phase = "transforming";
    else phase = stack.length > 0 ? "decapsulating" : "delivered";

    const label =
      op.op === "push"
        ? `Wrap in ${op.layer.name}`
        : op.op === "pop"
          ? `Remove ${removedLayerName ?? op.layer}`
          : op.changes.length === 1
            ? `Rewrite ${op.changes[0].field}`
            : `Rewrite ${op.changes.length} header fields`;

    states.push(
      Object.freeze({
        index: stepNumber,
        state: freezeState(scenario.payload, stack),
        op,
        node: op.node,
        label,
        phase,
      }),
    );
  });

  if (stack.length !== 0) {
    throw new FixtureError(scenario.id, scenario.ops.length, "scenario must finish at the original payload");
  }

  return Object.freeze(states);
}

export function layerById(scenario: Scenario, id: string): Layer | undefined {
  for (const op of scenario.ops) {
    if (op.op === "push" && op.layer.id === id) return op.layer;
  }
  return undefined;
}
