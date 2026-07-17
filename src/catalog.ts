import type { Layer, Source } from "./model.ts";

export type ProtocolTemplate = Omit<Layer, "id"> & {
  key: string;
  shortDescription: string;
};

const rfc = (number: number, section?: string): Source => ({
  label: `RFC ${number}${section ? ` §${section}` : ""}`,
  url: `https://www.rfc-editor.org/rfc/rfc${number}.html${section ? `#section-${section}` : ""}`,
});

export const protocolCatalog: readonly ProtocolTemplate[] = [
  {
    key: "http",
    name: "HTTP",
    family: "application",
    osi: "Application",
    fields: [{ name: "method", value: "GET" }],
    purpose: "Describes a web request or response.",
    sources: [rfc(9110)],
    shortDescription: "web message",
  },
  {
    key: "dns",
    name: "DNS",
    family: "application",
    osi: "Application",
    fields: [{ name: "type", value: "AAAA" }],
    purpose: "Carries a domain-name query or response.",
    sources: [rfc(1035)],
    shortDescription: "name lookup",
  },
  {
    key: "vless",
    name: "VLESS",
    family: "application",
    osi: "Application / proxy",
    fields: [{ name: "dest", value: "host:443" }],
    purpose: "Carries proxy destination and session information.",
    sources: [
      {
        label: "Xray VLESS source",
        url: "https://github.com/XTLS/Xray-core/tree/main/proxy/vless",
      },
    ],
    shortDescription: "proxy message",
  },
  {
    key: "tls",
    name: "TLS 1.3",
    family: "security",
    osi: "Security",
    fields: [{ name: "type", value: "app data" }],
    purpose: "Leaves a record header visible and encrypts its nested payload.",
    sources: [rfc(8446, "5.2")],
    encryptsPayload: true,
    shortDescription: "protected record",
  },
  {
    key: "tcp",
    name: "TCP",
    family: "transport",
    osi: "Transport",
    fields: [{ name: "dst", value: 443 }],
    purpose: "Provides an ordered byte-stream connection.",
    sources: [rfc(9293, "3.1")],
    shortDescription: "byte stream",
  },
  {
    key: "udp",
    name: "UDP",
    family: "transport",
    osi: "Transport",
    fields: [{ name: "dst", value: 53 }],
    purpose: "Carries an independent transport datagram.",
    sources: [rfc(768)],
    shortDescription: "datagram",
  },
  {
    key: "ipv4",
    name: "IPv4",
    family: "network",
    osi: "Network",
    fields: [{ name: "dst", value: "192.0.2.1" }],
    purpose: "Routes the nested unit across IPv4 networks.",
    sources: [rfc(791, "3.1")],
    shortDescription: "network packet",
  },
  {
    key: "ipv6",
    name: "IPv6",
    family: "network",
    osi: "Network",
    fields: [{ name: "next", value: "UDP" }],
    purpose: "Routes the nested unit across IPv6 networks.",
    sources: [rfc(8200, "3")],
    shortDescription: "network packet",
  },
  {
    key: "wireguard",
    name: "WireGuard",
    family: "tunnel",
    osi: "Tunnel / security",
    fields: [{ name: "msg type", value: 4 }],
    purpose: "Keeps its transport header visible and encrypts the nested IP packet.",
    sources: [
      {
        label: "WireGuard paper §5.4.6",
        url: "https://www.wireguard.com/papers/wireguard.pdf#page=12",
      },
    ],
    encryptsPayload: true,
    shortDescription: "encrypted tunnel",
  },
  {
    key: "gre",
    name: "GRE",
    family: "tunnel",
    osi: "Tunnel",
    fields: [{ name: "proto", value: "IPv4" }],
    purpose: "Encapsulates another network-layer packet without encrypting it.",
    sources: [rfc(2784)],
    shortDescription: "plain tunnel",
  },
  {
    key: "ethernet",
    name: "Ethernet",
    family: "link",
    osi: "Link",
    fields: [{ name: "type", value: "IPv6" }],
    purpose: "Carries the nested packet over the next local link.",
    sources: [
      {
        label: "Ethernet frame overview",
        url: "https://en.wikipedia.org/wiki/Ethernet_frame",
      },
    ],
    shortDescription: "local frame",
  },
] as const;

export function instantiateProtocol(template: ProtocolTemplate, instance: number): Layer {
  const { key, shortDescription: _shortDescription, ...definition } = template;
  return {
    ...definition,
    fields: definition.fields.map((field) => ({ ...field })),
    sources: definition.sources.map((source) => ({ ...source })),
    id: `custom-${key}-${instance}`,
  };
}
