import type { Family, Layer, Payload, Scenario, Source } from "./model.ts";

const layer = (
  id: string,
  name: string,
  family: Family,
  osi: string,
  fields: Layer["fields"],
  purpose: string,
  sources: Source[],
  encryptsPayload = false,
): Layer => ({ id, name, family, osi, fields, purpose, sources, encryptsPayload });

const rfc = (number: number, section?: string): Source => ({
  label: `RFC ${number}${section ? ` §${section}` : ""}`,
  url: `https://www.rfc-editor.org/rfc/rfc${number}.html${section ? `#section-${section}` : ""}`,
});

const ethernetSource: Source = {
  label: "Ethernet overview",
  url: "https://en.wikipedia.org/wiki/Ethernet_frame",
};

export function createJourney(
  id: string,
  name: string,
  eyebrow: string,
  summary: string,
  payload: Payload,
  layers: Layer[],
  shape: "application-aware" | "host-only" = "application-aware",
): Scenario {
  const applicationAware = shape === "application-aware";
  const nodes: Scenario["nodes"] = applicationAware
    ? [
        { id: "client-app", role: "sender", label: "Client app", detail: "creates application data" },
        { id: "client-host", role: "sender", label: "Client host", detail: "protects and sends packets" },
        { id: "network", role: "transit", label: "Network", detail: "forwards without changing this example" },
        { id: "server-host", role: "receiver", label: "Server host", detail: "receives and unwraps packets" },
        { id: "server-app", role: "receiver", label: "Server app", detail: "consumes application data" },
      ]
    : [
        { id: "client-host", role: "sender", label: "Source host", detail: "builds the custom stack" },
        { id: "network", role: "transit", label: "Network", detail: "carries the complete unit" },
        { id: "server-host", role: "receiver", label: "Destination host", detail: "removes the custom stack" },
      ];
  return {
    id,
    name,
    eyebrow,
    summary,
    payload,
    nodes,
    ops: [
      ...layers.map((current) => ({
        kind: "structural" as const,
        op: "push" as const,
        node: applicationAware && current.family === "application" ? "client-app" : "client-host",
        layer: current,
        narration: `${current.name} adds its header around everything already built. ${current.purpose}`,
      })),
      ...[...layers].reverse().map((current) => ({
        kind: "structural" as const,
        op: "pop" as const,
        node: applicationAware && current.family === "application" ? "server-app" : "server-host",
        layer: current.id,
        narration: `${current.name} is the outermost layer, so the receiver removes it first. ${current.purpose}`,
      })),
    ],
  };
}

const appPayload: Payload = {
  id: "app-data",
  label: "Application data",
  detail: "The bytes the application wants to deliver",
};

const natTcp = layer(
  "nat-tcp",
  "TCP",
  "transport",
  "Transport",
  [{ name: "src", value: 51514 }],
  "Identifies the client-side transport endpoint; NAPT may translate this source port.",
  [rfc(9293, "3.1")],
);

const natIp = layer(
  "nat-ip",
  "IPv4",
  "network",
  "Network",
  [{ name: "src", value: "10.0.0.2" }],
  "Carries the source address that an outbound NAT replaces with its external address.",
  [rfc(791, "3.1")],
);

const natSource: Source = {
  label: "RFC 3022 §4.1",
  url: "https://www.rfc-editor.org/rfc/rfc3022.html#section-4.1",
};

const httpsHttp = layer(
  "https-http",
  "HTTP",
  "application",
  "Application",
  [{ name: "method", value: "GET" }],
  "Describes the web request consumed by the server application.",
  [rfc(9110)],
);

const httpsTls = layer(
  "https-tls",
  "TLS 1.3",
  "security",
  "Security",
  [{ name: "type", value: "app data" }],
  "Leaves its record header visible and encrypts the complete nested HTTP message.",
  [rfc(8446, "5.2")],
  true,
);

const lanEthernet = layer(
  "lan-ethernet",
  "Ethernet · LAN",
  "link",
  "Local link",
  [{ name: "next", value: "NAT" }],
  "Carries the private packet from the client host to the NAT gateway.",
  [ethernetSource],
);

const wanEthernet = layer(
  "wan-ethernet",
  "Ethernet · WAN",
  "link",
  "Next link",
  [{ name: "next", value: "server" }],
  "Replaces the incoming link frame for the NAT gateway's outgoing link.",
  [ethernetSource],
);

export const scenarios: readonly Scenario[] = [
  {
    id: "https-nat",
    name: "HTTPS through NAT",
    eyebrow: "Complete journey",
    summary: "Follow one request through the client application and host, a NAT gateway that replaces its link frame and public tuple, then the server host and application.",
    payload: { ...appPayload, id: "https-data", detail: "A request body and application intent" },
    nodes: [
      { id: "client-app", role: "sender", label: "Client app", detail: "creates the HTTP request" },
      { id: "client-host", role: "sender", label: "Client host", detail: "protects and sends the request" },
      { id: "nat", role: "nat", label: "NAT gateway", detail: "reframes and translates headers" },
      { id: "server-host", role: "receiver", label: "Server host", detail: "receives and unwraps the request" },
      { id: "server-app", role: "receiver", label: "Server app", detail: "consumes the HTTP request" },
    ],
    ops: [
      { kind: "structural", op: "push", node: "client-app", layer: httpsHttp, narration: `The client application creates an HTTP request. ${httpsHttp.purpose}` },
      { kind: "structural", op: "push", node: "client-host", layer: httpsTls, narration: `TLS protects the application message. ${httpsTls.purpose}` },
      { kind: "structural", op: "push", node: "client-host", layer: natTcp, narration: `The client host adds TCP around the protected bytes. ${natTcp.purpose}` },
      { kind: "structural", op: "push", node: "client-host", layer: natIp, narration: `The client host adds its private IPv4 source. ${natIp.purpose}` },
      { kind: "structural", op: "push", node: "client-host", layer: lanEthernet, narration: `The client host frames the packet for its local gateway. ${lanEthernet.purpose}` },
      { kind: "structural", op: "pop", node: "nat", layer: lanEthernet.id, narration: "The NAT gateway receives and removes the LAN Ethernet frame; link-layer framing is only valid on that local link." },
      {
        kind: "value",
        op: "rewrite",
        node: "nat",
        changes: [
          { layer: natIp.id, field: "src", from: "10.0.0.2", to: "203.0.113.5" },
          { layer: natTcp.id, field: "src", from: 51514, to: 62001 },
        ],
        narration: "The NAT gateway replaces the private IPv4 source and TCP source port with its public mapping. Packet containment does not change during this operation.",
        sources: [natSource],
      },
      { kind: "structural", op: "push", node: "nat", layer: wanEthernet, narration: `The NAT gateway creates a new frame for the outgoing link. ${wanEthernet.purpose}` },
      { kind: "structural", op: "pop", node: "server-host", layer: wanEthernet.id, narration: "The server host removes the link frame that delivered the public packet." },
      { kind: "structural", op: "pop", node: "server-host", layer: natIp.id, narration: "The server host accepts and removes the IPv4 header, exposing TCP." },
      { kind: "structural", op: "pop", node: "server-host", layer: natTcp.id, narration: "The server host removes the TCP header and exposes the protected TLS bytes." },
      { kind: "structural", op: "pop", node: "server-host", layer: httpsTls.id, narration: "TLS authenticates and decrypts its protected payload, exposing HTTP to the application." },
      { kind: "structural", op: "pop", node: "server-app", layer: httpsHttp.id, narration: "The server application consumes the HTTP message and receives the original application data." },
    ],
  },
  createJourney(
    "vless-reality",
    "VLESS + REALITY",
    "Proxy transport",
    "A deliberately conceptual stack: VLESS is protected by the REALITY/TLS transport, then carried by TCP and IP.",
    { ...appPayload, id: "proxy-data", detail: "Traffic intended for the proxied destination" },
    [
      layer("vless", "VLESS", "application", "Application / proxy", [{ name: "dest", value: "service:443" }], "Carries proxy destination and session information.", [{ label: "Xray VLESS source", url: "https://github.com/XTLS/Xray-core/tree/main/proxy/vless" }]),
      layer("reality", "REALITY / TLS 1.3", "security", "Security", [{ name: "type", value: "app data" }], "Leaves the TLS record header visible and encrypts the complete nested VLESS message.", [{ label: "REALITY source", url: "https://github.com/XTLS/REALITY" }, rfc(8446, "5.2")], true),
      layer("vless-tcp", "TCP", "transport", "Transport", [{ name: "dst", value: 443 }], "Carries the protected byte stream.", [rfc(9293, "3.1")]),
      layer("vless-ip", "IPv4", "network", "Network", [{ name: "dst", value: "198.51.100.42" }], "Routes traffic to the proxy host.", [rfc(791, "3.1")]),
      layer("vless-eth", "Ethernet", "link", "Link", [{ name: "next", value: "gateway" }], "Carries the packet over the current local link.", [ethernetSource]),
    ],
  ),
  createJourney(
    "wireguard",
    "WireGuard tunnel",
    "A packet inside a packet",
    "The inner IP packet becomes protected WireGuard data, which gets a different UDP/IP envelope for the public network.",
    { ...appPayload, id: "tunnel-data", detail: "Bytes travelling inside the private tunnel" },
    [
      layer("inner-tcp", "TCP", "transport", "Inner transport", [{ name: "dst", value: 22 }], "Belongs to the private, tunneled connection.", [rfc(9293, "3.1")]),
      layer("inner-ip", "Inner IPv4", "network", "Inner network", [{ name: "dst", value: "10.0.0.7" }], "Is the IP packet delivered through the tunnel.", [rfc(791, "3.1")]),
      layer("wireguard", "WireGuard", "tunnel", "Tunnel / security", [{ name: "msg type", value: 4 }], "Keeps a 16-byte transport header visible, then encrypts and authenticates the complete inner IP packet.", [{ label: "WireGuard paper §5.4.6", url: "https://www.wireguard.com/papers/wireguard.pdf#page=12" }], true),
      layer("udp", "UDP", "transport", "Outer transport", [{ name: "dst", value: 51820 }], "Carries the WireGuard transport message.", [rfc(768)]),
      layer("outer-ip", "Outer IPv4", "network", "Outer network", [{ name: "dst", value: "192.0.2.55" }], "Routes to the public WireGuard peer.", [rfc(791, "3.1")]),
      layer("wg-eth", "Ethernet", "link", "Link", [{ name: "next", value: "router" }], "Carries the outer packet over the next local link.", [ethernetSource]),
    ],
  ),
] as const;
