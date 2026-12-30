---
title: DoodleScript
description: Evidence-bound visual feedback using colored doodles instead of ratings.
---

DoodleScript is a dependency-free browser/Node visual-feedback contract. Draw on a source photo instead of voting thumbs up or down. The editor holds the source in memory and does not upload it. Draw green for the floor, blue or cyan for the two wall directions, orange for the ceiling, and purple for objects. The selected axis is an annotation category, not a surveyed orientation. Each photo has 254 stable semantic slots; hue, lightness and alpha provide variation within the role.

- Slot IDs 1–254 map exactly to Unicode Braille U+2801–U+28FE (one 8-bit glyph per slot).
- 0 means untouched and 255 means conflicting human labels; neither may become a tag.
- The image's SHA-256 (original bytes) and decoded native dimensions bind annotations to a source. Import checks both when the source is supplied.
- Additions return immutable snapshots; raw, normalized [x,y] strokes keep their author and human/algorithm provenance.
- Brush marks are direct 2D observations. Explicit human contours fill their enclosed image region. The convex envelope of an open scribble is a **candidate**, disabled in the default raster. Inferred masks never replace human evidence. No rating or quality score is stored.
- All masks are source-relative image-space labels, not measured 3D coordinates, depth maps, structural confirmation, or model training data. Model proposals and physical reconstruction require separate review.

## Local developer sample

From the GenAID workspace root:

~~~sh
node --test packages/sample/src/doodlescript.test.mjs
~~~

Serve the workspace with any local static HTTP server (HTTPS or localhost is needed for Web Crypto), then open `packages/sample/src/doodlescript/demo.html`. Select an image, draw marks, add named slots and export JSON; load that JSON against exactly the same source image to continue. The "Inferred envelopes" switch previews only candidate 2D masks.

## GenAID review adapter

The script `packages/sample/genaid/doodlescript/review.genai.mjs` follows the existing sample-script layout. Select one exported JSON document in the GenAID runner. By default it writes `doodlescript/review-packet.json` locally without a provider call. The optional `modelReview=true` variable sends the annotation packet (not source image bytes) to the configured model and stores the returned proposals separately in `doodlescript/model-proposals.json`. Nothing is imported as a human mark or automatically learned. No model is used for the deterministic tests.

## Portable ESM

~~~js
import { createDocument, addTag, addStroke, rasterize, reviewPacket } from "./index.mjs"
let doc = createDocument({ sha256: "a".repeat(64), width: 1320, height: 863 })
doc = addTag(doc, { id: 1, label: "Floor", axis: "floor" })
doc = addStroke(doc, {
    tagId: 1,
    author: "human-reviewer",
    authorKind: "human",
    points: [[.20,.75], [.55,.80], [.82,.85]]
})
const mask = rasterize(doc, 660, 432) // human evidence only by default
const packet = reviewPacket(doc)
~~~

The hash and dimensions above are synthetic examples only. Use `sha256Bytes`/ `assertSourceBytes` on actual image bytes. The schema `packages/sample/src/doodlescript/schema.json` declares the wire shape; runtime validation additionally enforces tag-to-glyph identity, unique tag/stroke IDs, valid references, nondegenerate explicit contours, stale-source checks and bounded processing.

Calibrated Realtor/BitSplat integrations can retain this exact packet beside ray/plane or depth evidence. Reject absent pose, invalid intersections, occlusion, or excessive residuals. A green floor mark is never sufficient evidence on its own to certify a floor plane, extend measured wood beyond the image, or erase an unknown gap.

