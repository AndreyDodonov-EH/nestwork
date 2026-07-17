# Packet Encapsulation Visualizer — Spec v2

## 0. What this is

An **educational, visual-first** tool showing how network encapsulation works and how packets change while travelling: what wraps what, and how the wrapping is transformed at each node. Conceptual, not byte-accurate — headers show only load-bearing fields (a port, a protocol id, a length). Wire layout precision is out of scope.

Two things are visualized:

1. **Containment** — the nesting of one packet at one instant (a tree).
2. **Flow** — how the wire state changes as it crosses nodes (a sequence of states plus cross-state correspondence arrows).

Core commitment unchanged from v1: **model the transformation first; the static packet is the identity case** (a flow with zero ops). No separate static code path.

---

## 1. Stack & rendering substrate (decided, not open)

- **TypeScript + Vite + Lit.** One `<encap-viz>` root component; internals are plain functions over plain data.
- **SVG** for the packet canvas. Reasons: stable element identity for animation, crisp text at any zoom, trivially exportable stills for blog use. No canvas, no external viz libs.
- **Animation:** Web Animations API on SVG groups, keyed by stable `id`s (FLIP-style: measure before/after geometry from the render-fold, animate the delta). No animation library.
- **State:** the entire flow is **precomputed** by the flow-fold at load — every step's tree(s) + geometry + derivation edges. Scrubbing is an index change into a frozen array. No incremental recomputation during interaction.
- Zero runtime dependencies beyond Lit.

---

## 2. Visual language (decided, not open)

This section is normative — it is *the* educational design.

### 2.1 One packet

- **Wire order = reading order.** A packet renders **left-to-right in byte order**: header strip first, payload region to its right, itself containing the next header strip, and so on. Nesting ("outer wraps inner") and transmission order ("headers hit the wire first") are then the *same picture*.
- **Header strip:** a colored block with the protocol name and only the `relevant` fields as `name: value` chips.
- **Payload region:** an inset box to the right of the header strip, visually *inside* the parent (parent's color as a thin border/tint around it).
- **Annotation subtree** (structured field, e.g. a ClientHello extension): hangs **below its header strip**, connected by a short stem — visibly attached to the header, never inside the payload region. This is the render distinction between the two edge kinds (§3.4).
- **Opaque leaf:** gray, hatched, optional byte-size label.
- **Colors:** fixed palette keyed by protocol name (IP blue, TCP green, TLS purple, tunnel/proxy protocols orange, opaque gray — pick exact values once, in one module). A layer keeps its color across every step; color continuity *is* how the eye tracks a layer through push/pop.

### 2.2 Fragments

A fragment renders as a **hatched chunk tinted with its source record's color**, with a small `i/N` order badge. It has *no* header strip — that absence is the point (§4.2): the eye should read "these are loose bytes of the purple thing, not a purple layer."

### 2.3 Flow chrome

- **Node rail** across the top: client → router/NAT → proxy → server, icons + labels; current position highlighted; the active edge pulses while its ops play.
- **Packet canvas** below the rail: the current wire state (one packet, or a train of packets stacked vertically — §4.3).
- **Derivation arrows** on a layer *above* the boxes: curved arrows in the record's color linking fragments to the record they reassemble into. Only shown while relevant (from split until after reassemble).
- **Scrubber** at the bottom: one tick **per op** (not per edge), each tick labeled with the op (`push TLS`, `rewrite src`, `split TLS rec#1`). Keyboard ←/→ steps ops; clicking a node jumps to its arrival state.
- **Rewrite highlight:** the field chip flips `old → new` (brief crossfade, old value struck through fading out), geometry untouched.

---

## 3. Core model

### 3.1 The packet is a tree

- **root** = outermost layer (first on the wire),
- each layer's payload = an **ordered list of items**, each a `Layer` or a `Fragment`,
- **leaf** = opaque bytes.

The common case is a stack (each payload list has one item):

```
IP { src, dst }
└─ TCP { sport, dport: 443 }
   └─ TLS { sni }
      └─ VLESS { }
         └─ <opaque 1.2 kB>
```

Payload lists with several items are how one TCP segment carries `[tail-of-record-A, record-B, head-of-record-C]` — which is what real TCP payloads look like. This replaces v1's single-child/all-fragments dichotomy, which could represent **neither** direction of §4 faithfully.

### 3.2 The wire state is a train

A flow step's state is an **ordered list of packets** (`Train = Packet[]`), because 1→N fragmentation puts each fragment in its **own** packet with its **own** outer headers — one TLS record split across 4 TCP segments is 4 packets on the wire, not one TCP header with four chunks inside. Rendering that truthfully is a primary educational goal of the tool.

Until split appears (build stages 1–6), every train has length 1 and this costs nothing.

### 3.3 Nodes are functions

Network elements (client, NAT, proxy, NIC) are not places a packet sits; they are functions `Train -> Train`, and every behavior they exhibit decomposes into the op algebra (§5).

### 3.4 Two edge kinds

- **payload edge** — layer nests in its parent's payload region. The tree invariant is about these edges.
- **annotation edge** — structured field hangs under its parent's header strip.

Different geometry, different render-fold descent case. Never conflate them.

---

## 4. Split / reassemble

### 4.1 Both directions, one mechanism

Adjacent layers with disagreeing framing (TLS frames by record length, TCP by byte stream) are never 1:1:

- **1 → N (fragmentation):** one 5 kB TLS record → 4 TCP segments. Segment 1 carries the record header; 2–4 are headerless continuation bytes. → `split` with `spread: true`: the train grows, outer layers replicate per fragment.
- **N → 1 (coalescing):** several small records ride in one segment. → statically, just a multi-item payload list; dynamically, `split` with `spread: false` degenerates to in-place chunking, and `reassemble` merges either shape back.

### 4.2 Fragments are not layers

A split **destroys the inner layer's identity** until reassemble restores it. Continuation fragments carry no protocol marker — on the wire they are just bytes. Therefore a `Fragment` is not a `Layer`: it carries only provenance (`ofRecord`), order index, and size. The record's `Layer` re-materializes **only** on the `reassemble` op. Rendering four boxes labelled "TLS" would be a lie; the model makes that lie inexpressible.

### 4.3 Replicated outer layers

When `spread: true` replicates outer layers (each fragment gets its own TCP/IP headers), the replicas are **new layers with fresh ids** plus a `clonedFrom` provenance field pointing at the original. Animation uses `clonedFrom` to morph one box into N; the derivation DAG uses fragment `ofRecord`. Neither introduces a second parent anywhere.

### 4.4 Containment is a tree; correspondence is a graph

Unchanged and non-negotiable:

- **containment** — per packet, per instant, always a tree (payload edges). The render-fold walks this.
- **derivation** — across the flow, a DAG (fragments → reassembled record; clones → original). The flow layer walks this; it renders as arrows above the boxes, never as tree edges.

The whole flow is a graph; each packet remains a tree.

---

## 5. The op algebra

Closed set of five total functions `Train -> Train`.

| Op | Kind | Meaning |
|---|---|---|
| `push` | structural | wrap a packet's root in a new outer layer |
| `pop` | structural | strip a packet's outer layer, exposing its payload |
| `rewrite` | value | change field value(s); structure untouched |
| `split` | structural | one record → N ordered fragments; `spread` decides in-place vs train growth |
| `reassemble` | structural | collect a record's fragments (within or across packets) → the record re-materializes; train shrinks if it grew |

**The `kind` tag — not the op name — drives animation.** `structural` → geometry morph (FLIP over stable/`clonedFrom` ids). `value` → in-place field-chip highlight. This is what keeps NAT (`rewrite`) and encapsulation (`push`) from contending for one animation path.

**Animation is op-directed, never diff-derived.** Each op carries its own structural delta; the animator dispatches on the op. Diffing adjacent trees is ill-defined here (split mints ids, reassemble destroys them — a diff can't recover the correspondence the op already has).

If a depicted behavior doesn't decompose into these five, the algebra is wrong — extend it deliberately (§9), don't bypass it.

---

## 6. Types (normative for the prototype)

```ts
// ---- Containment ----
type Value = string | number;

type Field = {
  name: string;
  value?: Value;
  subtree?: Layer;      // annotation edge (§3.4) — hangs under the header strip
  relevant?: boolean;   // render only when load-bearing
};

type Fragment = {
  id: string;
  ofRecord: string;     // layer id of the record this chunk came from
  order: number;        // 0-based position within the split
  bytes?: number;
};

type Item = { tag: "layer"; layer: Layer } | { tag: "fragment"; fragment: Fragment };

type Payload =
  | { tag: "items";  items: Item[] }   // ordered; length 1 is the common stack case
  | { tag: "opaque"; bytes?: number };

type Layer = {
  id: string;           // stable identity: animation keys + derivation edges
  clonedFrom?: string;  // set on outer-layer replicas minted by split(spread:true)
  name: string;         // "IP" | "TCP" | "TLS" | "VLESS" | ...
  fields: Field[];
  payload: Payload;
};

type Packet = { root: Layer };
type Train  = Packet[];  // wire state at one flow index; length 1 until split

// ---- Ops ----
type FieldChange = { layer: string; field: string; from?: Value; to: Value };

type Op =
  | { kind: "structural"; op: "push"; layer: Layer; packet?: number /* train index, default 0 */ }
  | { kind: "structural"; op: "pop";  packet?: number }
  | { kind: "value";      op: "rewrite"; changes: FieldChange[] }        // one scrub tick, N chips flip
  | { kind: "structural"; op: "split"; record: string;
      fragments: number[] /* byte sizes, length N */; spread: boolean }
  | { kind: "structural"; op: "reassemble"; record: string };

// ---- Flow ----
type NodeRole = "client" | "router" | "nat" | "proxy" | "server" | "nic";
type FlowNode = { id: string; role: NodeRole; label?: string };
type FlowEdge = { from: string; to: string; ops: Op[] };  // scrubber ticks are per-op

type Flow = { nodes: FlowNode[]; edges: FlowEdge[]; initial: Packet };

// ---- Derived by the flow-fold, never authored ----
type DerivationEdge =
  | { kind: "reassembly"; from: string[] /* fragment ids */; to: string /* record id */ }
  | { kind: "clone";      from: string   /* original id */;  to: string /* replica id */ };
```

Fixtures are hand-authored `Flow` JSON validated against this schema at import. No pcap ingestion in v1 (a pcap could later *seed* an initial tree; it must not leak into the model).

---

## 7. The two folds

1. **render-fold** — over one containment tree, bottom-up: leaf/fragment gets intrinsic size; each parent = sum of payload items + own header strip (incl. annotation subtrees below it) + padding. Pure `Tree -> Geometry`; stable ids make the output animatable. A train renders as vertically stacked packets, each folded independently.

2. **flow-fold** — a **stateful `foldl` over the flattened op list** (not a map): the accumulator threads the current `Train`, live fragment groups, and accreting `DerivationEdge`s, because `reassemble` needs provenance minted by an earlier `split`. Output: `Step[]` where `Step = { train, geometry, derivation, opLabel }` — the frozen array the scrubber indexes.

The static render is the flow-fold applied to zero ops.

---

## 8. Golden fixture + build order

**Golden fixture** (exercises every op; matches the tool's motivating domain):

> Client wraps app bytes in `VLESS → TLS → TCP → IP` (pushes) → home **NAT** rewrites `src ip:port` (rewrite) → wire: a 5 kB TLS record splits across 3 TCP segments (`split`, spread) → **proxy** reassembles (`reassemble`), pops to TLS, rewrites destination, pushes back out (§9 preview) → **server** pops down the stack.

Each stage below ends runnable, with a definition of done.

1. **Types + validator + fixtures.** Schema above; import validation with readable errors; hand-write one `Packet` and the golden `Flow`. *Done:* invalid fixtures rejected with a pointed message; valid ones round-trip.
2. **Static render.** render-fold → SVG boxes-in-boxes, left-to-right wire order, palette module. *Done:* the golden fixture's initial packet renders and is legible at a glance.
3. **Selective fields + annotation edges.** `relevant` honored; structured field hangs under its header strip; opaque size labels. *Done:* a ClientHello-style subtree visibly attaches to the TLS strip, not its payload.
4. **push / pop + scrubber skeleton.** FLIP morphs for wrap/strip; ←/→ over a 2-op flow. *Done:* watching push then pop reads as "a colored sleeve slides on, then off."
5. **Full flow-fold + node rail.** Stateful fold precomputes all steps; per-op ticks; node-jump. *Done:* scrubbing the golden flow (splits stubbed as no-ops) is smooth in both directions.
6. **rewrite.** Field chip flip with old→new crossfade. *Done:* the NAT step visibly changes `src` and nothing moves — confirming the structural/value split holds without special cases.
7. **split / reassemble, `spread: false`.** In-place chunking; hatched fragments with order badges; derivation arrows appear. *Done:* containment verifiably stays a tree; the TLS layer is absent between split and reassemble.
8. **split, `spread: true`.** Train growth; outer-layer cloning (`clonedFrom` morph: one box divides into N stacked packets); reassemble merges the train. *Done:* the golden fixture plays end-to-end and the fragmentation step shows three genuine packets, each with its own TCP/IP headers.

---

## 9. Scope

- **In (v1):** everything above.
- **Deferred, first extension:** **loss and reorder.** No op in the five produces them, so they're out by the algebra's own standard. Since transmission fidelity is the actual subject, they are the likely next ops — add `drop` / `reorder` deliberately; never fake them with `rewrite`.
- **Out:** exact byte layout, live-capture dissection, wire-accurate offsets, timing/latency simulation.

**Extension target (post-v1, already expressible):** forward/reverse proxy = `pop* → rewrite → push*` at a node; VPN/tunnel = a stack of pushes; NAT/CDN edge = `rewrite`. Only new *node roles*, no new ops. If one of these seems to need a sixth structural op, the algebra is wrong — surface it.

---

## 10. Invariants (non-negotiable)

- Containment is always a tree over payload edges; fragment and clone identity live in the derivation DAG, never as a second parent.
- Fragments are opaque, provenance-tagged chunks, not `Layer`s; the record exists only before split and after reassemble.
- The wire state is a train; each packet in it is a tree; `spread: true` split is the only op that grows the train, `reassemble` the only one that shrinks it.
- Every node behavior reduces to the five ops.
- The `kind` tag drives morph-vs-highlight; animation is op-directed, never adjacent-tree diff.
- Render order is wire byte order, left to right.
- The static render is the identity case of the flow-fold; there is no second code path.
- The flow is fully precomputed; scrubbing is pure index selection.
