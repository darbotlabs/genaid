// Doodle Script uses normalized image coordinates. No image or feedback leaves the caller.
export const schema = "genaid.doodle/1";
export const palette = {
  floor: "#1ec575",
  wall: "#447dff",
  ceiling: "#ff8a30",
  object: "#ba65ed",
  opening: "#ff689c",
  ground: "#78c66e",
  roof: "#c88a53",
  sky: "#59ccee",
  region: "#ac9bff",
  map: "#50aebd",
};
export const axes = { x: "#ff626d", y: "#31cb83", z: "#52a1ff" };
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
// Separate integer label identity from color. Reserve zero for unknown and 255 for ignore.
export function shape(id, kind, name = kind) {
  if (
    !Number.isInteger(id) ||
    id < 1 ||
    id > 254 ||
    !Object.hasOwn(palette, kind)
  )
    throw RangeError("Expected a supported class and shape ID 1–254");
  const [r, g, b] = palette[kind]
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16));
  // Disjoint channel ranges within one semantic color family yield a deterministic display palette.
  let rgb = [r, g, b].map((c, k) =>
    clamp(
      c - (((id - 1) >> [0, 3, 6][k]) & [7, 7, 3][k]) * [3, 4, 5][k],
      0,
      255,
    ),
  );
  return {
    id,
    kind,
    name,
    color: "#" + rgb.map((c) => c.toString(16).padStart(2, "0")).join(""),
    alpha: 0.2 + ((id * 7) % 11) * 0.018,
    state: "proposed",
  };
}
export function create(source) {
  return { schema, source, axes, shapes: [], strokes: [], history: [] };
}
export function addShape(doc, kind, label) {
  let used = new Set(doc.shapes.map((s) => s.id)),
    colors = new Set(doc.shapes.map((s) => s.color));
  let id = 1;
  while (used.has(id)) id++;
  const sh = shape(id, kind, label);
  let n = parseInt(sh.color.slice(1), 16);
  while (colors.has(sh.color)) {
    n = (n + 1) % 0x1000000;
    sh.color = "#" + n.toString(16).padStart(6, "0");
  }
  doc.shapes.push(sh);
  return sh;
}
export function stroke(doc, id, points, width = 0.014, origin = "human") {
  let s = doc.shapes.find((x) => x.id === id);
  if (
    !s ||
    !(width > 0 && width <= 1) ||
    !points.length ||
    !points.every(
      (p) =>
        p.length === 2 &&
        p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1),
    )
  )
    throw RangeError("Invalid stroke");
  let event = { id, width, points: points.map((p) => p.slice()), origin };
  doc.strokes.push(event);
  s.state = "edited";
  return event;
}
export function simplify(ps, eps = 0.004) {
  if (ps.length < 3) return ps.slice();
  let [a, b] = ps[0],
    [u, v] = ps.at(-1);
  u -= a;
  v -= b;
  let best = eps,
    index = -1;
  for (let i = 1; i < ps.length - 1; i++) {
    let x = ps[i][0] - a,
      y = ps[i][1] - b,
      t = clamp((x * u + y * v) / (u * u + v * v || 1), 0, 1),
      d = Math.hypot(x - t * u, y - t * v);
    if (d > best) {
      best = d;
      index = i;
    }
  }
  if (index < 0) return [ps[0], ps.at(-1)];
  return [
    ...simplify(ps.slice(0, index + 1), eps).slice(0, -1),
    ...simplify(ps.slice(index), eps),
  ];
}
export function identify(ps) {
  let path = ps
    .slice(1)
    .reduce(
      (sum, p, i) => sum + Math.hypot(p[0] - ps[i][0], p[1] - ps[i][1]),
      0,
    );
  let gap = Math.hypot(ps[0][0] - ps.at(-1)[0], ps[0][1] - ps.at(-1)[1]);
  if (path < 0.01) return "point";
  if (gap / path > 0.94) return "line";
  if (gap / path > 0.1) return "scribble";
  let simple = simplify(ps, 0.012),
    turns = simple.length - 1;
  if (turns === 4) return "quadrilateral";
  if (turns === 3) return "triangle";
  let a = 0;
  for (let i = 0; i < ps.length; i++) {
    let [x, y] = ps[i],
      [u, v] = ps[(i + 1) % ps.length];
    a += x * v - u * y;
  }
  return Math.abs(2 * Math.PI * a) / (path * path) > 0.75 ? "oval" : "scribble";
}
function polygon(points, w, h, put) {
  let ps = points.map(([x, y]) => [x * w, y * h]);
  for (let y = 0; y < h; y++) {
    let xs = [];
    for (let i = 0; i < ps.length; i++) {
      let [a, b] = ps[i],
        [u, v] = ps[(i + 1) % ps.length];
      if (b > y + 0.5 !== v > y + 0.5)
        xs.push(a + ((u - a) * (y + 0.5 - b)) / (v - b));
    }
    xs.sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i += 2)
      for (
        let x = Math.max(0, Math.round(xs[i - 1]));
        x < Math.min(w, Math.round(xs[i]));
        x++
      )
        put(y * w + x);
  }
}
export function ink(labels, w, h, s) {
  const r = Math.max(1, (s.width * Math.min(w, h)) / 2);
  function paint(x, y) {
    for (
      let j = Math.max(0, Math.floor(y - r));
      j <= Math.min(h - 1, y + r);
      j++
    )
      for (
        let i = Math.max(0, Math.floor(x - r));
        i <= Math.min(w - 1, x + r);
        i++
      )
        if ((i - x) ** 2 + (j - y) ** 2 <= r * r) labels[j * w + i] = s.id;
  }
  for (let i = 0; i < s.points.length; i++) {
    let [a, b] = s.points[Math.max(0, i - 1)],
      [x, y] = s.points[i],
      n = Math.max(1, Math.ceil(Math.hypot((x - a) * w, (y - b) * h)));
    for (let j = 0; j <= n; j++)
      paint(
        (a + ((x - a) * j) / n) * (w - 1),
        (b + ((y - b) * j) / n) * (h - 1),
      );
  }
  if (["triangle", "quadrilateral", "oval"].includes(identify(s.points)))
    polygon(s.points, w, h, (i) => (labels[i] = s.id));
}
// Multi-source geodesic distance. Strong image edges cost more than a step within a surface.
// A finite reach keeps an isolated scribble from claiming an entire image.
export function trace(doc, rgba, w, h, prior = null) {
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 1 ||
    h < 1 ||
    w * h > 4e6 ||
    rgba.length !== 4 * w * h ||
    (prior && prior.length !== w * h)
  )
    throw RangeError("Invalid image grid");
  const n = w * h,
    out = new Uint8Array(n),
    cost = new Float32Array(n).fill(Infinity),
    seeds = new Uint8Array(n);
  let reach = Math.max(10, Math.min(w, h) * 0.42);
  for (let s of doc.shapes)
    if (s.polygon) polygon(s.polygon, w, h, (i) => (out[i] = s.id));
  if (prior) out.set(prior);
  for (let s of doc.strokes) if (s.origin !== "reference") ink(seeds, w, h, s);
  const queue = [],
    pending = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (seeds[i]) {
      out[i] = seeds[i];
      cost[i] = 0;
      queue.push(i);
      pending[i] = 1;
    } else if (out[i]) cost[i] = reach * 0.36;
  }
  function relax(i, j) {
    if (seeds[j] || out[j] === 255) return;
    let a = 4 * i,
      b = 4 * j;
    let delta =
      (Math.abs(rgba[a] - rgba[b]) +
        Math.abs(rgba[a + 1] - rgba[b + 1]) +
        Math.abs(rgba[a + 2] - rgba[b + 2])) /
      3;
    let d = cost[i] + 1 + Math.min(38, delta * delta * 0.006);
    if (d >= reach || d >= cost[j] - 0.0001) return;
    out[j] = out[i];
    cost[j] = d;
    if (!pending[j]) {
      queue.push(j);
      pending[j] = 1;
    }
  }
  for (let k = 0; k < queue.length; k++) {
    let i = queue[k];
    pending[i] = 0;
    if (i % w) relax(i, i - 1);
    if (i % w !== w - 1) relax(i, i + 1);
    if (i >= w) relax(i, i - w);
    if (i < n - w) relax(i, i + w);
  }
  return out;
}
// Follow oriented edges, so concavities and holes survive export.
export function contours(mask, w, h) {
  let edges = new Map(),
    width = w + 1,
    loops = [];
  function edge(id, a, b) {
    let k = id * 1e8 + a;
    if (!edges.has(k)) edges.set(k, []);
    edges.get(k).push(b);
  }
  for (let i = 0; i < w * h; i++) {
    let id = mask[i];
    if (!id || id === 255) continue;
    let x = i % w,
      y = (i / w) | 0,
      k = y * width + x;
    if (y === 0 || mask[i - w] !== id) edge(id, k, k + 1);
    if (x === w - 1 || mask[i + 1] !== id) edge(id, k + 1, k + 1 + width);
    if (y === h - 1 || mask[i + w] !== id) edge(id, k + width + 1, k + width);
    if (x === 0 || mask[i - 1] !== id) edge(id, k + width, k);
  }
  for (let [key, ends] of edges) {
    let id = Math.floor(key / 1e8),
      start = key % 1e8;
    while (ends.length) {
      let path = [],
        p = start;
      do {
        path.push([(p % width) / w, Math.floor(p / width) / h]);
        p = edges.get(id * 1e8 + p).pop();
      } while (p !== start);
      if (path.length >= 4)
        loops.push({ id, points: simplify([...path, path[0]], 0.0035) });
    }
  }
  return loops;
}
export function encode(mask) {
  let a = [];
  for (let i = 0; i < mask.length;) {
    let j = i + 1;
    while (mask[i] === mask[j] && j < mask.length) j++;
    a.push(mask[i], j - i);
    i = j;
  }
  return a;
}
export function decode(a, n) {
  let r = new Uint8Array(n),
    k = 0;
  for (let i = 0; i < a.length; i += 2) {
    let c = a[i + 1];
    if (
      !Number.isInteger(c) ||
      c < 1 ||
      k + c > n ||
      !Number.isInteger(a[i]) ||
      a[i] < 0 ||
      a[i] > 255
    )
      throw RangeError("Invalid label run");
    r.fill(a[i], k, k + c);
    k += c;
  }
  if (k !== n) throw RangeError("Incomplete mask");
  return r;
}
// Fit class colors only from human examples. Preserve sample counts across photos.
export function teach(model, doc, rgba, w, h) {
  const seed = new Uint8Array(w * h),
    byId = new Map(doc.shapes.map((s) => [s.id, s.kind]));
  for (let s of doc.strokes) if (s.origin === "human") ink(seed, w, h, s);
  for (let i = 0; i < seed.length; i++)
    if (byId.has(seed[i])) {
      let key = byId.get(seed[i]),
        p = (model[key] ??= { count: 0, rgb: [0, 0, 0], y: 0 });
      p.count++;
      for (let j = 0; j < 3; j++)
        p.rgb[j] += (rgba[i * 4 + j] - p.rgb[j]) / p.count;
      p.y += (((i / w) | 0) / h - p.y) / p.count;
    }
  return model;
}
export function suggest(model, rgb, y) {
  let best = 1.32,
    result = null;
  for (let [kind, s] of Object.entries(model)) {
    let d = Math.hypot(
      ...s.rgb.map((v, i) => (v - rgb[i]) / 72),
      (y - s.y) * 3,
    );
    if (d < best) {
      best = d;
      result = kind;
    }
  }
  return result;
}
export function feedback(doc, mask, width, height) {
  return {
    ...doc,
    strokes: doc.strokes.map((s) => ({ ...s, gesture: identify(s.points) })),
    grid: { width, height, rle: encode(mask) },
    paths: contours(mask, width, height),
    geometry: "unverified",
  };
}
