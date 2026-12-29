import { test } from "node:test";
import assert from "node:assert/strict";
import { newPast, moved, target, stepped } from "../mods/file-transfer/past.js";

test("goes back and forward as a browser does, and up when there is nothing to go back to", () => {
  const past = newPast();
  let at = "/a";
  const go = (to) => { moved(past, at, to); at = to; };
  const step = (way, parent) => { const to = target(past, way, parent); if (to !== null) { stepped(past, way, at, to); at = to; } return to; };
  go("/a/b"); go("/a/b/c"); go("/a/b/c");
  assert.equal(step("back", "x"), "/a/b");
  assert.equal(step("back", "x"), "/a");
  assert.equal(step("back", "/"), "/");
  assert.equal(step("back", null), null);
  assert.deepEqual([step("forward"), step("forward"), step("forward"), step("forward")], ["/a", "/a/b", "/a/b/c", null]);
  // Another folder ends the way forward.
  step("back"); go("/z");
  assert.equal(target(past, "forward", "/"), null);
  // A folder that is gone is skipped by the next press.
  stepped(past, "back", at, null);
  assert.equal(target(past, "back", "/"), "/a");
  for (let i = 0; i < 300; i++) go(`/${i}`);
  assert.equal(past.back.length, 100);
});
