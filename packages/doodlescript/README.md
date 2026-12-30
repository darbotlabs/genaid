# Doodle Script

Teach with marks instead of votes. The module is browser-compatible ESM with zero runtime dependencies. Its feedback record keeps strokes, suggested regions, and human trace confirmations separate. Run `node --test packages/doodlescript/test.mjs` from the repository root.

```js
import {create,addShape,stroke,trace,feedback,teach} from "./index.mjs"
const doc=create({key:"capture-01"})
const floor=addShape(doc,"floor","Floor by the window")
stroke(doc,floor.id,[[.25,.84],[.34,.81],[.30,.88]])
const rgba=ctx.getImageData(0,0,width,height).data
const labels=trace(doc,rgba,width,height)
const record=feedback(doc,labels,width,height)
const examples=teach({},doc,rgba,width,height)
```

Use the original image coordinate system with normalized x right and y down. Physical axis colors are separate from surface labels. The positive shape IDs 1–254 are local to a photo. Zero is unknown and 255 is ignored. Preserve the exact source, its identifiers, and original marks. Colors are for display and are never used as keys. The grid contains alternating label and length in row-major order. Trace paths can have holes. Render loops with the even-odd fill rule. The raster mask is authoritative at its stated resolution.

A point, line, scribble, oval or polygon seeds local color-aware propagation. Closed simple shapes also supply interior samples. Use propose.mjs to initialize 30 local color clusters with weak position and image-label priors, then pass the decoded grid to trace. These coarse proposals can be wrong. teach uses color and image height from human strokes only. Replace a photo's examples on edit to prevent double counting. Reapply suggestions only to unreviewed regions. This is local example adaptation, not neural training.

Use review.genai.mjs with an exported *.doodle.json file in a configured GenAID script runner. The optional prompt shares region IDs, classes, states and gesture kinds with the configured provider. The deterministic annotator and renderer do not need a provider.

room.mjs expects relative OpenCV cameras and a plane in the same local frame. Stereo records contain 16 little-endian floats per sample starting with XYZ, RGB in the unit interval, opacity and three axes. Supply source and wood ImageData plus a source-sized mask, an ID-to-class map, and a width and height. roomRender retains separate counts for holes, stereo, projected colors, and extrapolated material. Set savePoints to export binary PLY through ply. Positions have no absolute scale unless separately established. Material repeats and hidden boundaries are assumptions. Never open a collision portal based on a photo mark alone. Local RGB filling cannot establish unseen structure.
