import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";

const server = await preview({
  logLevel: "silent",
  preview: { host: "127.0.0.1", port: 4173, strictPort: false },
});
const address = server.httpServer.address();
assert.ok(address && typeof address !== "string");

const browser = await chromium.launch({ headless: true, args: ["--disable-gpu"] });

try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await page.goto(`http://127.0.0.1:${address.port}/`);
  const visualizer = page.locator("encap-viz");

  assert.equal(await visualizer.locator(".scenario-tabs").getByRole("tab").count(), 4);
  await visualizer.getByRole("tab", { name: /WireGuard tunnel/ }).click();
  for (let index = 0; index < 6; index += 1) {
    await visualizer.getByRole("button", { name: "Next step" }).click();
  }

  assert.equal(await visualizer.locator("svg g.layer").count(), 6);
  assert.match(
    (await visualizer.locator("#packet-desc").textContent()) ?? "",
    /Ethernet.*WireGuard.*Inner IPv4/,
  );
  assert.equal(
    await visualizer.locator(".field-chip").first().evaluate((node) => node.namespaceURI),
    "http://www.w3.org/2000/svg",
  );
  assert.equal(await visualizer.locator(".lock-icon").count(), 1);
  assert.equal(await visualizer.locator(".encryption-overlay").count(), 1);
  assert.ok((await visualizer.locator(".source-links a").count()) >= 1);

  await visualizer.getByRole("button", { name: "Next step" }).click();
  assert.equal(await visualizer.locator("svg g.layer").count(), 5);

  await visualizer.getByRole("tab", { name: "Constructor" }).click();
  assert.equal(await visualizer.locator("svg g.layer").count(), 4);
  await visualizer.locator(".protocol-choice").filter({ hasText: "TLS 1.3" }).click();
  assert.equal(await visualizer.locator("svg g.layer").count(), 5);
  assert.equal(await visualizer.locator(".encryption-overlay").count(), 1);
  await visualizer.locator(".protocol-choice").filter({ hasText: "IPv4" }).click();
  await visualizer.locator(".protocol-choice").filter({ hasText: "IPv4" }).click();
  const customIds = await visualizer.locator("svg g.layer").evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-geom-id")),
  );
  assert.equal(new Set(customIds).size, customIds.length);

  await visualizer.getByRole("tab", { name: /HTTPS through NAT/ }).click();
  for (let index = 0; index < 6; index += 1) {
    await visualizer.getByRole("button", { name: "Next step" }).click();
  }
  const idsBeforeRewrite = await visualizer.locator("svg g.layer").evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-geom-id")),
  );
  assert.match((await visualizer.locator("svg g.layer").allTextContents()).join(" "), /10\.0\.0\.2/);

  await visualizer.getByRole("button", { name: "Next step" }).click();
  const idsAfterRewrite = await visualizer.locator("svg g.layer").evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-geom-id")),
  );
  assert.deepEqual(idsAfterRewrite, idsBeforeRewrite);
  assert.equal(await visualizer.locator(".rail-node.active strong").textContent(), "NAT gateway");
  assert.deepEqual(await visualizer.locator(".rail-node strong").allTextContents(), [
    "Client app",
    "Client host",
    "NAT gateway",
    "Server host",
    "Server app",
  ]);
  assert.equal(await visualizer.locator(".travel-packet").getAttribute("data-progress"), "0.50");
  assert.equal(await visualizer.locator(".field-chip.is-rewritten").count(), 2);
  const rewriteText = (await visualizer.locator("svg g.layer").allTextContents())
    .join(" ")
    .replace(/\s+/g, " ");
  assert.match(rewriteText, /10\.0\.0\.2.*203\.0\.113\.5/);
  assert.match(rewriteText, /51514.*62001/);
  const replacementText = ((await visualizer.locator(".layer-fact").textContent()) ?? "").replace(/\s+/g, " ");
  assert.match(replacementText, /IPv4 src: 10\.0\.0\.2 → 203\.0\.113\.5/);
  assert.match(replacementText, /TCP src: 51514 → 62001/);
  assert.equal(await visualizer.locator('.source-links a[href*="rfc3022"]').count(), 1);

  await visualizer.getByRole("button", { name: "Previous step" }).click();
  assert.match((await visualizer.locator("svg g.layer").allTextContents()).join(" "), /10\.0\.0\.2/);
  assert.doesNotMatch((await visualizer.locator("svg g.layer").allTextContents()).join(" "), /203\.0\.113\.5/);

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  await mobile.goto(`http://127.0.0.1:${address.port}/`);
  await mobile.locator("encap-viz").getByRole("tab", { name: "Constructor" }).click();
  const overflow = await mobile.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(overflow <= 1, `mobile page overflows horizontally by ${overflow}px`);
  const railScroller = mobile.locator("encap-viz").locator(".rail-scroll");
  assert.ok((await railScroller.evaluate((node) => node.scrollWidth)) > (await railScroller.evaluate((node) => node.clientWidth)));
  const journeyOverflow = await mobile.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(journeyOverflow <= 1, `mobile journey overflows document by ${journeyOverflow}px`);
} finally {
  await browser.close();
  await new Promise((resolve, reject) => {
    server.httpServer.close((error) => (error ? reject(error) : resolve(undefined)));
  });
}
