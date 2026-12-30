import test from "node:test";
import assert from "node:assert/strict";
import {
  create,
  addShape,
  stroke,
  trace,
  feedback,
  decode,
  identify,
  teach,
  suggest,
  contours,
  palette,
} from "./index.mjs";
import { propose } from "./propose.mjs";
import { roomRender, ply, floorSample } from "./room.mjs";
const n = 48,
  buf = new Uint8Array(4 * n * n);
for (let i = 0; i < n * n; i++)
  buf.fill(i % n < 24 ? 40 : 240, i * 4, i * 4 + 4);
test("254 colors and a reserved ignore value", () => {
  for (let k of [...Object.keys(palette), null]) {
    let d = create({});
    for (let i = 0; i < 254; i++)
      addShape(d, k || Object.keys(palette)[i % 10]);
    assert.equal(new Set(d.shapes.map((s) => s.color)).size, 254);
    assert.throws(() => addShape(d, "floor"));
  }
});
test("stroke is immutable with respect to input, grows within the surface, stops at contrast", () => {
  let d = create({ key: "sample" }),
    s = addShape(d, "floor");
  let p = [
    [0.32, 0.5],
    [0.39, 0.5],
  ];
  stroke(d, s.id, p);
  p[0][0] = 1;
  let a = trace(d, buf, n, n);
  assert.equal(a[24 * n + 20], 1);
  assert.equal(a[24 * n + 25], 0);
  let msg = feedback(d, a, n, n);
  assert.deepEqual(decode(msg.grid.rle, n * n), a);
  assert.equal(d.strokes[0].points[0][0], 0.32);
  assert.equal(msg.geometry, "unverified");
  assert.throws(() => stroke(d, 1, [[1.2, 0]]));
  assert.throws(() => decode([0, 3], 4));
});
test("gestures and holes survive contour tracing", () => {
  assert.equal(
    identify([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0],
    ]),
    "quadrilateral",
  );
  assert.equal(
    identify([
      [0.4, 0.6],
      [0.9, 0.6],
    ]),
    "line",
  );
  const m = Uint8Array.from([1, 1, 1, 1, 0, 1, 1, 1, 1]);
  assert.equal(contours(m, 3, 3).length, 2);
});
test("only human samples update the local examples", () => {
  let d = create({});
  addShape(d, "wall");
  stroke(d, 1, [[0.2, 0.5]], 0.02, "reference");
  assert.deepEqual(teach({}, d, buf, n, n), {});
  stroke(d, 1, [[0.22, 0.5]]);
  assert.equal(suggest(teach({}, d, buf, n, n), [40, 40, 40], 0.5), "wall");
});
test("candidate generation is deterministic and unconfirmed", () => {
  let d = propose({}, buf, n, n, ["indoor"]);
  assert.deepEqual(d, propose({}, buf, n, n, ["indoor"]));
  assert.ok(d.shapes.every((s) => s.state === "proposed"));
  assert.ok(decode(d.grid.rle, n * n).every((v) => v > 0 && v <= 254));
});
test("screen coverage, positive intersection, raw holes and PLY provenance", () => {
  let cam = {
      K: [
        [24, 0, 24],
        [0, 24, 24],
      ],
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      width: n,
      height: n,
      center: [0, 0, 0],
    },
    plane = { normal: [0, 1, 0], offset: 2 },
    pic = { data: buf, width: n, height: n };
  let stereo = new Float32Array(16);
  stereo.set([0, 0, 1, 0.2, 0.4, 0.9]);
  let opts = {
    cam,
    plane,
    stereo,
    source: pic,
    wood: pic,
    mask: new Uint8Array(n * n),
    classes: {},
    w: n,
    h: n,
    savePoints: true,
  };
  assert.equal(floorSample(cam, plane, 0.5, 0.2), null);
  assert.equal(floorSample(cam, plane, 0.5, 0.8)[1], 2);
  assert.equal(roomRender({ ...opts, style: "stereo" }).counts[0], n * n - 1);
  for (let yaw of [-3, -2, -1, 0, 1, 2, 3]) {
    let r = roomRender({ ...opts, yaw });
    assert.equal(r.counts[0], 0);
    assert.ok(r.pts.every(Number.isFinite));
    let out = ply(stereo, r),
      h = new TextDecoder().decode(out.slice(0, 512));
    assert.match(h, /property uchar provenance/);
    assert.equal(
      out.length - h.indexOf("end_header") - 11,
      17 * (1 + r.counts[2] + r.counts[3]),
    );
  }
});
