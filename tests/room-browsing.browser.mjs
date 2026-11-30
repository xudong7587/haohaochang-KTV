import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "playwright";
import { matchesInitials } from "../shared/initials.js";
const fixture = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from 'react';import{createRoot}from'react-dom/client';import{LyricsSettings}from'/src/library/lyrics-settings.jsx';import'/src/style.css';
window.saved=null;createRoot(document.getElementById('root')).render(React.createElement('main',{className:'admin',style:{padding:24}},React.createElement(LyricsSettings,{request:async(url,body)=>{if(body)window.saved=body;return {font:'sans-serif',size:48,color:'#ffd66e'};},notify:message=>window.notice=message})));
</script></body></html>`;
const server = await createServer({
  configFile: false,
  plugins: [
    react(),
    {
      name: "lyrics-fixture",
      configureServer(vite) {
        vite.middlewares.use("/lyrics-fixture", async (req, res, next) => {
          try {
            res.setHeader("Content-Type", "text/html");
            res.end(await vite.transformIndexHtml("/lyrics-fixture", fixture));
          } catch (e) {
            next(e);
          }
        });
      },
    },
  ],
  server: { host: "127.0.0.1", port: 0, watch: null },
});
await server.listen();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
    }),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const base = "http://127.0.0.1:" + server.httpServer.address().port;
  await page.goto(base + "/lyrics-fixture");
  const current = page.locator(".lyrics-preview-frame strong");
  await current.waitFor();
  const before = await current.boundingBox();
  await page.getByRole("slider", { name: "歌词大小", exact: true }).fill("70");
  await page.getByRole("slider", { name: "垂直位置", exact: true }).fill("75");
  await page.getByRole("slider", { name: "水平位置", exact: true }).fill("55");
  await page.waitForFunction(
    () =>
      getComputedStyle(
        document.querySelector(".lyrics-scene"),
      ).getPropertyValue("--lyrics-y") === "75%",
  );
  const after = await current.boundingBox();
  assert.ok(after.height > before.height);
  assert.ok(after.y > before.y);
  await page.getByRole("button", { name: "保存字幕设置" }).click();
  assert.deepEqual(
    await page.evaluate(() => [saved.size, saved.x, saved.y]),
    [70, 55, 75],
  );
  await mkdir("test-results/room-browsing", { recursive: true });
  await page.screenshot({
    path: "test-results/room-browsing/lyrics-preview.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: "test-results/room-browsing/lyrics-preview-mobile.png",
    fullPage: true,
  });
  const songs = [
    {
      id: "qing",
      title: "青花瓷",
      artist: "周杰伦",
      status: "ready",
      mode: "original",
    },
    {
      id: "dao",
      title: "稻香",
      artist: "周杰伦",
      status: "ready",
      mode: "original",
    },
  ];
  const focusSongs = Array.from({ length: 30 }, (_, index) => ({
    id: `focus-song-${index}`,
    title: `Focus test ${index}`,
    artist: "测试歌手",
    status: "ready",
    mode: "original",
  }));
  let queued = [];
  const randomRequests = [];
  await page.route("**/api/**", (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    let data = {};
    if (path === "/api/events")
      return route.fulfill({
        contentType: "text/event-stream",
        body:
          "data: " +
          JSON.stringify({
            queue: [],
            pending: [],
            playback: { paused: true },
          }) +
          "\n\n",
      });
    if (path === "/api/state")
      data = { queue: [], pending: [], playback: { paused: true } };
    if (path === "/api/songs")
      data = [...songs, ...focusSongs].filter((s) =>
        matchesInitials(s.title, url.searchParams.get("initials")),
      );
    if (path === "/api/artists")
      data = [
        { id: "zhou", artist: "周杰伦", count: 2 },
        { id: "lin", artist: "林俊杰", count: 1 },
      ].filter((s) =>
        matchesInitials(s.artist, url.searchParams.get("initials")),
      );
    if (path === "/api/queue") {
      queued.push(req.postDataJSON().songId);
      data = { queue: [], pending: [], playback: { paused: true } };
    }
    if (path === "/api/playlist") data = [{ ...songs[0], plays: 2 }];
    if (path === "/api/queue/random") {
      randomRequests.push(req.postDataJSON().count);
      data = { added: 1 };
    }
    if (path === "/api/artist-profile")
      data = { id: "zhou", artist: "周杰伦", count: 2, songs };
    if (path === "/api/join") data = { url: base + "/mobile#fixture", qr: "" };
    return route.fulfill({ json: data });
  });
  await page.goto(base + "/mobile#fixture");
  await page.locator(".song-poster-card").first().waitFor();
  assert.equal(await page.locator(".initial-picker").count(), 0);
  assert.equal(
    await page
      .getByRole("button", { name: "选择歌曲 青花瓷", exact: true })
      .count(),
    0,
  );
  assert.equal(
    await page
      .locator(".song-poster-grid")
      .evaluate(
        (e) => getComputedStyle(e).gridTemplateColumns.split(" ").length,
      ),
    2,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  // A scanned remote token stays in that tab; /play has its own NAS login.
  await page.evaluate(() => localStorage.setItem("roomToken", "fixture"));
  await page.goto(base + "/play");
  await page.getByRole("button", { name: "歌名点歌", exact: true }).click();
  assert.equal(
    await page.getByRole("textbox", { name: "搜索歌名或歌手" }).count(),
    0,
  );
  assert.equal(await page.getByLabel("按标签筛选").count(), 0);
  await page.getByRole("button", { name: "精确搜索", exact: true }).click();
  await page.getByRole("textbox", { name: "搜索歌名或歌手" }).waitFor();
  await page.getByRole("button", { name: "精确搜索", exact: true }).click();
  assert.equal(
    await page.getByRole("textbox", { name: "搜索歌名或歌手" }).count(),
    0,
  );
  assert.equal(
    await page
      .locator(".initial-picker")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgba(0, 0, 0, 0)",
  );

  await page.getByRole("button", { name: "首字母 Q", exact: true }).click();
  await page
    .getByRole("button", { name: "选择歌曲 青花瓷", exact: true })
    .waitFor();
  await page.waitForFunction(
    () => !document.querySelector('[aria-label="选择歌曲 稻香"]'),
  );
  await page
    .getByRole("button", { name: "选择歌曲 青花瓷", exact: true })
    .click();
  assert.deepEqual(queued, ["qing"]);
  await page.getByRole("button", { name: "我的歌单", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "首字母 Q" }).count(), 0);
  await page.getByRole("button", { name: "选择歌曲 青花瓷" }).click();
  assert.deepEqual(queued, ["qing", "qing"]);
  for (const count of [10, 20, 30])
    await page.getByRole("button", { name: `随机点 ${count} 首` }).click();
  assert.deepEqual(randomRequests, [10, 20, 30]);
  await page.getByRole("button", { name: "歌星点歌", exact: true }).click();
  await page.getByRole("button", { name: "首字母 Z", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".artist-card").length === 1,
  );
  for (const size of [{width:1280,height:900},{width:390,height:844},{width:844,height:390}]) {
    await page.setViewportSize(size);
    const geometry = await page.locator(".artist-card").evaluate((card) => {
      const photo = card.querySelector(".artist-card-photo");
      const a=card.getBoundingClientRect(), b=photo.getBoundingClientRect();
      return {top:b.top-a.top,left:b.left-a.left,right:a.right-b.right,bottom:a.bottom-b.bottom,width:b.width,height:b.height};
    });
    assert.ok(geometry.top <= 1.1 && geometry.left <= 1.1 && geometry.right <= 1.1 && geometry.bottom <= 1.1, JSON.stringify(geometry));
    assert.ok(Math.abs(geometry.width / geometry.height - 1.5) < 0.02, JSON.stringify(geometry));
  }
  await page.setViewportSize({width:1280,height:900});
  await page.screenshot({
    path: "test-results/room-browsing/initials-play.png",
    fullPage: true,
  });
  await page.locator(".artist-card").click();
  await page.locator(".artist-library-wall").waitFor();
  await checkRoomFocus(page);
  assert.equal(
    await page.getByRole("button", { name: "热更新", exact: true }).count(),
    0,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Room browsing: initials filter, direct enqueue, minimal focus scrolling, artist detail, static lyric preview, save and mobile input layout passed",
  );
} finally {
  await browser.close();
  await server.close();
}

async function checkRoomFocus(page) {
  await page.getByRole("button", { name: "歌名点歌", exact: true }).click();
  const cards = page.locator(".song-search-grid .song-poster-card");
  await cards.nth(30).waitFor();
  const rows = await cards.evaluateAll((items) => {
    const positions = [...new Set(items.map((card) => card.offsetTop))];
    const indices = positions.slice(0, 3).map((top) =>
      items.findIndex((card) => card.offsetTop === top),
    );
    const secondBottom = items[indices[1]].getBoundingClientRect().bottom;
    const main = items[0].closest("main");
    // Clip the third row, with the complete second row just inside the viewport.
    main.style.bottom = `${innerHeight - Math.ceil(secondBottom) - 2}px`;
    main.scrollTop = 0;
    return indices;
  });
  const scroll = () => page.locator("main").evaluate((main) => main.scrollTop);
  await cards.nth(rows[0]).locator("button").first().focus();
  assert.equal(await scroll(), 0);
  await page.keyboard.press("ArrowDown");
  assert.equal(await cards.nth(rows[1]).locator(":focus").count(), 1);
  assert.equal(await scroll(), 0, "A complete second row stays in place");
  const clipped = await cards.nth(rows[2]).evaluate((card) => {
    const main = card.closest("main");
    return card.getBoundingClientRect().bottom - main.getBoundingClientRect().bottom;
  });
  await page.keyboard.press("ArrowDown");
  assert.equal(await cards.nth(rows[2]).locator(":focus").count(), 1);
  assert.ok(clipped > 0 && Math.abs(await scroll() - clipped) <= 1,
    "The third row scrolls only as far as necessary");
  await page.keyboard.press("ArrowUp");
  assert.equal(await cards.nth(rows[1]).locator(":focus").count(), 1);
  assert.ok(Math.abs(await scroll() - clipped) <= 1);
}
