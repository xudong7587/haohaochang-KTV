import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import QRCode from "qrcode";
import { chromium } from "playwright";
import { createApp } from "../server/app.js";

const root = await mkdtemp(path.join(os.tmpdir(), "ktv-pair-browser-"));
const service = createApp({
  dataDir: path.join(root, "db"),
  roots: [path.join(root, "media")],
  worker: false,
  discovery: false,
  adminToken: "pair-test-password",
});
const server = service.app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}`;
const original = QRCode.toDataURL;
let pairingUrl;
QRCode.toDataURL = async (url, options) => {
  if (url.includes("#pair=")) pairingUrl = url;
  return original(url, options);
};
const channel = process.env.BROWSER_CHANNEL;
const browser = await chromium.launch({
  headless: true,
  ...(channel ? { channel } : {}),
});
const errors = [];
try {
  const tvContext = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  const tv = await tvContext.newPage();
  tv.on("pageerror", (e) => errors.push(e.message));
  await tv.goto(base + "/tv");
  await tv.getByAltText("扫码登录电视并点歌").waitFor();
  assert.equal(await tv.evaluate(() => window.haohaochangBack()), false);
  await mkdir("test-results/tv-pairing", { recursive: true });
  await tv.screenshot({
    path: "test-results/tv-pairing/login.png",
    fullPage: true,
  });
  const phoneContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const phone = await phoneContext.newPage();
  phone.on("pageerror", (e) => errors.push(e.message));
  // Lose both a waiting request and the first successful token response.
  let interrupted = false,
    lostToken = false,
    lostReceipt = false;
  await tv.route("**/tv-pairing/*/check", async (route) => {
    if (!interrupted) {
      interrupted = true;
      return route.abort();
    }
    const response = await route.fetch();
    if (!lostToken && (await response.json()).status === "approved") {
      lostToken = true;
      return route.abort();
    }
    await route.fulfill({ response });
  });
  await tv.route("**/tv-pairing/*/connected", async (route) => {
    if (!lostReceipt) {
      lostReceipt = true;
      return route.abort();
    }
    await route.continue();
  });
  await phone.goto(pairingUrl);
  assert.equal(
    await phone.evaluate(() => localStorage.getItem("roomToken")),
    null,
  );
  await phone.getByLabel("管理密码").fill("pair-test-password");
  await phone.getByRole("button", { name: "进入好好唱" }).click();
  await phone.getByRole("button", { name: "确认登录电视并点歌" }).click();
  await phone.getByText("等待电视回应").waitFor();
  await phone.getByText("电视已登录").waitFor();
  assert.ok(interrupted && lostToken && lostReceipt);
  await phone.getByText("今晚，唱点开心的。", { exact: true }).waitFor();
  await tv.getByRole("button", { name: "音乐现场", exact: true }).waitFor();
  assert.equal(
    await tv.evaluate(() => localStorage.getItem("roomToken")),
    service.store.get("roomToken"),
  );
  assert.ok(!(await tv.evaluate(() => sessionStorage.getItem("adminToken"))));
  assert.equal(await tv.evaluate(() => window.haohaochangBack()), false);
  await tv.getByRole("button", { name: "歌名点歌", exact: true }).click();
  assert.equal(await tv.evaluate(() => window.haohaochangBack()), true);
  await tv
    .locator("nav button.selected")
    .filter({ hasText: "音乐现场" })
    .waitFor();
  assert.equal(await tv.evaluate(() => window.haohaochangBack()), false);
  await tv.getByRole("button", { name: "扫码点歌", exact: true }).click();
  await tv.getByRole("dialog").waitFor();
  assert.equal(await tv.evaluate(() => window.haohaochangBack()), true);
  await tv.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await tv.evaluate(() => window.haohaochangBack()), false);
  await tv.reload();
  await tv.getByRole("button", { name: "音乐现场", exact: true }).waitFor();
  // A previously joined phone needs only to confirm, with no password entry.
  await tv.evaluate(() => localStorage.removeItem("roomToken"));
  await tv.reload();
  await tv.getByAltText("扫码登录电视并点歌").waitFor();
  await phone.goto(pairingUrl);
  await phone.getByRole("button", { name: "确认登录电视并点歌" }).click();
  await tv.getByRole("button", { name: "音乐现场", exact: true }).waitFor();
  await phone.getByText("电视已登录").waitFor();
  await phone.getByText("今晚，唱点开心的。", { exact: true }).waitFor();
  assert.equal(await phone.getByText(/麦克风/).count(), 0);
  const ticket = await phone.request.post(base + "/api/mic/ticket", {
    headers: { Authorization: "Bearer " + service.store.get("roomToken") },
    data: { role: "sender" },
  });
  assert.equal(ticket.status(), 404);
  // A QR scanned within a private room must never grant the default room token.
  const privateRoom = await (
    await phone.request.post(base + "/api/rooms", {
      headers: { Authorization: "Bearer " + service.store.get("roomToken") },
    })
  ).json();
  await phone.goto(base + "/control#" + privateRoom.token);
  await phone.getByText("今晚，唱点开心的。", { exact: true }).waitFor();
  await phone.setViewportSize({ width: 320, height: 640 });
  await tv.evaluate(() => localStorage.removeItem("roomToken"));
  await tv.goto(base + "/play");
  await tv.getByAltText("扫码登录电视并点歌").waitFor();
  await phone.goto(pairingUrl);
  const confirm = phone.getByRole("button", { name: "确认登录电视并点歌" });
  await confirm.waitFor();
  assert.ok(
    await phone.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await confirm.click();
  await phone.getByText("电视已登录").waitFor();
  await tv.locator(".room").filter({ hasText: privateRoom.code }).waitFor();
  assert.equal(
    await tv.evaluate(() => localStorage.getItem("roomToken")),
    null,
  );
  await tv.locator(".scan-card img").waitFor();
  for (const [width, height] of [
    [960, 540],
    [1280, 720],
    [1440, 900],
    [1920, 1080],
  ]) {
    await tv.setViewportSize({ width, height });
    const qr = await tv.locator(".scan-card img").boundingBox();
    const bar = await tv.locator(".player-bar").boundingBox();
    assert.ok(
      qr.y >= 0 && qr.y + qr.height <= bar.y,
      "QR must fit above controls at " + width,
    );
  }
  // /play used to advertise phone audio in both QR views and the player.
  await tv.getByRole("button", { name: "切换原唱伴奏" }).waitFor();
  await tv.locator(".scan-card").click();
  const dialog = tv.getByRole("dialog");
  await dialog.getByAltText("手机扫码点歌").waitFor();
  assert.equal(await tv.getByText(/麦克风/).count(), 0);
  assert.equal(await tv.locator(".microphone-receiver").count(), 0);
  await tv.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await tv.getByRole("button", { name: "全屏播放", exact: true }).click();
  await tv.getByAltText("手机扫码加入歌房").waitFor();
  assert.equal(
    await tv
      .locator(".fullscreen-join")
      .getByText(/麦克风/)
      .count(),
    0,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS TV/phone QR login, no TV admin password, persistent room login, modal/page/root back handling",
  );
} finally {
  QRCode.toDataURL = original;
  await browser.close();
  service.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await rm(root, { recursive: true, force: true });
}
