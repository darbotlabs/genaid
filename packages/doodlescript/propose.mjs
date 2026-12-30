import { create, addShape, suggest, encode } from "./index.mjs";
// Image segmentation by local color clusters followed by a weak semantic prior.
// Every result is a candidate for correction. There is no classifier for object identity.
export function propose(source, rgba, w, h, tags = [], model = {}) {
  const doc = create(source),
    sx = w / 6,
    sy = h / 5,
    n = w * h,
    centers = [];
  if (rgba.length !== n * 4) throw RangeError("Expected RGBA");
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 6; x++) {
      const u = Math.floor((x + 0.5) * sx),
        v = Math.floor((y + 0.5) * sy),
        i = 4 * (v * w + u);
      centers.push([u, v, rgba[i], rgba[i + 1], rgba[i + 2]]);
    }
  let labels = new Uint8Array(n),
    dist = new Float32Array(n),
    sums;
  for (let k = 0; k < 5; k++) {
    dist.fill(Infinity);
    centers.forEach(([u, v, r, g, b], id) => {
      for (
        let y = Math.max(0, Math.floor(v - sy * 1.7));
        y < Math.min(h, v + sy * 1.7);
        y++
      )
        for (
          let x = Math.max(0, Math.floor(u - sx * 1.7));
          x < Math.min(w, u + sx * 1.7);
          x++
        ) {
          let i = y * w + x,
            j = i * 4,
            d =
              ((x - u) / sx) ** 2 +
              ((y - v) / sy) ** 2 +
              ((rgba[j] - r) ** 2 +
                (rgba[j + 1] - g) ** 2 +
                (rgba[j + 2] - b) ** 2) /
                4000;
          if (d < dist[i]) {
            dist[i] = d;
            labels[i] = id;
          }
        }
    });
    sums = centers.map(() => [0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let s = sums[labels[i]];
      s[0] += i % w;
      s[1] += (i / w) | 0;
      s[2] += rgba[i * 4];
      s[3] += rgba[i * 4 + 1];
      s[4] += rgba[i * 4 + 2];
      s[5]++;
    }
    sums.forEach((s, i) => {
      if (s[5]) centers[i] = s.slice(0, 5).map((t) => t / s[5]);
    });
  }
  const mapping = centers.map(([x, y, r, g, b], i) => {
    if (!sums[i][5]) return 0;
    let u = x / w,
      v = y / h,
      kind = "region",
      learned = suggest(model, [r, g, b], v);
    if (
      tags.some((t) =>
        [
          "diagram",
          "floor plan",
          "map",
          "parcel map",
          "conceptual inspiration image",
        ].includes(t),
      )
    )
      kind = "map";
    else if (tags.includes("indoor")) {
      kind =
        learned ||
        (v < 0.21
          ? "ceiling"
          : v > 0.77 && u > 0.12 && u < 0.88
            ? "floor"
            : v < 0.51 && Math.max(r, g, b) - Math.min(r, g, b) < 48
              ? "wall"
              : "object");
    } else if (tags.includes("outdoor") && !tags.includes("aerial")) {
      kind =
        b > r * 1.1 && v < 0.45
          ? "sky"
          : v > 0.7
            ? "ground"
            : tags.includes("roof") && v < 0.52 && u > 0.2 && u < 0.8
              ? "roof"
              : "region";
    }
    let sh = addShape(doc, kind);
    sh.center = [u, v];
    sh.area = sums[i][5];
    sh.rgb = [r, g, b].map(Math.round);
    return sh.id;
  });
  doc.tags = tags;
  doc.method = "local color clusters with semantic and position priors";
  doc.grid = {
    width: w,
    height: h,
    rle: encode(labels.map((k) => mapping[k])),
  };
  return doc;
}
