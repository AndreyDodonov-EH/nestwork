# Packet Encapsulation Visualizer — Milestone 2: Header rewrite

This increment extends [the layering milestone](./layering-demo-spec.md) with one value operation:
`rewrite`. It does not add packing, segmentation, fragmentation, multiple packets, loss, or
reordering.

## 1. Learning goal

A middlebox can change selected header fields without adding, removing, or reordering protocol
wrappers. The primary HTTPS journey includes outbound Network Address and Port Translation (NAPT): the private
IPv4 source address and TCP source port become an external address and port while TCP remains
nested inside IPv4.

RFC 3022 describes NAPT as translating an address-and-port tuple. For outbound packets, its header
manipulations include the source IP address and source TCP/UDP port; checksum updates are real but
omitted from this conceptual visualization.

- [RFC 3022, §2.2 — overview of NAPT](https://www.rfc-editor.org/rfc/rfc3022.html#section-2.2)
- [RFC 3022, §4.1 — IP and transport header manipulation](https://www.rfc-editor.org/rfc/rfc3022.html#section-4.1)
- [RFC 5382, §4.1 — TCP address and port mapping](https://www.rfc-editor.org/rfc/rfc5382.html#section-4.1)

## 2. Model extension

```ts
type FieldChange = {
  layer: string;
  field: string;
  from?: string | number;
  to: string | number;
};

type Op =
  | { kind: "structural"; op: "push" | "pop"; /* existing fields */ }
  | { kind: "value"; op: "rewrite"; changes: FieldChange[]; narration: string };
```

`kind`, rather than a protocol name, selects behavior. Structural operations may move geometry;
value operations must preserve it. A rewrite is valid only when every target layer and field is
present. When `from` is supplied it must match the current value, making fixture mistakes explicit.

Each folded state snapshots its layers and fields. Rewriting a later state must never mutate an
earlier precomputed state.

## 3. Rendering

- All changed layers are highlighted during the rewrite step.
- Each changed field shows its struck-through old value above the new value.
- The explanation states that containment is unchanged and links to the relevant source.
- Scrubbing backward restores the earlier values because every step is an immutable snapshot.

The renderer dispatches only on `op: "rewrite"` and field identities. It contains no NAT-specific
packet geometry or protocol-name checks. Operations reference explicit journey-node ids, allowing
the same machinery to identify the transforming middlebox without renderer branching.

## 4. Definition of done

- A rewrite may change fields on more than one layer in one scrubber tick.
- Layer ids and ordering are identical immediately before and after the operation.
- Earlier frozen steps retain their original values.
- Invalid layer, field, or expected `from` values fail with a pointed fixture error.
- The primary HTTPS-through-NAT journey visibly changes both IPv4 and TCP fields and cites RFC 3022.
- Existing layering, encryption overlays, constructor behavior, and responsive layout still pass.
