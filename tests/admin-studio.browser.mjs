// Run after npm run build. Use a fresh browser profile and isolated NAS data.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { createApp } from "../server/app.js";

const dir = await mkdtemp(path.join(os.tmpdir(), "ktv-admin-studio-"));
const media = path.join(dir, "media");
const password = "studio-test-password";
await mkdir(media);
const service = createApp({
  dataDir: path.join(dir, "db"),
  roots: [media],
  downloads: path.join(dir, "downloads"),
  adminToken: password,
  worker: false,
  discovery: false,
});
const server = service.app.listen(0, "127.0.0.1");
let browser;
try {
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const id = "3".repeat(24);
  service.store.db
    .prepare(
      "INSERT INTO songs(id,path,title,artist,status,mode,created) VALUES(?,?,?,?,'new','original',?)",
    )
    .run(
      id,
      path.join(media, "pending.wav"),
      "待整理测试曲",
      "测试歌手",
      Date.now(),
    );
  browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL || undefined,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const html = page.locator("html");
  const row = page.locator(`[data-song-id="${id}"]`);
  await page.goto(base + "/admin");
  await page.getByLabel("管理密码", { exact: true }).fill(password);
  await button("进入好好唱").click();
  await row.waitFor();
  assert.equal(await html.getAttribute("data-theme"), "light");
  await button("外观").click();
  await button("深色").click();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: /外观/ }).waitFor({ state: "hidden" });
  await page.reload();
  await row.waitFor();
  assert.equal(await html.getAttribute("data-theme"), "dark");

  const query = page.getByLabel("筛选曲库", { exact: true });
  await query.fill("这首歌不存在");
  await row.waitFor({ state: "hidden" });
  await button("清除筛选").click();
  assert.equal(await query.inputValue(), "");
  await row.waitFor();

  await button("添加链接").click();
  const url = page.getByLabel("添加下载链接", { exact: true });
  const draft = base + "/unsubmitted";
  await url.fill(draft);
  service.store.db
    .prepare(
      "INSERT INTO jobs(id,kind,payload,status,stage,created,error) VALUES(?,?,?,?,?,?,?)",
    )
    .run(
      "failed-import",
      "import",
      JSON.stringify({ id, title: "测试下载" }),
      "failed",
      "downloading",
      Date.now(),
      "链接不可用",
    );
  const monitor = page.getByRole("button", { name: /^后台任务，/ });
  await monitor.click();
  const drawer = page.getByRole("dialog", { name: "后台任务" });
  const failure = drawer.getByText("处理失败 · 下载视频");
  await failure.waitFor();
  const filter = drawer.getByPlaceholder("搜索歌曲、歌手或任务");
  await filter.fill("没有此任务");
  await failure.waitFor({ state: "hidden" });
  await filter.fill("待整理测试曲");
  await failure.waitFor();
  await page.route("**/api/admin", (route) =>
    route.fulfill({ status: 503, json: { error: "测试中断" } }),
  );
  await button("刷新任务").click();
  await drawer.getByText(/任务刷新失败/).waitFor();
  assert.ok(await failure.isVisible());
  await page.unroute("**/api/admin");
  await button("刷新任务").click();
  await drawer.getByText(/任务刷新失败/).waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "hidden" });
  assert.ok(await monitor.evaluate((el) => document.activeElement === el));
  assert.equal(await url.inputValue(), draft);

  const dock = page.getByRole("navigation", { name: "移动导航" });
  for (const width of [
    1440, 1200, 1199, 1152, 961, 960, 835, 721, 720, 390, 320, 961, 390,
  ]) {
    await page.setViewportSize({ width, height: 844 });
    const name = width <= 960 ? "移动导航" : "主导航";
    await page.getByRole("navigation", { name, exact: true }).waitFor();
    assert.equal(await dock.isVisible(), width <= 960);
    assert.deepEqual(
      await page
        .locator(
          ".sunny-studio-top nav, .library-tiers button, .library-tiers button span",
        )
        .evaluateAll((nodes) =>
          nodes
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.textContent),
        ),
      [],
      `clipped navigation at ${width}px`,
    );
    if (width <= 720) {
      for (const name of ["添加链接", "刷新列表", "开始整理", "编辑歌曲"]) {
        const box = await button(name).boundingBox();
        assert.ok(
          box?.width >= 44 && box.height >= 44,
          `small touch target for ${name} at ${width}px`,
        );
      }
      const edit = await button("编辑歌曲").boundingBox();
      const organize = await button("开始整理").boundingBox();
      assert.ok(organize.x + organize.width <= edit.x);
      assert.equal(organize.y, edit.y, `wrapped actions at ${width}px`);
    }
    assert.equal(await url.inputValue(), draft, `lost draft at ${width}px`);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `page overflow at ${width}px`,
    );
  }
  const more = dock.getByRole("button", { name: "更多", exact: true });
  await more.click();
  await button("PC 整理器").click();
  await page.getByRole("region", { name: "PC 连接和负载" }).waitFor();
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("adminToken")),
    null,
  );
  await more.click();
  await button("设置与任务").click();
  await page
    .getByRole("heading", { name: "设置与任务", exact: true })
    .waitFor();
  assert.equal(await more.getAttribute("aria-current"), "page");
  await dock.getByRole("button", { name: "曲库管理", exact: true }).click();
  await row.waitFor();

  // Reuse this origin, cookie and saved dark theme to catch CSS or JS leakage.
  await page.goto(base + "/play");
  await page.locator(".web-room .video-stage").waitFor();
  assert.equal(await html.getAttribute("data-material"), null);
  assert.equal(
    await html.evaluate((el) =>
      getComputedStyle(el).getPropertyValue("--sunny-glass-user-opacity"),
    ),
    "",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Admin Studio passed: login, theme, filters, task drawer and recovery, draft, PC status, mobile navigation and /play isolation.",
  );
} finally {
  await browser?.close();
  await service.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
}
