/**
 * DoodleScript v1: evidence-bound visual feedback, no ranking or geometry claims.
 * Browser / Node ESM, no dependencies.
 */
export const VERSION = "doodlescript/1"
export const AXES = Object.freeze({
    floor: 130, "wall-x": 224, "wall-y": 190, ceiling: 26, object: 285, other: 354,
})
export const MASK = Object.freeze({ untouched: 0, conflict: 255, maxTag: 254 })
const MAX_POINTS = 4096
const MAX_STROKES = 4096
const MAX_RASTER = 16777216
const MAX_TOTAL_POINTS = 65536
const MAX_RASTER_WORK = 80000000
const exactKeys = (obj, keys) => Object.keys(obj).length === keys.length && keys.every(key=>Object.hasOwn(obj,key))
const SHA = /^[0-9a-f]{64}$/
const assert = (ok, msg) => { if (!ok) throw new TypeError(msg) }
const finite = v => typeof v === "number" && Number.isFinite(v)
const unit = v => finite(v) && v >= 0 && v <= 1
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max
const idOK = id => int(id, 1, MASK.maxTag)
const labelOK = v => typeof v === "string" && v.trim().length > 0 && v.length <= 160
const freeze = doc => {
    Object.freeze(doc.source)
    for (const tag of doc.tags) Object.freeze(tag)
    for (const stroke of doc.strokes) {
        for (const p of stroke.points) Object.freeze(p)
        Object.freeze(stroke.points)
        Object.freeze(stroke)
    }
    Object.freeze(doc.tags)
    Object.freeze(doc.strokes)
    return Object.freeze(doc)
}
const clonePoint = p => [p[0], p[1]]
const same = (a,b) => a[0] === b[0] && a[1] === b[1]
export function glyphForId(id) {
    assert(idOK(id), "tag ID must be 1..254")
    return String.fromCodePoint(0x2800 + id)
}
export function idForGlyph(glyph) {
    assert(typeof glyph === "string" && [...glyph].length === 1, "one Braille glyph required")
    const id = glyph.codePointAt(0) - 0x2800
    assert(idOK(id), "reserved or invalid glyph")
    return id
}
/** Deterministic unique hue/lightness pair within each axis, with adjustable alpha.
 * The glyph/ID, not rendered RGB, is the semantic identity.
 */
export function paletteColor(tag) {
    assert(tag && idOK(tag.id) && Object.hasOwn(AXES, tag.axis), "invalid tag")
    const n = tag.id - 1
    const hue = (AXES[tag.axis] - 7.5 + (n % 16) * 1 + 360) % 360
    const saturation = 76
    const lightness = 36 + Math.floor(n / 16) * 1.8
    const alpha = Number((0.30 + (n % 8) * 0.06).toFixed(2))
    return Object.freeze({
        hue, saturation, lightness, alpha,
        css: "hsla(" + hue + ", " + saturation + "%, " + lightness + "%, " + alpha + ")",
        solid: "hsl(" + hue + ", " + saturation + "%, " + lightness + "%)",
        glyph: glyphForId(tag.id),
    })
}
export async function sha256Bytes(bytes) {
    assert(bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes), "source bytes required")
    const digest = await crypto.subtle.digest("SHA-256", bytes)
    return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("")
}
function validSource(source) {
    return source && typeof source === "object" && exactKeys(source,["sha256","width","height"]) && typeof source.sha256 === "string" && SHA.test(source.sha256)
        && int(source.width, 1, 1000000) && int(source.height, 1, 1000000)
}
export function createDocument(source) {
    assert(validSource(source), "immutable source SHA-256 and positive native width/height required")
    return freeze({ version: VERSION, source: {sha256:source.sha256,width:source.width,height:source.height}, tags: [], strokes: [] })
}
export function assertSource(doc, source) {
    validateDocument(doc)
    assert(validSource(source), "invalid source")
    assert(doc.source.sha256 === source.sha256 && doc.source.width === source.width &&
        doc.source.height === source.height, "source mismatch: stale digest or dimensions")
    return true
}
export async function assertSourceBytes(doc, bytes, width, height) {
    return assertSource(doc, { sha256: await sha256Bytes(bytes), width, height })
}
function validTag(tag) {
    return tag && exactKeys(tag,["id","label","axis","glyph"]) && idOK(tag.id) && labelOK(tag.label)
        && Object.hasOwn(AXES, tag.axis)
        && tag.glyph === glyphForId(tag.id)
}
function validPoint(p) { return Array.isArray(p) && p.length === 2 && unit(p[0]) && unit(p[1]) }
function validStroke(s) {
    return s && exactKeys(s,["strokeId","tagId","mode","authorKind","author","brushRadius","points"]) && typeof s.strokeId === "string" && /^[a-zA-Z0-9._:-]{1,120}$/.test(s.strokeId)
        && idOK(s.tagId) && ["brush","contour"].includes(s.mode)
        && ["human","algorithm"].includes(s.authorKind)
        && labelOK(s.author)
        && finite(s.brushRadius) && s.brushRadius > 0 && s.brushRadius <= 0.25
        && Array.isArray(s.points) && s.points.length > 0 && s.points.length <= MAX_POINTS
        && s.points.every(validPoint)
        && (s.mode !== "contour" || nonzeroHull(s.points))
}
export function validateDocument(doc) {
    assert(doc && exactKeys(doc,["version","source","tags","strokes"]) && doc.version === VERSION && validSource(doc.source), "invalid DoodleScript version or source")
    assert(Array.isArray(doc.tags) && doc.tags.length <= MASK.maxTag, "invalid tag list")
    const ids = new Set()
    for (const t of doc.tags) {
        assert(validTag(t) && !ids.has(t.id), "duplicate or invalid tag/glyph")
        ids.add(t.id)
    }
    assert(Array.isArray(doc.strokes) && doc.strokes.length <= MAX_STROKES, "invalid stroke list")
    const strokes = new Set(); let totalPoints=0
    for (const s of doc.strokes) {
        assert(validStroke(s) && ids.has(s.tagId) && !strokes.has(s.strokeId), "invalid stroke, tag reference or duplicate stroke")
        strokes.add(s.strokeId); totalPoints+=s.points.length
        assert(totalPoints<=MAX_TOTAL_POINTS, "document point budget exceeded")
    }
    return true
}
function copy(doc) {
    return {version: VERSION, source: {...doc.source}, tags: doc.tags.map(t=>({...t})),
        strokes: doc.strokes.map(s=>({...s,points:s.points.map(clonePoint)}))}
}
export function addTag(doc, tag) {
    validateDocument(doc)
    assert(tag && idOK(tag.id) && labelOK(tag.label) && Object.hasOwn(AXES,tag.axis), "invalid tag")
    assert(!doc.tags.some(t=>t.id===tag.id), "tag ID already assigned")
    const next = copy(doc)
    next.tags.push({id:tag.id,label:tag.label.trim(),axis:tag.axis,glyph:glyphForId(tag.id)})
    validateDocument(next)
    return freeze(next)
}
export function addStroke(doc, input) {
    validateDocument(doc)
    assert(input && Array.isArray(input.points) && input.points.every(validPoint), "invalid points")
    let strokeId = input.strokeId
    if (strokeId === undefined) {
        let number = doc.strokes.length + 1
        while (doc.strokes.some(s=>s.strokeId==="stroke-"+number)) number++
        strokeId = "stroke-"+number
    }
    // Explicit fields prevent imported ranking/claimed depth properties from slipping into event.
    const stroke = {strokeId,tagId:input.tagId,mode:input.mode??"brush",
        authorKind:input.authorKind??"human",author:input.author??"local-editor",
        brushRadius:input.brushRadius??0.012,points:input.points.map(clonePoint)}
    assert(validStroke(stroke), "invalid stroke")
    const next = copy(doc); next.strokes.push(stroke); validateDocument(next)
    return freeze(next)
}
export function serializeDocument(doc) { validateDocument(doc); return JSON.stringify(copy(doc), null, 2) }
export function parseDocument(json, source) {
    assert(typeof json === "string" && json.length <= 64*1024*1024, "invalid or oversized document")
    const doc = JSON.parse(json)
    validateDocument(doc)
    if (source !== undefined) assertSource(doc, source)
    return freeze(copy(doc))
}
function cross(o,a,b) { return (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0]) }
function hull(points) {
    const sorted = points.map(clonePoint).sort((a,b)=>a[0]-b[0]||a[1]-b[1])
    const distinct = sorted.filter((p,i)=>i===0||!same(p,sorted[i-1]))
    if(distinct.length<3)return distinct
    const half = p => { const h=[]; for (const v of p) { while(h.length>=2 && cross(h.at(-2),h.at(-1),v)<=0)h.pop();h.push(v) }return h }
    return [...half(distinct).slice(0,-1), ...half([...distinct].reverse()).slice(0,-1)]
}
function nonzeroHull(points) { return hull(points).length>=3 }
function stripDistance(p,a,b){
    const dx=b[0]-a[0],dy=b[1]-a[1],den=dx*dx+dy*dy
    const t=den?Math.min(1,Math.max(0,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/den)):0
    return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy)
}
function simplify(points,tolerance) {
    // Iterative Douglas-Peucker: bounded stack, no recursive overflow.
    if(points.length<3)return points.map(clonePoint)
    const keep=new Uint8Array(points.length);keep[0]=keep[points.length-1]=1
    const work=[[0,points.length-1]]
    while(work.length){
        const [a,b]=work.pop();let max=tolerance,iMax=-1
        for(let i=a+1;i<b;i++){const d=stripDistance(points[i],points[a],points[b]);if(d>max){max=d;iMax=i}}
        if(iMax>=0){keep[iMax]=1;work.push([a,iMax],[iMax,b])}
    }
    return points.filter((_,i)=>keep[i]).map(clonePoint)
}
/** A free scribble's convex envelope is only an inferred 2D proposal.
 * The raw points are never overwritten. Explicit contours use even-odd fill.
 */
export function traceStroke(stroke, {tolerance=0.002}={}) {
    assert(validStroke(stroke)&&finite(tolerance)&&tolerance>=0&&tolerance<=0.05, "invalid trace request")
    const path=simplify(stroke.points,tolerance)
    const polygon=stroke.mode==="contour" ? stroke.points.map(clonePoint) : hull(path)
    const present=nonzeroHull(polygon)
    return {
        strokeId:stroke.strokeId,tagId:stroke.tagId,path,
        polygon:present?polygon:[],
        status:!present?"insufficient":stroke.mode==="contour"&&stroke.authorKind==="human"?"human-contour":"inferred",
        dimensionality:"image-2d",
    }
}
function drawStroke(s,w,h,visit) {
    const radius=s.brushRadius*Math.min(w,h)
    const pts=s.points.map(p=>[p[0]*w,p[1]*h])
    for(let i=0;i<pts.length;i++){
        const a=pts[Math.max(0,i-1)], b=pts[i]
        const x0=Math.max(0,Math.floor(Math.min(a[0],b[0])-radius)), x1=Math.min(w-1,Math.ceil(Math.max(a[0],b[0])+radius))
        const y0=Math.max(0,Math.floor(Math.min(a[1],b[1])-radius)), y1=Math.min(h-1,Math.ceil(Math.max(a[1],b[1])+radius))
        for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)
            if(stripDistance([x+.5,y+.5],a,b)<=radius)visit(y*w+x,s.tagId)
    }
}
function fillPolygon(poly,w,h,id,visit) {
    if(poly.length<3)return
    const p=poly.map(q=>[q[0]*w,q[1]*h])
    const y0=Math.max(0,Math.floor(Math.min(...p.map(q=>q[1])))), y1=Math.min(h-1,Math.ceil(Math.max(...p.map(q=>q[1]))))
    for(let y=y0;y<=y1;y++){
        const ys=y+.5, crossing=[]
        for(let i=0,j=p.length-1;i<p.length;j=i++){
            const a=p[j],b=p[i]
            if((a[1]>ys)!==(b[1]>ys))crossing.push(a[0]+(ys-a[1])*(b[0]-a[0])/(b[1]-a[1]))
        }
        crossing.sort((a,b)=>a-b)
        for(let i=0;i+1<crossing.length;i+=2){
            const x0=Math.max(0,Math.ceil(crossing[i]-.5)),x1=Math.min(w-1,Math.ceil(crossing[i+1]-.5)-1)
            for(let x=x0;x<=x1;x++)visit(y*w+x,id)
        }
    }
}
function labelAt(mask,index,id){ if(mask[index]===0)mask[index]=id;else if(mask[index]!==id)mask[index]=MASK.conflict }
/** Separate layers: directly drawn human strokes, human contour regions, algorithmic hypotheses.
 * Conflict is 255 rather than last-writer-wins. Inferred labels never overwrite observed human marks.
 */
export function rasterize(doc,width=doc.source.width,height=doc.source.height,{includeInferred=false}={}) {
    validateDocument(doc)
    assert(int(width,1,8192)&&int(height,1,8192)&&width*height<=MAX_RASTER,"raster size exceeds bounded budget")
    let work=0
    for(const s of doc.strokes){
        const r=s.brushRadius*Math.min(width,height)
        for(let i=0;i<s.points.length;i++){
            const a=s.points[Math.max(0,i-1)],b=s.points[i]
            work += Math.min(width,Math.ceil(Math.abs(a[0]-b[0])*width+2*r+2)) *
                    Math.min(height,Math.ceil(Math.abs(a[1]-b[1])*height+2*r+2))
        }
        if(s.mode==="contour" || includeInferred)work+=width*height + height*s.points.length
        assert(work<=MAX_RASTER_WORK,"raster work exceeds budget; reduce preview dimensions")
    }
    const observed=new Uint8Array(width*height), contours=new Uint8Array(observed.length), inferred=new Uint8Array(observed.length)
    for(const s of doc.strokes){
        const strokeMask=s.authorKind==="human"?observed:inferred
        drawStroke(s,width,height,(i,id)=>labelAt(strokeMask,i,id))
        const t=traceStroke(s)
        if(t.status==="human-contour")fillPolygon(t.polygon,width,height,s.tagId,(i,id)=>labelAt(contours,i,id))
        else if(includeInferred&&t.status==="inferred")fillPolygon(t.polygon,width,height,s.tagId,(i,id)=>labelAt(inferred,i,id))
    }
    const labels=new Uint8Array(observed.length)
    for(let i=0;i<labels.length;i++){
        if(observed[i])labelAt(labels,i,observed[i])
        if(contours[i])labelAt(labels,i,contours[i])
        if(includeInferred&&!labels[i])labels[i]=inferred[i]
    }
    return {width,height,labels,observed,contours,inferred}
}
/** Safe agent handoff. Context only; no model training, ranking or 3D alignment asserted. */
export function reviewPacket(doc) {
    validateDocument(doc)
    return {protocol:VERSION,source:{...doc.source},tags:doc.tags.map(t=>({...t,color:paletteColor(t)})),
        strokes:doc.strokes.map(s=>({...s,points:s.points.map(clonePoint),trace:traceStroke(s)})),
        evidenceBoundary:"image-space feedback only; inferred envelopes need review; no metric or 3D correspondence"}
}

