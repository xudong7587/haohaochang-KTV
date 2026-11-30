import test from "node:test";
import assert from "node:assert/strict";
import { revealFocusedCard } from "../src/playback/tv-navigation.js";

test("TV card focus scrolls only enough to reveal a clipped card", () => {
  const scroller = {
    scrollHeight: 1200,
    clientHeight: 500,
    clientTop: 2,
    scrollTop: 100,
    getBoundingClientRect: () => ({ top: 0, bottom: 504 }),
  };
  let bounds = { top: 322, bottom: 502 };
  const card = { getBoundingClientRect: () => bounds };
  const target = {
    closest: (selector) => (selector === "main" ? scroller : card),
  };
  revealFocusedCard(target);
  assert.equal(scroller.scrollTop, 100);
  bounds = { top: 382, bottom: 552 };
  revealFocusedCard(target);
  assert.equal(scroller.scrollTop, 150);
  bounds = { top: -48, bottom: 122 };
  revealFocusedCard(target);
  assert.equal(scroller.scrollTop, 100);
});
