# Packet Encapsulation Visualizer — Coherent journey view

This increment turns the earlier sender/wire/receiver rail into explicit journey machinery. Actors,
packet movement, layer containment, field changes, and operation explanations appear in one view.
There is no separate node/layer mode.

## 1. View contract

- The actor route remains visible while the user steps or plays the journey.
- A compact packet marker moves along that route. Its colored strips summarize the current outer-to-
  inner stack; the detailed packet directly below shows the same frozen state.
- The active actor is highlighted. Its badge summarizes whether it wraps layers, rewrites fields,
  removes layers, or forwards the packet unchanged.
- The full packet rendering continues to show fields, wire order, and encryption boundaries.
- Selecting an actor jumps to the last state reached at or before that actor without creating a new
  packet state.

The view occupies the available viewport width. When actors do not fit, only the route scrolls
horizontally; the document itself must not overflow.

## 2. Node model

```ts
type JourneyNode = {
  id: string;
  role: "sender" | "transit" | "nat" | "proxy" | "router" | "receiver";
  label: string;
  detail: string;
};

type Op = {
  node: string; // actor that performs this operation
  // existing kind/op-specific fields
};

type Scenario = {
  nodes: JourneyNode[];
  ops: Op[];
  // existing scenario fields
};
```

Every operation must reference an existing actor. Operations are authored in journey order and may
not move backward to a preceding actor. The flow fold preserves the node id on each `Step`.

A passive network actor has no operation. The packet marker can travel through it without inventing
a no-op packet mutation. The detailed packet state changes only when the op algebra changes it.

## 3. Packet position

An operation runs at its referenced actor. The original payload starts at the first actor. After the
sender completes encapsulation, the `on-wire` state is positioned halfway toward the following
actor. Rewrite and pop steps are positioned at the actors performing them. Position is presentation
metadata derived from the selected step; it is not part of packet state.

## 4. Genericity

The journey renderer dispatches on actor roles and operation kinds, never scenario or protocol
names. NAT is the first transforming middlebox, while proxy and router roles use the same path. The
traveling marker accepts arbitrary stack depth, repeated protocols, and encryption metadata.

## 5. Definition of done

- No Nodes/Layers mode switch exists; route and detailed packet are visible together.
- The primary journey renders Client app → Client host → NAT gateway → Server host → Server app.
- NAT removes the incoming link frame, rewrites the IPv4/TCP public tuple, and adds the outgoing
  link frame before the server receives it.
- The traveling marker changes position as the journey advances and stack strips match the current
  detailed packet.
- Actor selection and the scrubber address the same precomputed `Step[]`.
- Adding actors expands the route without changing packet rendering code.
- Desktop uses the full viewport width; mobile contains horizontal scrolling inside the route.
- Existing model, layering, encryption, rewrite, constructor, and browser tests pass.
