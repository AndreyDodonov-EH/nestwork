# Packet Encapsulation Visualizer — Milestone 1: Layering

This document is the implementation contract for the first demo. It intentionally narrows
[`encapsulation-visualizer-spec-v2.md`](./encapsulation-visualizer-spec-v2.md) to one question:

> When a protocol wraps a unit from the layer above, what is outside, what is inside, and in
> which order do their headers appear?

Packing, segmentation, fragmentation, coalescing, loss, reordering, NAT, multiple packets,
and arbitrary flow graphs are not part of this milestone.

## 1. Meaning of a layer

For this demo, a layer is a conceptual protocol wrapper consisting of a header and exactly one
inner unit. A `push` adds one wrapper around the complete current unit. A `pop` removes only the
outermost wrapper. The state is therefore a stack, which is the single-child identity case of
the later tree model.

This follows the Internet protocol suite terminology in RFC 1122: a TCP segment is a TCP header
followed by application data and is encapsulated inside an IP datagram; an IP datagram is an IP
header followed by transport-layer data. RFC 9293 likewise says that each TCP segment is sent as
an IP datagram.

- [RFC 1122, §1.3.3 — terminology](https://www.rfc-editor.org/rfc/rfc1122.html#section-1.3.3)
- [RFC 9293, §2.2 — key TCP concepts](https://www.rfc-editor.org/rfc/rfc9293.html#section-2.2)

The OSI names shown in the interface are orientation aids, not a claim that every real protocol
fits one strict OSI layer. RFC 1122 explicitly warns that strict layering is an imperfect model.

## 2. Viewpoint

The demo shows **logical containment** while also marking what an unauthenticated observer can and
cannot read from wire bytes. Encryption does not hide the complete outer wrapper. The TLS record
header remains plaintext while its record body is encrypted. A WireGuard transport data message
has 16 bytes of visible header fields (`type`, `reserved`, `receiver`, and `counter`) followed by
the encrypted encapsulated IP packet.

For teaching, encrypted inner layers remain faintly visible beneath a hatched overlay. The overlay
starts immediately after the protecting protocol's visible header and covers the complete nested
payload. It must never cover wrappers outside the encryption boundary, such as UDP, outer IP, or
Ethernet around a WireGuard message.

This distinction follows:

- [RFC 8446, §5.2](https://www.rfc-editor.org/rfc/rfc8446.html#section-5.2), where TLS record
  protection translates plaintext into authenticated ciphertext.
- [WireGuard protocol paper, §5.4](https://www.wireguard.com/papers/wireguard.pdf), where transport
  data messages carry encrypted encapsulated IP packets over UDP.

Encryption/decryption is not an operation in this milestone. The lock is explanatory metadata on
a wrapper, not a second state machine.

## 3. Model

```ts
type Value = string | number;

type Field = { name: string; value: Value };

type Source = { label: string; url: string };

type Layer = {
  id: string;
  name: string;
  family: "application" | "security" | "transport" | "network" | "link" | "tunnel";
  osi: string;
  fields: Field[];
  purpose: string;
  sources: Source[];
  encryptsPayload?: boolean; // this layer's header stays visible; its nested payload is encrypted
};

type Payload = { id: string; label: string; detail: string };

type PacketState = {
  payload: Payload;
  layers: Layer[]; // inner to outer; the last item is currently outermost
};

type Op =
  | { op: "push"; layer: Layer; narration: string }
  | { op: "pop"; layer: string; narration: string };

type Scenario = {
  id: string;
  name: string;
  summary: string;
  payload: Payload;
  ops: Op[];
};
```

The fold produces the initial state plus one frozen state after every op. `push` appends its layer.
`pop` is valid only when its target is the current outermost layer. Invalid fixtures fail at load
with the scenario id and operation index.

## 4. Rendering

- Wire order is left to right: outermost header first, then each inner header, then the payload.
- Every wrapper has a header strip and a bordered payload region containing the next unit.
- A protocol keeps the same family color while it exists.
- Only educationally useful fields are shown.
- A protecting wrapper keeps its own header unobscured and places a hatched encryption overlay over
  its complete nested payload.
- Each step explanation links to at least one RFC, protocol paper, official implementation, or
  suitable protocol reference.
- The same states drive forward stepping, reverse stepping, playback, and the scrubber.
- The initial state has no wrappers. The midpoint is the fully encapsulated wire state. The final
  state has returned to the original payload after reverse-order pops.

## 5. Demo fixtures

1. HTTPS: data → HTTP → TLS → TCP → IPv4 → Ethernet.
2. VLESS + REALITY: data → VLESS → REALITY/TLS → TCP → IPv4 → Ethernet.
3. WireGuard tunnel: data → TCP → inner IPv4 → WireGuard → UDP → outer IPv4 → Ethernet.

These are conceptual examples, not byte-accurate dissections. `REALITY / TLS 1.3` is intentionally
one security wrapper in this milestone; the demo does not claim that REALITY is an additional
independent wire header outside TLS.

## 6. Generic stack constructor

The demo includes a constructor backed by a protocol catalog rather than by special-case rendering
code. A user can:

- add any catalog entry as the new outer wrapper;
- add the same protocol more than once (for example IPv4 inside IPv4), with a fresh stable id for
  every instance;
- move a wrapper inward or outward;
- remove a wrapper;
- toggle “encrypts nested payload” on any wrapper.

The constructor is deliberately permissive. It does not enforce conventional OSI ordering because
its purpose is to test the generic stack, identity, fold, geometry, source-link, and encryption-
overlay mechanisms. Every edit rebuilds and freezes the custom scenario's states through the same
flow-fold used by the authored examples. There is no constructor-specific renderer.

The initial catalog includes application, security, transport, network, tunnel, and link examples.
Catalog entries contain presentation metadata and sources; the renderer never dispatches on their
protocol names.

## 7. Definition of done

- All fixtures validate, fold to frozen states, and end at their original payload.
- Previous/next, keyboard arrows, playback, and direct scrubbing select precomputed states.
- Push visibly adds an outer header on the left; pop removes only that header.
- The fully encapsulated state reads in wire order without requiring explanatory prose.
- TLS and WireGuard clearly distinguish their visible header from their encrypted nested payload.
- Every step explanation contains a working source link.
- A custom DNS → UDP → IPv6 → Ethernet stack renders without fixture-specific code.
- Repeated protocol names receive distinct ids and remain independently reorderable/removable.
- Adding or toggling a protecting wrapper uses the same encryption overlay as authored fixtures.
- The demo is usable at narrow viewport widths and respects reduced-motion preferences.
