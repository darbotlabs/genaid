import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { AXES, MASK, createDocument, addTag, addStroke, validateDocument, serializeDocument, parseDocument, assertSource, assertSourceBytes, glyphForId, idForGlyph, paletteColor, traceStroke, rasterize, reviewPacket } from "./doodlescript/index.mjs"

const bytes = new TextEncoder().encode("fixture bytes only: not a property photo")
const source = {sha256:createHash("sha256").update(bytes).digest("hex"),width:100,height:100}
const base = () => addTag(addTag(createDocument(source),{id:1,label:"Floor",axis:"floor"}),{id:2,label:"Wall",axis:"wall-x"})
const p = (x,y) => y*100+x

test("254 stable Unicode Braille identifiers and distinct palette colors across all axis assignments",()=>{
    const glyphs=new Set(), colors=new Set()
    for(let id=1;id<=254;id++){
        const glyph=glyphForId(id);glyphs.add(glyph);assert.equal(idForGlyph(glyph),id)
        for(const axis of Object.keys(AXES)){const color=paletteColor({id,axis});assert.ok(!colors.has(color.css));colors.add(color.css)}
    }
    assert.equal(glyphs.size,254);assert.equal(colors.size,254*Object.keys(AXES).length)
    for(const bad of [0,255,-1,256,1.5])assert.throws(()=>glyphForId(bad))
    assert.throws(()=>idForGlyph("\u2800"));assert.throws(()=>idForGlyph("\u28ff"))
})
test("palette preserves screenshot axis conventions",()=>{
    assert.ok(paletteColor({id:1,axis:"floor"}).hue>100)
    assert.ok(paletteColor({id:1,axis:"wall-x"}).hue>210)
    assert.ok(paletteColor({id:1,axis:"wall-y"}).hue>175)
    assert.ok(paletteColor({id:1,axis:"ceiling"}).hue<40)
    assert.ok(paletteColor({id:1,axis:"object"}).hue>270)
})
test("immutable source, tags, strokes, no mutation and stable author",()=>{
    const b=base(),points=[[0,0],[1,1]]
    const next=addStroke(b,{tagId:1,points,author:"tester",authorKind:"human",brushRadius:.025})
    points[0][0]=.5
    assert.deepEqual(next.strokes[0].points,[[0,0],[1,1]])
    assert.equal(b.strokes.length,0);assert.ok(Object.isFrozen(next.strokes[0].points[0]))
    assert.throws(()=>addTag(next,{id:1,label:"rename",axis:"object"}))
    const serialized=serializeDocument(next)
    assert.deepEqual(parseDocument(serialized,source),next)
    assert.equal(reviewPacket(next).strokes[0].author,"tester")
})
test("source bytes, immutable digest, and stale dimensions reject",async()=>{
    assert.equal(await assertSourceBytes(base(),bytes,100,100),true)
    await assert.rejects(assertSourceBytes(base(),new Uint8Array([1]),100,100))
    assert.throws(()=>assertSource(base(),{...source,width:101}))
    assert.throws(()=>parseDocument(serializeDocument(base()),{...source,sha256:"1".repeat(64)}))
})
test("schema rejects stale, reserved and duplicate identifiers, unknown shapes, hidden ranking and depth claims",()=>{
    const b=base()
    assert.throws(()=>addTag(b,{id:255,label:"Reserved",axis:"floor"}))
    assert.throws(()=>addTag(b,{id:13,label:"Unknown",axis:"somewhere"}))
    assert.throws(()=>addStroke(b,{tagId:78,points:[[.2,.2]]}))
    assert.throws(()=>addStroke(b,{tagId:1,points:[[1.1,.1]]}))
    assert.throws(()=>addStroke(b,{tagId:1,points:[[.1,NaN]]}))
    assert.throws(()=>createDocument({...source,sha256:"fake"}))
    assert.throws(()=>validateDocument({...b,rating:1}))
    const d=JSON.parse(serializeDocument(addStroke(b,{tagId:1,points:[[.4,.4]],strokeId:"s1"})))
    assert.throws(()=>addStroke(parseDocument(JSON.stringify(d)),{tagId:1,points:[[.2,.2]],strokeId:"s1"}))
    assert.throws(()=>parseDocument(JSON.stringify({...d,strokes:[{...d.strokes[0],depth:4}]})))
    const badGlyph=JSON.parse(serializeDocument(b));badGlyph.tags[0].glyph="\u2802"
    assert.throws(()=>parseDocument(JSON.stringify(badGlyph)))
})
test("brush strokes mark only directly drawn pixels; open scribble hull explicitly inferred",()=>{
    const d=addStroke(base(),{tagId:1,points:[[.1,.1],[.9,.1],[.9,.9]],brushRadius:.01})
    const t=traceStroke(d.strokes[0]);assert.equal(t.status,"inferred");assert.equal(t.dimensionality,"image-2d")
    assert.equal(t.polygon.length,3)
    const off=rasterize(d),on=rasterize(d,100,100,{includeInferred:true})
    assert.equal(off.observed[p(50,10)],1);assert.equal(off.labels[p(60,40)],0)
    assert.equal(on.inferred[p(60,40)],1);assert.equal(on.labels[p(60,40)],1)
    assert.equal(on.observed[p(60,40)],0)
})
test("explicit human closed contour fills region separately from direct brush",()=>{
    const d=addStroke(base(),{tagId:1,mode:"contour",points:[[.2,.2],[.8,.2],[.8,.8],[.2,.8]],brushRadius:.01})
    assert.equal(traceStroke(d.strokes[0]).status,"human-contour")
    const r=rasterize(d);assert.equal(r.contours[p(50,50)],1);assert.equal(r.observed[p(50,50)],0);assert.equal(r.labels[p(50,50)],1)
    assert.equal(r.labels[p(0,0)],0)
    assert.throws(()=>addStroke(base(),{tagId:1,mode:"contour",points:[[0,0],[.5,.5],[1,1]]}))
})
test("overlapping human labels conflict, inferred never overrides observed",()=>{
    let d=addStroke(base(),{tagId:1,points:[[.2,.5],[.8,.5]],brushRadius:.03})
    d=addStroke(d,{tagId:2,points:[[.5,.2],[.5,.8]],brushRadius:.03})
    let r=rasterize(d);assert.equal(r.labels[p(50,50)],MASK.conflict)
    d=addStroke(d,{tagId:2,authorKind:"algorithm",points:[[.2,.5],[.8,.5]],brushRadius:.03})
    r=rasterize(d,100,100,{includeInferred:true})
    assert.equal(r.labels[p(30,50)],1);assert.equal(r.inferred[p(30,50)],2)
})
test("generated traces never become human observations or default labels",()=>{
    const d=addStroke(base(),{tagId:2,authorKind:"algorithm",mode:"contour",points:[[.2,.2],[.8,.2],[.8,.8]],brushRadius:.02})
    const off=rasterize(d),on=rasterize(d,100,100,{includeInferred:true})
    assert.equal(off.labels[p(30,20)],0);assert.equal(off.observed[p(30,20)],0)
    assert.equal(on.inferred[p(60,40)],2);assert.equal(on.labels[p(60,40)],2)
})
test("native bounds, rectangular raster, degenerate trace, deterministic output and work cap",()=>{
    const d=addStroke(base(),{tagId:1,points:[[0,0]],brushRadius:.05})
    assert.equal(traceStroke(d.strokes[0]).status,"insufficient")
    const a=rasterize(d,100,50),b=rasterize(d,100,50);assert.deepEqual(a,b)
    assert.equal(a.labels[0],1);assert.equal(a.labels.at(-1),0)
    assert.throws(()=>rasterize(d,8192,8192))
    const points=Array.from({length:100},(_,i)=>i%2?[1,1]:[0,0])
    const heavy=addStroke(base(),{tagId:1,points})
    assert.throws(()=>rasterize(heavy,2000,2000),/budget/)
})

test("GenAID adapter writes deterministic evidence packet, optional model result remains unreviewed", async()=>{
    const d=addStroke(base(),{tagId:1,author:"test",points:[[.2,.2],[.3,.3]]})
    let calls=0;const writes=new Map()
    globalThis.script=()=>{}
    globalThis.env={files:[{filename:"doodle.json",content:serializeDocument(d)}],vars:{}}
    globalThis.workspace={writeText:async(name,data)=>writes.set(name,JSON.parse(data))}
    globalThis.runPrompt=async()=>{calls++;return {json:{suggestion:"do not overwrite"}}}
    try{
        const script=(await import("../genaid/doodlescript/review.genai.mjs")).default
        await script()
        assert.equal(calls,0);assert.deepEqual(writes.get("doodlescript/review-packet.json").source,source)
        globalThis.env.vars.modelReview=true
        await script()
        assert.equal(calls,1)
        assert.equal(writes.get("doodlescript/model-proposals.json").status,"unreviewed-model-proposal")
        assert.deepEqual(d,parseDocument(serializeDocument(d),source))
    }finally{for(const k of ["script","env","workspace","runPrompt"])delete globalThis[k]}
})

