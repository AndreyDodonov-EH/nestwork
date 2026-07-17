import assert from "node:assert/strict";
import test from "node:test";
import { instantiateProtocol, protocolCatalog } from "./catalog.ts";
import { createJourney, scenarios } from "./fixtures.ts";
import { FixtureError, foldScenario, type Scenario } from "./model.ts";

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
    ops: [
      {
        op: "push",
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
      { op: "pop", layer: "ip", narration: "bad pop" },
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
