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
): Scenario {
  return {
    id,
    name,
    eyebrow,
    summary,
    payload,
    ops: [
      ...layers.map((current) => ({
        op: "push" as const,
        layer: current,
        narration: `${current.name} adds its header around everything already built. ${current.purpose}`,
      })),
      ...[...layers].reverse().map((current) => ({
        op: "pop" as const,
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

export const scenarios: readonly Scenario[] = [
  createJourney(
    "https",
    "HTTPS request",
    "A familiar baseline",
    "Watch an HTTP message become TLS data, a TCP segment, an IP datagram, and finally a link frame.",
    { ...appPayload, id: "https-data", detail: "A request body and application intent" },
    [
      layer("http", "HTTP", "application", "Application", [{ name: "method", value: "GET" }], "Describes the web request.", [rfc(9110)]),
      layer("tls", "TLS 1.3", "security", "Security", [{ name: "type", value: "app data" }], "Leaves its record header visible and encrypts the complete nested HTTP message.", [rfc(8446, "5.2")], true),
      layer("tcp", "TCP", "transport", "Transport", [{ name: "dst", value: 443 }], "Identifies the connection endpoint.", [rfc(9293, "3.1")]),
      layer("ip4", "IPv4", "network", "Network", [{ name: "dst", value: "203.0.113.8" }], "Makes the segment routable across IP networks.", [rfc(791, "3.1")]),
      layer("ethernet", "Ethernet", "link", "Link", [{ name: "type", value: "IPv4" }], "Carries the IP packet across the next local link.", [ethernetSource]),
    ],
  ),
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
