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

export type Op =
  | { op: "push"; layer: Layer; narration: string }
  | { op: "pop"; layer: string; narration: string };

export type Scenario = {
  id: string;
  name: string;
  eyebrow: string;
  summary: string;
  payload: Payload;
  ops: readonly Op[];
};

export type Step = {
  index: number;
  state: PacketState;
  op?: Op;
  label: string;
  phase: "payload" | "encapsulating" | "on-wire" | "decapsulating" | "delivered";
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

export function foldScenario(scenario: Scenario): readonly Step[] {
  const seen = new Set<string>();
  const stack: Layer[] = [];
  const states: Step[] = [
    Object.freeze({
      index: 0,
      state: freezeState(scenario.payload, stack),
      label: "Original payload",
      phase: "payload" as const,
    }),
  ];
  const pushCount = scenario.ops.filter((op) => op.op === "push").length;

  scenario.ops.forEach((op, opIndex) => {
    let removedLayerName: string | undefined;
    if (op.op === "push") {
      if (seen.has(op.layer.id)) {
        throw new FixtureError(scenario.id, opIndex, `layer id “${op.layer.id}” is pushed twice`);
      }
      seen.add(op.layer.id);
      stack.push(op.layer);
    } else {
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
    }

    const stepNumber = opIndex + 1;
    let phase: Step["phase"];
    if (stepNumber < pushCount) phase = "encapsulating";
    else if (stepNumber === pushCount) phase = "on-wire";
    else if (stack.length > 0) phase = "decapsulating";
    else phase = "delivered";

    states.push(
      Object.freeze({
        index: stepNumber,
        state: freezeState(scenario.payload, stack),
        op,
        label: op.op === "push" ? `Wrap in ${op.layer.name}` : `Remove ${removedLayerName ?? op.layer}`,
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
