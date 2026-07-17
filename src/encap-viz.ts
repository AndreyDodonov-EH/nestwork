import { LitElement, css, html, svg, type PropertyValues } from "lit";
import "./global.css";
import { instantiateProtocol, protocolCatalog, type ProtocolTemplate } from "./catalog.ts";
import { createJourney, scenarios } from "./fixtures.ts";
import {
  layoutPacket,
  maxExtents,
  type Extents,
  type LayerGeometry,
  type PacketGeometry,
} from "./geometry.ts";
import { foldScenario, layerById, type Layer, type Scenario, type Step } from "./model.ts";

const stepsByScenario = scenarios.map((scenario) => foldScenario(scenario));
const extentsByScenario = stepsByScenario.map((steps) => maxExtents(steps.map((step) => step.state)));

const phaseCopy: Record<Step["phase"], { label: string; detail: string }> = {
  payload: { label: "Payload", detail: "Nothing has wrapped the application data yet." },
  encapsulating: { label: "Sender", detail: "Headers are added from the inside out." },
  "on-wire": { label: "On the wire", detail: "Read left to right: outermost header first." },
  decapsulating: { label: "Receiver", detail: "The receiver removes the outside layer first." },
  delivered: { label: "Delivered", detail: "The original application data is exposed again." },
};

const lockGlyph = html`
  <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
    <rect x="2" y="5" width="8" height="6" rx="1.5" fill="currentColor"></rect>
    <path d="M 4 5 V 3.6 a 2 2 0 0 1 4 0 V 5" fill="none" stroke="currentColor" stroke-width="1.4"></path>
  </svg>
`;

export class EncapViz extends LitElement {
  static properties = {
    scenarioIndex: { state: true },
    stepIndex: { state: true },
    playing: { state: true },
    composerLayers: { state: true },
  };

  declare scenarioIndex: number;
  declare stepIndex: number;
  declare playing: boolean;
  declare composerLayers: readonly Layer[];

  private timer?: number;
  private previousIds = new Set<string>();
  private ghosts: readonly LayerGeometry[] = [];
  private lastLayout?: PacketGeometry;
  private customScenario: Scenario;
  private customSteps: readonly Step[];
  private customExtents: Extents;
  private nextCustomId = 1;

  constructor() {
    super();
    this.scenarioIndex = 0;
    this.stepIndex = 0;
    this.playing = false;
    this.composerLayers = ["dns", "udp", "ipv6", "ethernet"].map((key) => {
      const template = protocolCatalog.find((candidate) => candidate.key === key);
      if (!template) throw new Error(`Missing protocol template: ${key}`);
      return instantiateProtocol(template, this.nextCustomId++);
    });
    this.customScenario = this.makeCustomScenario(this.composerLayers);
    this.customSteps = foldScenario(this.customScenario);
    this.customExtents = maxExtents(this.customSteps.map((step) => step.state));
  }

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this.onKeydown);
  }

  disconnectedCallback(): void {
    window.removeEventListener("keydown", this.onKeydown);
    this.stopPlayback();
    super.disconnectedCallback();
  }

  private get reducedMotion(): boolean {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    if (!this.shadowRoot) return;
    const stepChanged = changed.has("stepIndex");
    const scenarioChanged = changed.has("scenarioIndex");
    const composerChanged = changed.has("composerLayers");

    if (stepChanged || composerChanged) {
      this.previousIds = new Set();
      this.shadowRoot.querySelectorAll<SVGGElement>("[data-geom-id]").forEach((node) => {
        this.previousIds.add(node.dataset.geomId ?? "");
      });
    }

    // Layers removed by this step slide out as ghosts; anchored geometry keeps
    // every surviving box perfectly still, so exits and entrances are the only motion.
    this.ghosts = [];
    if (stepChanged && !scenarioChanged && !composerChanged && !this.reducedMotion) {
      const oldIndex = changed.get("stepIndex");
      const oldStep = typeof oldIndex === "number" ? this.steps[oldIndex] : undefined;
      if (oldStep) {
        const nextIds = new Set(this.step.state.layers.map((layer) => layer.id));
        this.ghosts = layoutPacket(oldStep.state, this.extents).layers.filter(
          (item) => !nextIds.has(item.id),
        );
      }
    }
  }

  protected updated(changed: PropertyValues<this>): void {
    const stepChanged = changed.has("stepIndex");
    if (!stepChanged && !changed.has("composerLayers")) return;
    const root = this.shadowRoot;
    if (!root) return;

    const scroll = root.querySelector<HTMLElement>(".svg-scroll");
    if (scroll && this.lastLayout && scroll.scrollWidth > scroll.clientWidth + 4) {
      scroll.scrollTo({
        left: Math.max(0, this.lastLayout.packetLeft - 32),
        behavior: this.reducedMotion ? "auto" : "smooth",
      });
    }

    if (this.reducedMotion || changed.has("scenarioIndex")) return;

    const entering: SVGGElement[] = [];
    root.querySelectorAll<SVGGElement>("[data-geom-id]").forEach((node) => {
      if (!this.previousIds.has(node.dataset.geomId ?? "")) entering.push(node);
    });
    entering.forEach((node, index) => {
      node.animate(
        [
          { opacity: 0, transform: "translateX(-26px)" },
          { opacity: 1, transform: "translateX(0)" },
        ],
        {
          duration: 380,
          delay: Math.min(index * 50, 200),
          easing: "cubic-bezier(.2,.8,.2,1)",
          fill: "backwards",
        },
      );
    });

    const ghostNodes = root.querySelectorAll<SVGGElement>("[data-ghost-id]");
    if (ghostNodes.length) {
      const exits = [...ghostNodes].map(
        (node) =>
          node.animate(
            [
              { opacity: 1, transform: "translateX(0)" },
              { opacity: 0, transform: "translateX(-30px)" },
            ],
            { duration: 340, easing: "cubic-bezier(.4,0,.8,.4)", fill: "forwards" },
          ).finished,
      );
      void Promise.allSettled(exits).then(() => {
        if (this.ghosts.length) {
          this.ghosts = [];
          this.requestUpdate();
        }
      });
    }
  }

  private get scenario() {
    return this.scenarioIndex === scenarios.length ? this.customScenario : scenarios[this.scenarioIndex];
  }

  private get steps() {
    return this.scenarioIndex === scenarios.length ? this.customSteps : stepsByScenario[this.scenarioIndex];
  }

  private get step() {
    return this.steps[this.stepIndex];
  }

  private get extents() {
    return this.scenarioIndex === scenarios.length ? this.customExtents : extentsByScenario[this.scenarioIndex];
  }

  private onKeydown = (event: KeyboardEvent) => {
    // composedPath, not target: shadow-DOM retargeting makes event.target the host.
    const origin = event.composedPath()[0] as HTMLElement | undefined;
    const tag = origin?.tagName;
    if (tag === "INPUT" || tag === "BUTTON" || tag === "A" || tag === "SELECT" || tag === "TEXTAREA") return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      this.goTo(this.stepIndex + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      this.goTo(this.stepIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      this.goTo(0);
    } else if (event.key === "End") {
      event.preventDefault();
      this.goTo(this.steps.length - 1);
    } else if (event.key === " ") {
      event.preventDefault();
      this.togglePlayback();
    }
  };

  private chooseScenario(index: number): void {
    this.stopPlayback();
    this.scenarioIndex = index;
    this.stepIndex = index === scenarios.length ? this.composerLayers.length : 0;
  }

  private makeCustomScenario(layers: readonly Layer[]): Scenario {
    const names = layers.map((layer) => layer.name).join(" → ");
    return createJourney(
      "constructor",
      "Custom stack",
      "Build your own",
      names ? `Inside to outside: ${names}.` : "Add a protocol wrapper to begin.",
      {
        id: "constructor-data",
        label: "Application data",
        detail: "A generic payload for testing a custom stack",
      },
      [...layers],
    );
  }

  private updateComposer(layers: readonly Layer[]): void {
    this.stopPlayback();
    this.composerLayers = [...layers];
    this.customScenario = this.makeCustomScenario(this.composerLayers);
    this.customSteps = foldScenario(this.customScenario);
    this.customExtents = maxExtents(this.customSteps.map((step) => step.state));
    this.stepIndex = this.composerLayers.length;
  }

  private addProtocol(template: ProtocolTemplate): void {
    if (this.composerLayers.length >= 8) return;
    this.updateComposer([...this.composerLayers, instantiateProtocol(template, this.nextCustomId++)]);
  }

  private moveProtocol(index: number, direction: -1 | 1): void {
    const destination = index + direction;
    if (destination < 0 || destination >= this.composerLayers.length) return;
    const next = [...this.composerLayers];
    [next[index], next[destination]] = [next[destination], next[index]];
    this.updateComposer(next);
  }

  private removeProtocol(index: number): void {
    this.updateComposer(this.composerLayers.filter((_, candidate) => candidate !== index));
  }

  private toggleEncryption(index: number): void {
    this.updateComposer(
      this.composerLayers.map((layer, candidate) =>
        candidate === index ? { ...layer, encryptsPayload: !layer.encryptsPayload } : layer,
      ),
    );
  }

  private goTo(index: number): void {
    const next = Math.max(0, Math.min(index, this.steps.length - 1));
    if (next === this.stepIndex) {
      if (next === this.steps.length - 1) this.stopPlayback();
      return;
    }
    this.stepIndex = next;
    if (next === this.steps.length - 1) this.stopPlayback();
  }

  private togglePlayback(): void {
    if (this.playing) {
      this.stopPlayback();
      return;
    }
    if (this.stepIndex === this.steps.length - 1) this.stepIndex = 0;
    this.playing = true;
    this.timer = window.setInterval(() => this.goTo(this.stepIndex + 1), 1150);
  }

  private stopPlayback(): void {
    if (this.timer !== undefined) window.clearInterval(this.timer);
    this.timer = undefined;
    this.playing = false;
  }

  private renderLayer(current: Layer, geometry: LayerGeometry, isProtected: boolean, ghost = false) {
    const activeId =
      this.step.op?.op === "push"
        ? this.step.op.layer.id
        : this.step.op?.op === "pop"
          ? this.step.op.layer
          : undefined;
    const field = current.fields[0];
    const fieldText = field ? `${field.name}: ${field.value}` : "";
    const chipWidth = Math.min(geometry.headerWidth - 20, 16 + fieldText.length * 5.7);
    const classes = [
      "layer",
      current.family,
      !ghost && activeId === current.id ? "is-active" : "",
      isProtected ? "is-protected" : "",
      ghost ? "ghost" : "",
    ]
      .filter(Boolean)
      .join(" ");

    const content = svg`
      <rect
        class="layer-shell"
        x=${geometry.x}
        y=${geometry.y}
        width=${geometry.width}
        height=${geometry.height}
        rx="12"
      ></rect>
      <rect
        class="header"
        x=${geometry.x}
        y=${geometry.y}
        width=${geometry.headerWidth}
        height=${geometry.height}
        rx="11"
      ></rect>
      <path
        class="header-square-off"
        d=${`M ${geometry.x + geometry.headerWidth - 12} ${geometry.y} h 12 v ${geometry.height} h -12 z`}
      ></path>
      <text class="layer-name" x=${geometry.x + 12} y=${geometry.y + 23}>${current.name}</text>
      ${current.encryptsPayload
        ? svg`
            <g class="lock-icon" aria-label="Protected payload">
              <rect x=${geometry.x + geometry.headerWidth - 26} y=${geometry.y + 14} width="11" height="9" rx="2"></rect>
              <path d=${`M ${geometry.x + geometry.headerWidth - 24} ${geometry.y + 14} v -2.5 a 3.5 3.5 0 0 1 7 0 v 2.5`}></path>
            </g>
          `
        : null}
      <text class="osi-name" x=${geometry.x + 12} y=${geometry.y + 40}>${current.osi}</text>
      ${field
        ? svg`
            <rect
              class="field-chip"
              x=${geometry.x + 10}
              y=${geometry.y + geometry.height - 32}
              width=${chipWidth}
              height="22"
              rx="6"
            ></rect>
            <text class="field-text" x=${geometry.x + 18} y=${geometry.y + geometry.height - 17}>${fieldText}</text>
          `
        : null}
    `;

    return ghost
      ? svg`<g data-ghost-id=${current.id} class=${classes} aria-hidden="true">${content}</g>`
      : svg`<g data-geom-id=${current.id} class=${classes} aria-label=${`${current.name}, ${current.osi} layer`}>${content}</g>`;
  }

  private renderOverlay(item: LayerGeometry) {
    const overlayX = item.x + item.headerWidth;
    const overlayWidth = item.width - item.headerWidth - 3;
    const badgeWidth = 86;
    return svg`
      <g class="encryption-overlay ${item.layer.family}" data-geom-id=${`overlay-${item.layer.id}`} aria-hidden="true">
        <rect class="encrypted-wash" x=${overlayX} y=${item.y + 2} width=${overlayWidth} height=${item.height - 4} rx="9"></rect>
        <rect class="encrypted-hatch" x=${overlayX} y=${item.y + 2} width=${overlayWidth} height=${item.height - 4} rx="9"></rect>
        <g class="encrypted-badge" transform=${`translate(${overlayX + overlayWidth - badgeWidth - 8}, ${item.y + 8})`}>
          <rect width=${badgeWidth} height="20" rx="10"></rect>
          <g class="badge-lock" transform="translate(9, 4.5)">
            <rect x="0" y="4" width="8" height="6.5" rx="1.5"></rect>
            <path d="M 1.5 4 v -1.5 a 2.5 2.5 0 0 1 5 0 v 1.5"></path>
          </g>
          <text x="22" y="14">ENCRYPTED</text>
        </g>
      </g>
    `;
  }

  private renderPacket() {
    const state = this.step.state;
    const geometry = layoutPacket(state, this.extents);
    this.lastLayout = geometry;
    const payload = geometry.payload;
    const wireOrder = [...state.layers].reverse();

    // Everything nested inside an encrypting wrapper renders dimmed.
    const protectedIds = new Set<string>();
    state.layers.forEach((layer, index) => {
      if (layer.encryptsPayload) {
        for (let inner = 0; inner < index; inner += 1) protectedIds.add(state.layers[inner].id);
      }
    });
    const encryptingLayers = state.layers.filter((layer) => layer.encryptsPayload);
    const footText = encryptingLayers.length
      ? `${encryptingLayers.map((layer) => layer.name).join(" and ")} ${
          encryptingLayers.length > 1 ? "keep their headers" : "keeps its header"
        } readable — everything nested inside is encrypted on the wire.`
      : "";

    return html`
      <div class="canvas-wrap">
        <div class="canvas-heading">
          <div>
            <span class="mini-label">Current unit</span>
            <strong>${state.layers.at(-1)?.name ?? "Application payload"}</strong>
          </div>
          <span class="wire-direction">wire order <span aria-hidden="true">→</span></span>
        </div>
        <div class="svg-scroll">
          <svg
            class="packet-svg"
            style=${`width: ${geometry.viewWidth}px; height: ${geometry.viewHeight}px`}
            viewBox=${`0 0 ${geometry.viewWidth} ${geometry.viewHeight}`}
            role="img"
            aria-labelledby="packet-title packet-desc"
          >
            <title id="packet-title">${this.scenario.name}, step ${this.stepIndex + 1}</title>
            <desc id="packet-desc">
              ${wireOrder.map((layer) => layer.name).join(", ")}${wireOrder.length ? ", then " : ""}${this.scenario.payload.label}
            </desc>
            <defs>
              <pattern id="encrypted-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
                <line x1="0" y1="0" x2="0" y2="8" stroke="#1d2924" stroke-width="2.5" stroke-opacity=".05"></line>
              </pattern>
            </defs>
            ${geometry.guide
              ? svg`<line class="wire-guide" x1=${geometry.guide.x1} y1=${geometry.guide.y} x2=${geometry.guide.x2} y2=${geometry.guide.y}></line>`
              : null}
            ${geometry.layers.map((item) => this.renderLayer(item.layer, item, protectedIds.has(item.layer.id)))}
            <g
              data-geom-id=${this.scenario.payload.id}
              class="payload-group ${encryptingLayers.length ? "is-protected" : ""}"
            >
              <rect
                class="payload"
                x=${payload.x}
                y=${payload.y}
                width=${payload.width}
                height=${payload.height}
                rx="10"
              ></rect>
              <circle class="payload-dot" cx=${payload.x + 20} cy=${payload.y + 26} r="6"></circle>
              <text class="payload-title" x=${payload.x + 34} y=${payload.y + 31}>${this.scenario.payload.label}</text>
              <text class="payload-detail" x=${payload.x + 16} y=${payload.y + 58}>opaque bytes</text>
              <text class="payload-bytes" x=${payload.x + 16} y=${payload.y + 78}>0101 1010 0011 …</text>
            </g>
            ${geometry.layers.filter((item) => item.layer.encryptsPayload).map((item) => this.renderOverlay(item))}
            ${this.ghosts.map((item) => this.renderLayer(item.layer, item, false, true))}
          </svg>
        </div>
        <div class="canvas-foot ${encryptingLayers.length ? "visible" : ""}">
          <svg class="foot-lock" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <rect x="2" y="5.5" width="8" height="5.5" rx="1.5"></rect>
            <path d="M 3.5 5.5 V 3.8 a 2.5 2.5 0 0 1 5 0 v 1.7"></path>
          </svg>
          <span>${footText}</span>
        </div>
      </div>
    `;
  }

  private renderRail() {
    const senderActive = this.step.phase === "payload" || this.step.phase === "encapsulating";
    const wireActive = this.step.phase === "on-wire";
    const receiverActive = this.step.phase === "decapsulating" || this.step.phase === "delivered";
    return html`
      <div class="rail" aria-label="Packet journey">
        <div class="rail-line"></div>
        ${[
          ["Sender", "wraps inside-out", senderActive],
          ["Wire", "outer header first", wireActive],
          ["Receiver", "removes outside-in", receiverActive],
        ].map(
          ([label, detail, active]) => html`
            <div class="rail-node ${active ? "active" : ""}" aria-current=${active ? "step" : "false"}>
              <span class="rail-dot"></span>
              <strong>${label}</strong>
              <small>${detail}</small>
            </div>
          `,
        )}
      </div>
    `;
  }

  private renderStack() {
    const outerFirst = [...this.step.state.layers].reverse();
    return html`
      <div class="stack-readout">
        <span class="mini-label">Outside</span>
        <div class="stack-items">
          ${outerFirst.length
            ? outerFirst.map(
                (layer, index) => html`
                  ${index ? html`<span class="chevron">›</span>` : null}
                  <span class="stack-pill ${layer.family}">${layer.name}</span>
                `,
              )
            : html`<span class="empty-stack">no protocol wrappers</span>`}
          ${outerFirst.length ? html`<span class="chevron">›</span>` : null}
          <span class="stack-pill payload-pill">data</span>
        </div>
        <span class="mini-label">Inside</span>
      </div>
    `;
  }

  private renderComposer() {
    return html`
      <section class="composer" aria-labelledby="composer-title">
        <div class="composer-heading">
          <div>
            <span class="mini-label">Stack constructor</span>
            <h2 id="composer-title">Wrap with a protocol</h2>
          </div>
          <p>Clicking adds a new outer layer. Repeats are allowed.</p>
        </div>

        <div class="protocol-palette" aria-label="Available protocol wrappers">
          ${protocolCatalog.map(
            (template) => html`
              <button
                class="protocol-choice ${template.family}"
                ?disabled=${this.composerLayers.length >= 8}
                title=${`Add ${template.name} as the new outer layer`}
                @click=${() => this.addProtocol(template)}
              >
                <span class="protocol-dot"></span>
                <strong>${template.name}</strong>
                <small>${template.shortDescription}</small>
                <b aria-hidden="true">+</b>
              </button>
            `,
          )}
        </div>

        <div class="composition" aria-label="Custom stack, inside to outside">
          <span class="composition-edge">Inside</span>
          <div class="composition-layers">
            ${this.composerLayers.length
              ? this.composerLayers.map(
                  (layer, index) => html`
                    <article class="composition-layer ${layer.family}">
                      <div class="composition-name">
                        <span class="protocol-dot"></span>
                        <div><strong>${layer.name}</strong><small>${layer.osi}</small></div>
                      </div>
                      <div class="composition-actions">
                        <button
                          title="Move inward"
                          aria-label=${`Move ${layer.name} inward`}
                          ?disabled=${index === 0}
                          @click=${() => this.moveProtocol(index, -1)}
                        >←</button>
                        <button
                          title="Move outward"
                          aria-label=${`Move ${layer.name} outward`}
                          ?disabled=${index === this.composerLayers.length - 1}
                          @click=${() => this.moveProtocol(index, 1)}
                        >→</button>
                        <button
                          class="encryption-toggle ${layer.encryptsPayload ? "enabled" : ""}"
                          title="Toggle encryption of everything inside"
                          aria-label=${`${layer.encryptsPayload ? "Stop" : "Make"} ${layer.name} encrypt its nested payload`}
                          aria-pressed=${Boolean(layer.encryptsPayload)}
                          @click=${() => this.toggleEncryption(index)}
                        >${lockGlyph}</button>
                        <button
                          class="remove-layer"
                          title="Remove layer"
                          aria-label=${`Remove ${layer.name}`}
                          @click=${() => this.removeProtocol(index)}
                        >×</button>
                      </div>
                    </article>
                  `,
                )
              : html`<div class="empty-composition">Application data only</div>`}
          </div>
          <span class="composition-edge">Outside</span>
        </div>
        <div class="composer-footnote">
          <span><b>← →</b> reorder</span>
          <span class="footnote-lock">${lockGlyph} encrypt everything inside</span>
          <span>No protocol-order rules are enforced—the constructor is deliberately generic.</span>
        </div>
      </section>
    `;
  }

  render() {
    const phase = phaseCopy[this.step.phase];
    const activeLayer = this.step.op
      ? this.step.op.op === "push"
        ? this.step.op.layer
        : layerById(this.scenario, this.step.op.layer)
      : undefined;
    const sources = activeLayer?.sources ?? [
      {
        label: "RFC 1122 §1.3.3",
        url: "https://www.rfc-editor.org/rfc/rfc1122.html#section-1.3.3",
      },
    ];

    return html`
      <main>
        <header class="tool-header">
          <h1>Packet layering</h1>
          <span>Layering only</span>
        </header>

        <section class="scenario-section" aria-label="Protocol stack examples">
          <div class="scenario-tabs" role="tablist">
            ${scenarios.map(
              (scenario, index) => html`
                <button
                  class="scenario-tab ${index === this.scenarioIndex ? "selected" : ""}"
                  role="tab"
                  aria-selected=${index === this.scenarioIndex}
                  @click=${() => this.chooseScenario(index)}
                >
                  <small>${scenario.eyebrow}</small>
                  <strong>${scenario.name}</strong>
                </button>
              `,
            )}
            <button
              class="scenario-tab constructor-tab ${this.scenarioIndex === scenarios.length ? "selected" : ""}"
              role="tab"
              aria-selected=${this.scenarioIndex === scenarios.length}
              @click=${() => this.chooseScenario(scenarios.length)}
            >
              <div>
                <small>Build your own</small>
                <strong>Constructor</strong>
              </div>
              <span aria-hidden="true">+</span>
            </button>
          </div>
        </section>

        ${this.scenarioIndex === scenarios.length ? this.renderComposer() : null}

        <section class="workspace" aria-live="polite">
          <div class="workspace-top">
            <div>
              <span class="phase-tag">${phase.label}</span>
              <h2>${this.scenario.name}</h2>
              <p>${this.scenario.summary}</p>
            </div>
            <div class="step-count"><strong>${String(this.stepIndex).padStart(2, "0")}</strong><span>/ ${String(this.steps.length - 1).padStart(2, "0")}</span></div>
          </div>

          ${this.renderRail()} ${this.renderPacket()} ${this.renderStack()}

          <div class="transport-controls">
            <button
              class="icon-button"
              aria-label="Previous step"
              ?disabled=${this.stepIndex === 0}
              @click=${() => this.goTo(this.stepIndex - 1)}
            >
              ←
            </button>
            <button class="play-button" @click=${this.togglePlayback} aria-label=${this.playing ? "Pause" : "Play journey"}>
              <span aria-hidden="true">${this.playing ? "Ⅱ" : "▶"}</span>
              ${this.playing ? "Pause" : "Play journey"}
            </button>
            <button
              class="icon-button"
              aria-label="Next step"
              ?disabled=${this.stepIndex === this.steps.length - 1}
              @click=${() => this.goTo(this.stepIndex + 1)}
            >
              →
            </button>
            <div class="scrubber">
              <label class="scrubber-label">
                <span class="sr-only">Journey step</span>
                <input
                  type="range"
                  min="0"
                  max=${this.steps.length - 1}
                  .value=${String(this.stepIndex)}
                  aria-valuetext=${this.step.label}
                  @input=${(event: InputEvent) => this.goTo(Number((event.target as HTMLInputElement).value))}
                />
              </label>
              <div class="ticks" aria-hidden="true">
                ${this.steps.map(
                  (_, index) =>
                    html`<span class="tick ${index === this.stepIndex ? "current" : index < this.stepIndex ? "done" : ""}"></span>`,
                )}
              </div>
            </div>
          </div>

          <div class="explanation">
            <div class="op-symbol ${activeLayer ? `${activeLayer.family} tinted` : "rest"}" aria-hidden="true">
              ${this.step.op?.op === "push" ? "+" : this.step.op?.op === "pop" ? "−" : "•"}
            </div>
            <div>
              <span class="mini-label">${this.step.label}</span>
              <h3>${activeLayer?.name ?? phase.label}</h3>
              <p>${this.step.op?.narration ?? phase.detail}</p>
              <div class="source-links">
                ${sources.map(
                  (source) => html`
                    <a href=${source.url} target="_blank" rel="noreferrer">${source.label}<span aria-hidden="true"> ↗</span></a>
                  `,
                )}
              </div>
            </div>
            ${activeLayer
              ? html`<div class="layer-fact">
                  <span>${activeLayer.encryptsPayload ? "Encryption boundary" : activeLayer.osi}</span>
                  <strong>
                    ${activeLayer.encryptsPayload
                      ? `The ${activeLayer.name} header is visible; everything nested to its right is encrypted.`
                      : activeLayer.purpose}
                  </strong>
                </div>`
              : html`<div class="layer-fact"><span>Rule</span><strong>Last wrapper added, first wrapper removed.</strong></div>`}
          </div>
        </section>
      </main>
    `;
  }

  static styles = css`
    :host {
      --ink: #18231f;
      --muted: #66716c;
      --line: #d7dad2;
      --paper: #fffef9;
      --accent: #dc6f45;
      display: block;
    }

    * { box-sizing: border-box; }

    /* Family palette — the single source of truth for protocol colors.
       --fam carries white text at ≥3:1; soft/shell/stroke are derived tints. */
    .application { --fam: #b8862b; --fam-soft: #f2e2b6; --fam-shell: #fbf4e1; --fam-stroke: #d3ad55; }
    .security    { --fam: #7d55a6; --fam-soft: #e3d2f2; --fam-shell: #f4edfb; --fam-stroke: #a781cb; }
    .transport   { --fam: #4c8a5f; --fam-soft: #d0e7d6; --fam-shell: #e9f4ec; --fam-stroke: #79a887; }
    .network     { --fam: #3d7ab0; --fam-soft: #d0e3f2; --fam-shell: #e9f2fa; --fam-stroke: #71a1c6; }
    .link        { --fam: #57677a; --fam-soft: #d9e0e9; --fam-shell: #eef2f6; --fam-stroke: #8d9cad; }
    .tunnel      { --fam: #b25668; --fam-soft: #f1d3da; --fam-shell: #fceef1; --fam-stroke: #cf8496; }

    main {
      width: min(1240px, calc(100% - 32px));
      margin: 0 auto;
      padding: 20px 0 34px;
    }

    button { color: inherit; }

    .tool-header { display: flex; align-items: center; justify-content: space-between; padding: 3px 2px 16px; border-bottom: 1px solid var(--line); }
    .tool-header h1 { margin: 0; font-size: 20px; letter-spacing: -.02em; }
    .tool-header span { color: #6e7973; font-size: 10px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; }

    .scenario-section { padding: 14px 0; }
    .workspace-top, .transport-controls { display: flex; align-items: center; }
    .mini-label { color: #7b867f; font-size: 10px; font-weight: 850; letter-spacing: .13em; text-transform: uppercase; }
    .scenario-tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
    .scenario-tab { padding: 13px 17px; border: 1px solid var(--line); border-radius: 13px; background: rgba(255,255,255,.45); text-align: left; cursor: pointer; transition: border-color .2s, background .2s, transform .2s; }
    .scenario-tab:hover { transform: translateY(-2px); border-color: #aab6af; }
    .scenario-tab.selected { border-color: var(--ink); background: var(--ink); color: white; }
    .scenario-tab small { display: block; margin-bottom: 3px; color: #88938c; font-size: 9px; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
    .scenario-tab.selected small { color: #a9b6af; }
    .scenario-tab strong { display: block; font-size: 13px; }
    .constructor-tab { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .constructor-tab span { color: #8b9690; font-size: 18px; }
    .constructor-tab.selected span { color: #ef9b77; }

    .composer { margin-bottom: 14px; padding: 20px; border: 1px solid #d8dad4; border-radius: 18px; background: rgba(255,254,249,.78); }
    .composer-heading { display: flex; align-items: end; justify-content: space-between; gap: 20px; margin-bottom: 14px; }
    .composer-heading h2 { margin: 3px 0 0; font-family: Georgia, serif; font-size: 22px; font-weight: 500; }
    .composer-heading p { margin: 0; color: var(--muted); font-size: 11px; }
    .protocol-palette { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 7px; }
    .protocol-choice { position: relative; display: grid; grid-template-columns: auto 1fr auto; grid-template-rows: auto auto; align-items: center; gap: 1px 8px; min-width: 0; padding: 10px 11px; border: 1px solid #daddd7; border-radius: 10px; background: #fff; text-align: left; cursor: pointer; transition: border-color .15s, transform .15s; }
    .protocol-choice:hover { border-color: #87958e; transform: translateY(-1px); }
    .protocol-choice:disabled { opacity: .4; cursor: not-allowed; transform: none; }
    .protocol-choice .protocol-dot { grid-row: 1 / 3; }
    .protocol-choice strong { overflow: hidden; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
    .protocol-choice small { overflow: hidden; color: #77817b; font-size: 9px; text-overflow: ellipsis; white-space: nowrap; }
    .protocol-choice b { grid-column: 3; grid-row: 1 / 3; color: #8c9791; font-size: 14px; }
    .protocol-dot { display: block; width: 8px; height: 8px; border-radius: 50%; background: var(--fam, #8d9691); }
    .composition { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 12px; margin-top: 16px; padding: 13px; border: 1px solid #dfe1dc; border-radius: 12px; background: #f4f3ed; }
    .composition-edge { color: #7c8781; font-size: 9px; font-weight: 850; letter-spacing: .11em; text-transform: uppercase; }
    .composition-layers { display: flex; align-items: stretch; gap: 7px; min-width: 0; overflow-x: auto; padding: 3px; }
    .composition-layer { flex: 1 0 128px; min-width: 128px; max-width: 172px; padding: 9px; border: 1px solid #d8dcd6; border-radius: 9px; background: #fff; }
    .composition-name { display: flex; align-items: center; gap: 7px; }
    .composition-name strong, .composition-name small { display: block; }
    .composition-name strong { font-size: 11px; }
    .composition-name small { margin-top: 2px; color: #7d8781; font-size: 8px; text-transform: uppercase; }
    .composition-actions { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3px; margin-top: 8px; }
    .composition-actions button { display: grid; place-items: center; height: 24px; padding: 0; border: 1px solid #d9ddd7; border-radius: 6px; background: #f6f6f2; color: #53615a; font-size: 11px; cursor: pointer; }
    .composition-actions button:hover { border-color: #89968f; }
    .composition-actions button:disabled { opacity: .3; cursor: not-allowed; }
    .composition-actions .encryption-toggle.enabled { border-color: #79528b; background: #79528b; color: white; }
    .composition-actions .remove-layer { color: #a24d3b; }
    .empty-composition { width: 100%; padding: 12px; color: #85908a; font-size: 11px; text-align: center; }
    .composer-footnote { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; margin-top: 10px; color: #737e78; font-size: 10px; }
    .composer-footnote span:last-child { margin-left: auto; }
    .composer-footnote b { color: #4f5d56; }
    .footnote-lock { display: inline-flex; align-items: center; gap: 4px; color: #5d6a64; }

    .workspace { overflow: hidden; border: 1px solid #d8dad4; border-radius: 24px; background: var(--paper); box-shadow: 0 24px 70px rgba(40,51,45,.08); }
    .workspace-top { justify-content: space-between; gap: 30px; padding: 28px 30px 24px; border-bottom: 1px solid #e4e5df; }
    .workspace-top > div:first-child { max-width: 760px; }
    .phase-tag { display: inline-flex; margin-bottom: 8px; padding: 5px 9px; border-radius: 999px; background: #e9efe9; color: #356047; font-size: 10px; font-weight: 850; letter-spacing: .08em; text-transform: uppercase; }
    .workspace-top h2 { margin: 0; font-family: Georgia, serif; font-size: 29px; font-weight: 500; }
    .workspace-top p { margin: 7px 0 0; color: var(--muted); font-size: 13px; line-height: 1.5; }
    .step-count { display: flex; align-items: baseline; gap: 5px; color: #8b938f; }
    .step-count strong { color: var(--ink); font-family: Georgia, serif; font-size: 37px; font-weight: 400; }
    .step-count span { font-size: 12px; }

    .rail { position: relative; display: grid; grid-template-columns: repeat(3, 1fr); margin: 0 30px; padding: 25px 8% 22px; }
    .rail-line { position: absolute; top: 36px; left: 17%; right: 17%; height: 1px; background: #ccd2cd; }
    .rail-node { position: relative; z-index: 1; display: grid; justify-items: center; gap: 3px; color: #8b948f; text-align: center; }
    .rail-dot { width: 23px; height: 23px; margin-bottom: 3px; border: 7px solid var(--paper); border-radius: 50%; background: #b8c1bc; box-shadow: 0 0 0 1px #b8c1bc; transition: .25s; }
    .rail-node.active { color: var(--ink); }
    .rail-node.active .rail-dot { background: var(--accent); box-shadow: 0 0 0 1px var(--accent), 0 0 0 6px rgba(220,111,69,.13); }
    .rail-node strong { font-size: 12px; }
    .rail-node small { font-size: 10px; }

    .canvas-wrap { margin: 0 18px; border: 1px solid #e1e2dc; border-radius: 17px; background: #f7f6f0; }
    .canvas-heading { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid #e1e2dc; }
    .canvas-heading strong { display: block; margin-top: 2px; font-size: 13px; }
    .wire-direction { color: #78827d; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; text-transform: uppercase; }
    .wire-direction span { color: var(--accent); font-size: 16px; }
    .svg-scroll { overflow-x: auto; padding: 4px 0; scrollbar-color: #bdc6c0 transparent; scrollbar-width: thin; }
    .packet-svg { display: block; margin: 0 auto; }

    .wire-guide { stroke: #c9cec6; stroke-width: 1.6; stroke-dasharray: 1.5 7; stroke-linecap: round; }

    .layer { transition: filter .35s, opacity .35s; }
    .layer-shell { fill: var(--fam-shell); stroke: var(--fam-stroke); stroke-width: 1.4; }
    .header, .header-square-off { fill: var(--fam); }
    .layer.is-active .layer-shell { stroke-width: 2.6; filter: drop-shadow(0 5px 8px rgba(32,45,38,.14)); }
    .layer.is-protected { filter: saturate(.45) opacity(.85); }
    .ghost { pointer-events: none; }
    .layer-name { fill: white; font-size: 13px; font-weight: 800; letter-spacing: -.01em; }
    .osi-name { fill: rgba(255,255,255,.82); font-size: 8.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; }
    .field-chip { fill: rgba(12,22,17,.26); }
    .field-text { fill: white; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 9.5px; }
    .lock-icon rect, .lock-icon path { fill: none; stroke: white; stroke-width: 1.4; }

    .encryption-overlay { pointer-events: none; }
    .encrypted-wash { fill: var(--fam); fill-opacity: .07; stroke: var(--fam); stroke-opacity: .5; stroke-width: 1.3; stroke-dasharray: 5 4; }
    .encrypted-hatch { fill: url(#encrypted-hatch); }
    .encrypted-badge rect { fill: var(--fam); }
    .encrypted-badge text { fill: white; font-size: 8.5px; font-weight: 850; letter-spacing: .07em; }
    .encrypted-badge .badge-lock rect, .encrypted-badge .badge-lock path { fill: none; stroke: white; stroke-width: 1.2; }

    .payload-group { transition: filter .35s; }
    .payload-group.is-protected { filter: saturate(.6) opacity(.88); }
    .payload { fill: #e9e9e4; stroke: #949d98; stroke-width: 1.3; stroke-dasharray: 5 4; }
    .payload-dot { fill: var(--accent); }
    .payload-title { fill: #27322d; font-size: 14px; font-weight: 800; }
    .payload-detail { fill: #6d7772; font-size: 10.5px; }
    .payload-bytes { fill: #8c9490; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 9.5px; letter-spacing: .08em; }

    .canvas-foot { display: flex; align-items: center; gap: 9px; min-height: 36px; padding: 8px 16px; border-top: 1px solid #e6e7e1; color: #5d4f66; font-size: 11px; line-height: 1.35; opacity: 0; transition: opacity .35s; }
    .canvas-foot.visible { opacity: 1; }
    .foot-lock { flex: 0 0 auto; }
    .foot-lock rect { fill: currentColor; }
    .foot-lock path { fill: none; stroke: currentColor; stroke-width: 1.5; }

    .stack-readout { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 12px; margin: 15px 30px 0; }
    .stack-items { display: flex; align-items: center; justify-content: center; min-width: 0; overflow-x: auto; padding: 5px; }
    .stack-pill { flex: 0 0 auto; padding: 5px 9px; border-radius: 7px; background: var(--fam-soft, #e3e5e1); font-size: 10px; font-weight: 750; }
    .chevron { margin: 0 4px; color: #a0a7a3; }
    .empty-stack { margin-right: 8px; color: #8c9590; font-size: 10px; font-style: italic; }

    .transport-controls { gap: 10px; padding: 24px 30px; }
    .transport-controls button { border: 0; cursor: pointer; }
    .icon-button { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 50%; background: #edf0eb; font-size: 18px; }
    .icon-button:disabled { opacity: .35; cursor: not-allowed; }
    .play-button { min-width: 142px; height: 42px; border-radius: 999px; background: var(--ink); color: white; font-size: 11px; font-weight: 750; }
    .play-button span { margin-right: 7px; color: #f2a27e; }
    .scrubber { flex: 1; display: flex; flex-direction: column; gap: 5px; margin-left: 6px; }
    .scrubber-label { display: flex; }
    input[type="range"] { width: 100%; margin: 0; accent-color: var(--accent); cursor: pointer; }
    .ticks { display: flex; justify-content: space-between; padding: 0 7px; pointer-events: none; }
    .tick { width: 5px; height: 5px; border-radius: 50%; background: #d2d7d0; transition: background .25s, transform .25s; }
    .tick.done { background: #ecb69e; }
    .tick.current { background: var(--accent); transform: scale(1.4); }

    .explanation { display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(190px, 280px); gap: 18px; align-items: center; margin: 0 18px 18px; padding: 20px; border-radius: 16px; background: #1d2924; color: white; }
    .op-symbol { display: grid; place-items: center; width: 43px; height: 43px; border: 1px solid #506059; border-radius: 12px; color: #f0a281; font-family: Georgia, serif; font-size: 25px; transition: background .3s; }
    .op-symbol.tinted { background: var(--fam); border-color: transparent; color: white; }
    .explanation .mini-label { color: #92a099; }
    .explanation h3 { margin: 3px 0 4px; font-family: Georgia, serif; font-size: 22px; font-weight: 500; }
    .explanation p { margin: 0; color: #b9c3be; font-size: 12px; line-height: 1.5; }
    .source-links { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .source-links a { padding: 5px 8px; border: 1px solid #4a5a52; border-radius: 7px; color: #dce4df; font-size: 10px; font-weight: 700; text-decoration: none; }
    .source-links a:hover { border-color: #ef9b77; color: white; }
    .layer-fact { padding-left: 18px; border-left: 1px solid #425049; }
    .layer-fact span, .layer-fact strong { display: block; }
    .layer-fact span { margin-bottom: 4px; color: #f0a281; font-size: 9px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; }
    .layer-fact strong { color: #dbe0dd; font-size: 11px; line-height: 1.5; }

    .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }

    button:focus-visible, input:focus-visible { outline: 3px solid rgba(220,111,69,.35); outline-offset: 3px; }

    @media (max-width: 760px) {
      main { width: min(100% - 18px, 1240px); padding-top: 14px; }
      .scenario-tabs { grid-template-columns: 1fr; }
      .scenario-tab { padding-block: 12px; }
      .workspace-top { padding: 22px 18px; }
      .step-count { display: none; }
      .rail { margin: 0 12px; padding-inline: 2%; }
      .rail-node small { display: none; }
      .canvas-foot { align-items: flex-start; }
      .stack-readout { margin-inline: 18px; }
      .transport-controls { flex-wrap: wrap; padding: 20px 18px; }
      .scrubber { order: -1; flex-basis: 100%; margin: 0 0 8px; }
      .play-button { flex: 1; }
      .explanation { grid-template-columns: auto 1fr; }
      .layer-fact { grid-column: 1 / -1; padding: 12px 0 0; border-top: 1px solid #425049; border-left: 0; }
      .composer { padding: 15px; }
      .composer-heading { display: block; }
      .composer-heading p { margin-top: 6px; }
      .protocol-palette { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .composition { grid-template-columns: 1fr; }
      .composition-edge:last-child { text-align: right; }
      .composer-footnote span:last-child { flex-basis: 100%; margin-left: 0; }
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { scroll-behavior: auto !important; transition: none !important; animation: none !important; }
    }
  `;
}

customElements.define("encap-viz", EncapViz);
