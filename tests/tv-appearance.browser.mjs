// Use the real TV shell in memory without opening a port or connecting to a NAS.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import QRCode from "qrcode";

const { output } = await build({
  configFile: false,
  plugins: [react()],
  logLevel: "error",
  build: { write: false, minify: false },
});
const qr = await QRCode.toDataURL("http://127.0.0.1/control#fixture", {
  width: 220,
  margin: 2,
});
const results = "test-results/tv-appearance";
await mkdir(results, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem("roomToken", "fixture"));
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/events")
      return route.fulfill({
        contentType: "text/event-stream",
        body: 'event: state\ndata: {"queue":[],"playback":{"paused":true}}\n\n',
      });
    if (path.startsWith("/api/"))
      return route.fulfill({ json: path === "/api/join" ? { qr } : [] });
    const name = ["/play", "/tv"].includes(path) ? "index.html" : path.slice(1);
    const file = output.find((item) => item.fileName === name);
    if (!file) return route.abort();
    const contentType = {
      html: "text/html",
      js: "text/javascript",
      css: "text/css",
      webp: "image/webp",
    }[name.split(".").pop()];
    return route.fulfill({ contentType, body: file.code ?? file.source });
  });
  const settings = page.getByRole("button", { name: "设置", exact: true });
  const choices = page.locator(".tv-swatches button");
  const active = () => page.evaluate(() => document.activeElement.textContent);
  const marker = () =>
    page
      .locator(".app.tv")
      .evaluate((e) => e.style.getPropertyValue("--tv-accent"));
  for (const path of ["/play", "/tv"]) {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("http://127.0.0.1" + path);
    await page.locator(".scan-card img").waitFor();
    for (const [width, height] of [
      [768, 501],
      [951, 501],
      [960, 530],
      [960, 540],
      [1280, 720],
      [1440, 900],
      [1920, 1080],
    ]) {
      await page.setViewportSize({ width, height });
      const [card, paper, bar, button] = await Promise.all(
        [
          page.locator(".scan-card"),
          page.locator(".scan-card .tv-qr-paper"),
          page.locator(".player-bar"),
          settings,
        ].map((el) => el.boundingBox()),
      );
      const label = JSON.stringify({
        path,
        width,
        height,
        card,
        paper,
        button,
        bar,
      });
      assert.ok(
        Math.abs(paper.y - card.y - 8) < 1 &&
          Math.abs(paper.x - card.x - 8) < 1,
        label,
      );
      assert.ok(
        button.y + button.height <= bar.y + 1 &&
          card.y + card.height < button.y,
        label,
      );
      if (width === 768 || width === 960 || width === 1280)
        await page.screenshot({ path: results + path + "-" + width + ".png" });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    if (path === "/tv") {
      assert.equal(await marker(), "#8fd6c9");
      continue;
    }
    assert.equal(await marker(), "#c0a4f5");
    const action = () =>
      page
        .locator(".play-toggle")
        .evaluate((el) => getComputedStyle(el).backgroundImage);
    assert.match(await action(), /rgb\(136, 85, 204\)/);
    await settings.click();
    await choices.first().waitFor();
    assert.equal(await choices.count(), 26);
    assert.equal(await active(), "鸢紫");
    await page.screenshot({ path: results + "/settings.png" });
    await page.keyboard.press("ArrowLeft");
    assert.equal(await active(), "松绿");
    assert.equal(await marker(), "#7fd3b0");
    await page.keyboard.press("Escape");
    await choices.first().waitFor({ state: "hidden" });
    assert.equal(await marker(), "#c0a4f5");
    assert.equal(await active(), "设置");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "青瓷" }).focus();
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => window.haohaochangBack()), true);
    await choices.first().waitFor({ state: "hidden" });
    assert.match(await action(), /rgb\(47, 127, 118\)/);
    await page.reload();
    await settings.waitFor();
    assert.equal(await marker(), "#8fd6c9");
    await settings.click();
    assert.equal(await active(), "青瓷");
    await page.getByRole("button", { name: "鸢尾暮色" }).focus();
    await page.setViewportSize({ width: 960, height: 540 });
    await page.screenshot({ path: results + "/preview.png" });
    assert.equal(await marker(), "#b7a5ff");
    assert.ok(
      await page
        .locator(".tv-palette")
        .evaluate((e) => e.scrollHeight === e.clientHeight),
    );
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await settings.isVisible(), false);
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS TV settings, focus, preview, local persistence, QR geometry and small-screen isolation",
  );
} finally {
  await browser.close();
}
