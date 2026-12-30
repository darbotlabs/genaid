// Each room lives in its calibration frame. Floor offset has local units, never metres.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.sqrt(dot(a, a));
const unit = (a) => a.map((x) => x / norm(a));
const cross = ([x, y, z], [a, b, c]) => [
  y * c - z * b,
  z * a - x * c,
  x * b - y * a,
];
const mix = (a, b, t) => a.map((v, i) => v + b[i] * t);
const clamp = (v, l, h) => Math.max(l, Math.min(h, v));
const wrap = (x) => x - Math.floor(x);
export function support(cam, plane) {
  let down = unit(plane.normal),
    height = plane.offset / norm(plane.normal) - dot(down, cam.center);
  if (!(height > 0)) throw Error("No positive camera height");
  let right = unit(cross(down, cam.R[2])),
    forward = unit(cross(right, down));
  return { height, down, right, forward };
}
export function ray(cam, x, y) {
  let u = (x * cam.width - cam.K[0][2]) / cam.K[0][0],
    v = (y * cam.height - cam.K[1][2]) / cam.K[1][1];
  return cam.R[2].map((a, i) => a + cam.R[0][i] * u + cam.R[1][i] * v);
}
export function floorSample(cam, plane, x, y) {
  let b = support(cam, plane),
    r = ray(cam, x, y),
    d = dot(r, b.down);
  if (d < 0.001) return null;
  return mix(cam.center, r, b.height / d);
}
// Align the repeated material with the floor seam direction. Width is relative to camera height.
export function roomRender({
  cam,
  plane,
  stereo,
  source,
  wood,
  mask,
  classes,
  w,
  h,
  yaw = 0,
  pitch = 0,
  zoom = 1,
  style = "composite",
  plank = 0.083,
  savePoints = false,
}) {
  let { height: H, down: D, right: L, forward: F } = support(cam, plane);
  let x = cam.R[0],
    y = cam.R[1],
    z = cam.R[2];
  const rot = (a, b, t) =>
    a.map((v, i) => v * Math.cos(t) + b[i] * Math.sin(t));
  let Z = rot(z, x, yaw),
    X = rot(x, z, -yaw),
    Y = rot(y, Z, -pitch);
  Z = rot(Z, y, pitch);
  let n = w * h,
    rgba = new Uint8ClampedArray(n * 4),
    labels = new Uint8Array(n),
    origin = new Uint8Array(n),
    depth = new Float32Array(n).fill(Infinity);
  let pts = savePoints ? new Float32Array(n * 3) : null;
  let f = ((cam.K[0][0] * w) / cam.width) * zoom,
    fx = cam.K[0][0] / cam.width,
    fy = cam.K[1][1] / cam.height;
  let seam = unit(mix(F, L, 0.17)),
    across = unit(cross(D, seam));
  const raw = style === "stereo";
  if (!raw)
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        let k = j * w + i,
          idx = k * 4;
        let u = (i + 0.5 - w / 2) / f,
          v = (j + 0.5 - h / 2) / f;
        let d = [
          Z[0] + X[0] * u + Y[0] * v,
          Z[1] + X[1] * u + Y[1] * v,
          Z[2] + X[2] * u + Y[2] * v,
        ];
        let a = dot(d, L),
          b = dot(d, F),
          c = dot(d, D),
          t = dot(d, z);
        let px = 0.5 + (fx * dot(d, x)) / t,
          py = 0.5 + (fy * dot(d, y)) / t;
        let visible = t > 0.001 && px >= 0 && px < 1 && py >= 0 && py < 1;
        let id = visible
            ? mask[
                ((py * source.height) | 0) * source.width +
                  ((px * source.width) | 0)
              ]
            : 0,
          kind = classes[id];
        let floor = c > 0 ? H / c : Infinity,
          ceiling = c < 0 ? (-0.97 * H) / c : Infinity,
          wall = Math.min(
            (1.63 * H) / Math.abs(a),
            ((b > 0 ? 2.4 : 0.92) * H) / Math.abs(b),
          ),
          r = Math.min(wall, ceiling, floor);
        if (kind === "floor" && floor < 4 * H) r = floor;
        if (kind === "ceiling" && ceiling < 4 * H) r = ceiling;
        if (kind === "wall" || kind === "opening") r = Math.min(wall, 4 * H);
        if (kind === "object") r *= 0.86;
        let col,
          ind = 0;
        if (visible) {
          col = source.data;
          ind =
            4 *
            (((py * source.height) | 0) * source.width +
              ((px * source.width) | 0));
        }
        if (!visible || !col || col[ind] + col[ind + 1] + col[ind + 2] < 16) {
          if (r === floor) {
            let acrossPlanks = (dot(d, across) * r) / H / plank,
              along = (dot(d, seam) * r) / H;
            let tx = wrap(acrossPlanks * 0.5),
              ty = wrap(
                along / (plank * 3.47) + Math.floor(acrossPlanks / 2) * 0.37,
              );
            ind =
              4 *
              (((ty * wood.height) | 0) * wood.width + ((tx * wood.width) | 0));
            col = wood.data;
          } else {
            let shade = clamp(1 - (r / H) * 0.057, 0.6, 1);
            col =
              r === ceiling
                ? [228, 224, 217]
                : c * r > H * 0.93
                  ? [213, 209, 200]
                  : [177 * shade, 171 * shade, 161 * shade];
            ind = 0;
          }
          origin[k] = 3;
        } else origin[k] = 2;
        if (pts)
          for (let l = 0; l < 3; l++) pts[k * 3 + l] = cam.center[l] + r * d[l];
        labels[k] = id;
        for (let l = 0; l < 3; l++) rgba[idx + l] = col[ind + l];
        rgba[idx + 3] = 255;
      }
  // The full stereo input is always processed at its original sample density.
  if (style !== "fill")
    for (let j = 0; j < stereo.length; j += 16) {
      let p = [
          stereo[j] - cam.center[0],
          stereo[j + 1] - cam.center[1],
          stereo[j + 2] - cam.center[2],
        ],
        dist = dot(p, Z);
      if (dist < 0.01) continue;
      let i = Math.floor(w / 2 + (f * dot(p, X)) / dist),
        r = Math.floor(h / 2 + (f * dot(p, Y)) / dist);
      if (i < 0 || i >= w || r < 0 || r >= h) continue;
      let radius = clamp(Math.round(w / 700), 0, 2);
      for (
        let yy = Math.max(r - radius, 0);
        yy <= Math.min(h - 1, r + radius);
        yy++
      )
        for (
          let xx = Math.max(i - radius, 0);
          xx <= Math.min(w - 1, i + radius);
          xx++
        ) {
          let k = yy * w + xx;
          if (depth[k] <= dist) continue;
          depth[k] = dist;
          origin[k] = 1;
          for (let l = 0; l < 3; l++) rgba[4 * k + l] = 255 * stereo[j + 3 + l];
          rgba[4 * k + 3] = 255;
        }
    }
  let counts = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) counts[origin[i]]++;
  return { rgba, labels, origin, counts, pts, w, h };
}
export function ply(stereo, fill) {
  if (stereo.length % 16 || !fill.pts)
    throw Error("Expected full stereo and projected samples");
  const N = stereo.length / 16,
    rows = N + fill.counts[2] + fill.counts[3];
  let head = new TextEncoder().encode(
    [
      "ply",
      "format binary_little_endian 1.0",
      "comment unscaled local frame; provenance 1 stereo 2 projected 3 extrapolated",
      "element vertex " + rows,
      "property float x",
      "property float y",
      "property float z",
      "property uchar red",
      "property uchar green",
      "property uchar blue",
      "property uchar provenance",
      "property uchar shape_id",
      "end_header",
      "",
    ].join("\n"),
  );
  const out = new Uint8Array(head.length + rows * 17);
  out.set(head);
  const v = new DataView(out.buffer);
  let p = head.length;
  function push(pos, j, rgb, k, mult, kind, label) {
    for (let l = 0; l < 3; l++) {
      v.setFloat32(p, pos[j + l], true);
      p += 4;
    }
    for (let l = 0; l < 3; l++)
      out[p++] = clamp(Math.round(rgb[k + l] * mult), 0, 255);
    out[p++] = kind;
    out[p++] = label;
  }
  for (let i = 0; i < N; i++)
    push(stereo, i * 16, stereo, i * 16 + 3, 255, 1, 0);
  for (let i = 0; i < fill.origin.length; i++)
    if (fill.origin[i] > 1)
      push(
        fill.pts,
        i * 3,
        fill.rgba,
        i * 4,
        1,
        fill.origin[i],
        fill.labels[i],
      );
  return out;
}
