import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { frameAt, motionURL, motions, renderAmeibao } from "../public/js/ameibao.js";
import { pose } from "../public/room/scene.js";

test("角色每组动作都有完整、带透明通道且适合移动端的 WebP 图集", async () => {
  const names = await readdir(new URL("../public/room/", import.meta.url));
  assert.deepEqual(names.filter(n => n.startsWith("bao-")).sort(),
    Object.keys(motions).map(n => "bao-" + n + ".webp").sort());
  for (const [name, {frames, ms}] of Object.entries(motions)) {
    const data = await readFile(new URL(motionURL(name)));
    assert.equal(data.toString("ascii", 8, 16), "WEBPVP8X", name);
    assert.ok(data[20] & 0x10, name);
    const width = data.readUIntLE(24, 3) + 1;
    const height = data.readUIntLE(27, 3) + 1;
    assert.equal(width, height * frames, name);
    assert.ok(width <= 4096 && frames >= 12 && ms > 0, name);
    assert.equal(frameAt(name, 1), frames - 1);
    assert.equal(frameAt(name, 0), 0);
  }
});

test("移动与步态同相，打招呼暂时接管动作，睡前只打一次哈欠", () => {
  for (const [gait, clip] of [["walk","walk"],["inch","slide"],["leap","leap"]]) {
    const journey = { gait, duration: 2000, cycles: 2 };
    assert.deepEqual(pose("home", 1250, journey, 0), { name: clip, phase: .25 });
    assert.deepEqual(pose("home", 1250, journey, motions.wave.ms/2), { name: "wave", phase: .5 });
    assert.equal(pose("home", 1000, journey, 0).phase, 0);
  }
  assert.equal(pose("nap", motions.yawn.ms - 1).name, "yawn");
  assert.deepEqual(pose("nap", motions.yawn.ms + motions.nap.ms), {name:"nap",phase:0});
  assert.equal(pose("book", motions.book.ms + 200).phase, 1);
  assert.equal(pose("stove", motions.stove.ms).phase, 0);
});

test("两处取柴、抛柴和投喂庆祝使用各自的动画", () => {
  for (const target of ["wood","logs"]) {
    assert.deepEqual(pose(target, motions.reach.ms / 2), { name:"reach", phase:.5 });
  }
  assert.equal(pose("feed", 610).name, "fridge");
  assert.ok(Math.abs(pose("feed", 610).phase - .5) < .05);
  const container = {};
  renderAmeibao(container, "bellyRoll");
  assert.match(container.innerHTML, /bao-roll\.webp/);
  renderAmeibao(container, "happyFed");
  assert.match(container.innerHTML, /bao-smile\.webp/);
});
