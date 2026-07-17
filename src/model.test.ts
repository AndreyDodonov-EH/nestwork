import assert from "node:assert/strict";
import test from "node:test";
import { instantiateProtocol, protocolCatalog } from "./catalog.ts";
import { createJourney, scenarios } from "./fixtures.ts";
import { FixtureError, foldScenario, type FieldChange, type Layer, type Scenario } from "./model.ts";

test("all demo scenarios round-trip to their original payload", () => {
  for (const scenario of scenarios) {
    const steps = foldScenario(scenario);
    assert.equal(steps.length, scenario.ops.length + 1);
    assert.equal(steps[0].state.layers.length, 0);
    assert.equal(steps.at(-1)?.state.layers.length, 0);
    assert.equal(steps.at(-1)?.phase, "delivered");
  }
});

test("WireGuard reaches a six-wrapper on-wire state in inner-to-outer order", () => {
  const scenario = scenarios.find((candidate) => candidate.id === "wireguard");
  assert.ok(scenario);
  const wire = foldScenario(scenario).find((step) => step.phase === "on-wire");
  assert.deepEqual(
    wire?.state.layers.map((layer) => layer.id),
    ["inner-tcp", "inner-ip", "wireguard", "udp", "outer-ip", "wg-eth"],
  );
});

test("a pop that is not outermost fails with a pointed fixture error", () => {
  const bad: Scenario = {
    id: "bad-order",
    name: "Bad order",
    eyebrow: "Test",
    summary: "Test",
    payload: { id: "bytes", label: "bytes", detail: "test" },
    nodes: [{ id: "host", role: "sender", label: "Host", detail: "test" }],
    ops: [
      {
        kind: "structural",
        op: "push",
        node: "host",
        narration: "push",
        layer: {
          id: "tcp",
          name: "TCP",
          family: "transport",
          osi: "Transport",
          fields: [],
          purpose: "test",
          sources: [],
        },
      },
      { kind: "structural", op: "pop", node: "host", layer: "ip", narration: "bad pop" },
    ],
  };

  assert.throws(() => foldScenario(bad), (error: unknown) => {
    assert.ok(error instanceof FixtureError);
    assert.match(error.message, /outermost layer is “tcp”/);
    return true;
  });
});

test("the generic constructor supports repeated protocol names with distinct identities", () => {
  const ipv4 = protocolCatalog.find((candidate) => candidate.key === "ipv4");
  assert.ok(ipv4);
  const layers = [instantiateProtocol(ipv4, 1), instantiateProtocol(ipv4, 2)];
  const scenario = createJourney(
    "ip-in-ip",
    "IP in IP",
    "Test",
    "Repeated wrappers",
    { id: "data", label: "data", detail: "test" },
    layers,
  );
  const wire = foldScenario(scenario).find((step) => step.phase === "on-wire");

  assert.deepEqual(wire?.state.layers.map((layer) => layer.name), ["IPv4", "IPv4"]);
  assert.equal(new Set(wire?.state.layers.map((layer) => layer.id)).size, 2);
});

test("rewrite changes field values without changing containment or earlier snapshots", () => {
  const scenario = scenarios.find((candidate) => candidate.id === "https-nat");
  assert.ok(scenario);
  const steps = foldScenario(scenario);
  const rewriteIndex = steps.findIndex((step) => step.op?.op === "rewrite");
  assert.ok(rewriteIndex > 0);

  const before = steps[rewriteIndex - 1].state;
  const after = steps[rewriteIndex].state;
  assert.deepEqual(
    after.layers.map((layer) => layer.id),
    before.layers.map((layer) => layer.id),
  );
  assert.equal(before.layers.find((layer) => layer.id === "nat-ip")?.fields[0].value, "10.0.0.2");
  assert.equal(after.layers.find((layer) => layer.id === "nat-ip")?.fields[0].value, "203.0.113.5");
  assert.equal(before.layers.find((layer) => layer.id === "nat-tcp")?.fields[0].value, 51514);
  assert.equal(after.layers.find((layer) => layer.id === "nat-tcp")?.fields[0].value, 62001);
  assert.equal(steps[rewriteIndex].phase, "transforming");
  assert.ok(Object.isFrozen(after.layers));
  assert.ok(Object.isFrozen(after.layers[0]));
});

test("invalid rewrites identify a missing layer, field, or stale expected value", () => {
  const baseLayer: Layer = {
    id: "ip",
    name: "IPv4",
    family: "network",
    osi: "Network",
    fields: [{ name: "src", value: "10.0.0.2" }],
    purpose: "test",
    sources: [],
  };
  const cases: readonly { change: FieldChange; message: RegExp }[] = [
    { change: { layer: "missing", field: "src", to: "203.0.113.5" }, message: /missing layer “missing”/ },
    { change: { layer: "ip", field: "dst", to: "203.0.113.5" }, message: /missing field “dst”/ },
    {
      change: { layer: "ip", field: "src", from: "10.0.0.99", to: "203.0.113.5" },
      message: /expected “ip\.src” to be “10\.0\.0\.99”/,
    },
  ];

  for (const { change, message } of cases) {
    const bad: Scenario = {
      id: "bad-rewrite",
      name: "Bad rewrite",
      eyebrow: "Test",
      summary: "Test",
      payload: { id: "bytes", label: "bytes", detail: "test" },
      nodes: [{ id: "host", role: "sender", label: "Host", detail: "test" }],
      ops: [
        { kind: "structural", op: "push", node: "host", layer: baseLayer, narration: "push" },
        { kind: "value", op: "rewrite", node: "host", changes: [change], narration: "rewrite" },
        { kind: "structural", op: "pop", node: "host", layer: baseLayer.id, narration: "pop" },
      ],
    };
    assert.throws(() => foldScenario(bad), message);
  }
});

test("folded operations retain their journey node and cannot move backward", () => {
  const journey = scenarios.find((candidate) => candidate.id === "https-nat");
  assert.ok(journey);
  const steps = foldScenario(journey);
  assert.deepEqual(
    steps.slice(1).map((step) => step.node),
    [
      "client-app",
      "client-host",
      "client-host",
      "client-host",
      "client-host",
      "nat",
      "nat",
      "nat",
      "server-host",
      "server-host",
      "server-host",
      "server-host",
      "server-app",
    ],
  );

  const backward: Scenario = {
    ...journey,
    id: "backward-node",
    ops: [
      { ...journey.ops[0], node: "nat" },
      { kind: "structural", op: "pop", node: "client-app", layer: "https-http", narration: "backward" },
    ],
  };
  assert.throws(() => foldScenario(backward), /moves backward to journey node “client-app”/);
});
