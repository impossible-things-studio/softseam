# Research: making separate scans read as one formation

January 2027. **Built from:** Wronski's Laplacian texture blending, because it shares broad tone over a wide band and never fades fine grain. That is exactly what our join got wrong.

Reddit (r/webgpu, r/threejs, r/GraphicsProgramming, r/proceduralgeneration) could not be read: the archive our tool uses was down ("technical difficulties"), and a web search returned no threads. Open item.

## Published, and used

| What | Problem it solves | How we use it | Limits | Cost | Licence |
|---|---|---|---|---|---|
| [GPU-Friendly Laplacian Texture Blending](https://jcgt.org/published/0014/01/02/), Wronski, JCGT 2025. Paper and Listing 1 read | One blend width either shows an edge or smears the grain | Broad and fine parts of a colour get different blend widths | Needs both textures at the same point. We don't have that: see "ours" | Author: 0.09 to 0.13 ms at 4K on an RTX 4090 for 4 to 7 levels | Paper CC BY-ND. Method rewritten, no code taken |
| [realdegrees/meshblend](https://github.com/realdegrees/meshblend), shader read | Hard seams between any meshes | Confirms the rule: beside a seam a surface "keeps its own detail and lighting and only shifts toward the other side's colour" | Works on the screen image: nothing off screen or behind | Several full-screen passes | MIT. Idea only |
| [GroundsJS](https://github.com/maxliebscher/GroundsJS), `nodes/moss.js`, `stone-seams.js`, `transition.js` read | Moss and dirt that look painted on | A covering fills low spots before raised ones; moss sits in joints, in some places and not in others; wet stone darkens first | Flat grounds, not free rocks | Theirs, not measured | Apache-2.0. Ideas only |
| [Quilez, smooth minimum](https://iquilezles.org/articles/smin/) | A joined shape from two distances | Already in softseam. Now it shapes the soil in the gap, no longer the rock | Rounds everything it touches | A few instructions | Formula, credited |
| [Paris et al. 2020, Modeling Rocky Scenery using Implicit Blocks](https://hal.science/hal-02926218v2) | Blocks that look broken from one mass | One table of crack directions for the whole group; cracks that stop | Convex blocks on steep faces. No joins with soil, snow or loose rock; the authors list it as future work | Offline | Method only |
| Frankot and Chellappa 1988 | A height from a normal map | Once, offline, for the moss tile | Loses slow height | None at run time | Method only |

## Covers and ice: built from

| What | Used for | Licence and credit |
|---|---|---|
| artifactgen by Nikhil Verma, `crates/artifactgen/src/moss.rs` read | Cushions with tufts on them, and an edge that ends in loose tufts | MIT. Shape rewritten in `src/cover.js` |
| The shell texturing demo by BrouxtForce, through our own snow edge in another project | The repeating block of round clumps | MIT |
| [icefall](https://github.com/metavert-io/icefall), `web/src/render/glacier.js` read | The order of an ice edge: snow, matt and frosted, blue, near black; rough .75 to .12 | MIT. Order and values, in `src/winter.js` |
| [Fox at First Light](https://github.com/poteto/grok-5-aaa-experiments), after Deliot and Belcour 2023 | Sparkles in snow and frost | MIT. Code adapted in `src/winter.js` |
| Our own ice in another project | Cracks standing in the ice as thin sheets | Ours |

Read, not used: kokedama by mrdoob (MIT; its light through the moss tips), GroundsJS `snow.js`, `cover.js`, `optics.js` (Apache-2.0), Snowflow (MIT).

Reddit was tried again in this round and was still down.

**Our own here:** the cover pushes the stone's own skin out, so its edge, outline and shade are real; the same shape is worked out again per pixel. Moss and snow are two rows of settings. Ice measures its thickness along the bent line of sight, live, against the stones and the ground, so a moved stone needs no baking.

Found while building:
- The slope of a cover must be worked out per point of the mesh. Taken from the screen it is flat in each triangle, and smooth snow shows that at once.
- A fragment shader may read 16 textures. The tone grid now lies behind the shape grid in one 3D texture.
- A search that stops at the edge of a grid cell must return a capped distance, or the jump shows as a hard line.
- What banks up at a stone's foot belongs to the ground, not to the gap between stones. Otherwise it also hangs on stones under the ice.

## Sand and desert: built from

| What | Used for | Licence and credit |
|---|---|---|
| directed-desert by Directed Games, `three/dunes-three.js` and its rock mounds read | Ripples that fork, wander and steepen on one side, the grain clumps of 3 and 9 mm, sand rubbed into a rock's foot | MIT. Rewritten as `dunes` in `src/looks.js`. Its clumps are after mrdoob's Codevember 2026 (MIT) |
| [Hesp and Smyth 2017](https://hira.hope.ac.uk/1824/1/Hesp%20and%20Smyth%202017%20%281%29.pdf), and ["Obstacle dunes"](https://rd.springer.com/referenceworkentry/10.1007/978-1-4614-9213-9_246-1) | The shape of sand behind an obstacle: a drop that tapers downwind, sides no steeper than sand can lie, a trench upwind | The idea only |
| GroundsJS `sand.js` | Dark, heavy grains left in the troughs | Apache-2.0. The idea only |

**Our own here:** directed-desert lays a ready-made mound beside each rock. `src/drift.js` works the sand out from the pieces' real shapes: each spot of ground looks upwind and asks what shelters it. So it works for any mesh, and is done again when something moves.

Found while building: sand must not be painted on a steep wall. It gives a dark ragged rim at the foot. Dust that fades upward does that job.

Reddit was still down in this round.

## Props: built from

| What | Used for | Licence and credit |
|---|---|---|
| [weathered-shaders](https://github.com/TonyFyled/weathered-shaders) by TonyFyled, its GLSL for timber, stone and metal read | The order of the layers: damp climbing from the floor in uneven runs, dirt packed into grooves, dust on what faces up, rust where iron is damp | MIT. Rewritten in TSL as `weather` in `src/props.js` |
| [Ground Blend: Mesh to Terrain](https://www.fab.com/listings/74e5afbc-02ed-4620-bae7-0389d50c4f7f) for Unreal | Soil in the crevices at the foot, a film of dust that thins out up the wall, a prop sunk a few centimetres | Paid. Its description only, the idea only |
| [A mesh blend tool on Polycount](https://forums.polycount.com/t/blending-tool-using-height-maps-and-mesh-contact/146611) | Why to use distances and not a height map: a height map only works on nearly flat ground | The idea only |

Found while building:
- A prop is often made of loose boards. Snow laid on each board splits along every gap. The cover now rises from the prop's simple shape, over the gaps.
- The simple shape must follow broken ends, but not flutes: with flutes in it, snow lies in every one of them like a stack of plates.
- Both faces at a hard edge need one shared outward direction, or the cover tears there.
- A prop brings maps of its own (colour, normal, roughness with metalness). With a photographed ground that made 17 textures, and a shader may read 16. So the earth on a prop uses the fill's soil, not the whole ground.

Reddit was still down in this round.

## What environment artists do once an object is placed

Where an object stands is up to its maker. Softseam does the work that comes after. Read for this: [1, a realistic scene in UE4](https://80.lv/articles/004adk-breakdown-realistic-environment-in-ue4), [2, rock shaders in UE4](https://80.lv/articles/setting-up-rock-shaders-in-unreal-engine-4), [3, an environment pipeline](https://www.strayspark.studio/blog/environment-art-pipeline-megascans-nanite), [4, winter environments](https://80.lv/articles/winter-environment-creation-tips-tricks/). Lines without a number are our own judgement, not from a source.

| What they do by hand | From | In softseam |
|---|---|---|
| Dirt and grime where a thing meets the ground | 1, 3 | Yes |
| Moss, snow, sand and dust on what faces up, broken up by noise | 1, 2, 4 | Yes, with a body |
| Blend materials by their height, not by a straight fade | 1, 3 | Yes |
| Runs of rain and leaks along edges | 1 | Yes, in one pattern |
| Damp near water | 2 | Yes |
| Close the gap under a thing that hovers | | Yes: `meet` |
| Bring assets from different makers to one brightness and colour | 2, 3 | Yes: `fit`. Not yet for roughness |
| Paint more or less of a layer in one spot | 1, 2, 4 | **Missing**: only `age` for a whole prop |
| Make copies of one asset differ: tint, hue, wear | 3 | **Not checked** |
| Keep detail equally sharp when a thing is scaled, and up close | 2 | **Missing** for props |
| Leaves, twigs and small plants gathering at a foot | 1 | Yes: `seam.litter()`. Not yet on top of things |
| A softer border from grass to bare ground | 1, 3 | Partly: the grass thins out |
| Leave costly layers out in the distance | 2, 3 | **Missing** |
| Bare, trodden or damp soil around a thing | | Tracks only. **Missing** |
| A thing resting on another thing: dust, shade and cover at that contact too | | Shade only. **Partly** |
| The asset's own shade and glow maps | | **Missing**: both are ignored |
| Light from the ground colouring the lower part | 3 | **Missing** |

## Softseam beside Unreal Engine

January 2027. Epic's release notes of 5.7, 5.8 and 5.9 were opened in a browser and searched: **no built-in blending of one mesh into another.** People use these:

| In Unreal | What it does | In softseam |
|---|---|---|
| [MeshBlend](https://www.fab.com/listings/1f4abe73-4cda-42db-995a-c9f8ca4790e5?lang=en), a paid plugin by Tore Lervik | Blends any opaque mesh with any other, characters too, [on the finished image](https://forums.unrealengine.com/t/meshblend-a-plugin-for-blending-meshes-landscapes-etc-in-unreal/1937887). Four sizes | Scans join in real shape, tone and moss. Props: dirt, moss and a share of each other's colour in the seam (since round 7f), and the line itself fades (round 7g). **Moving characters: missing** |
| [Runtime Virtual Textures](https://dev.epicgames.com/documentation/en-us/unreal-engine/runtime-virtual-texturing-in-unreal-engine) | A mesh takes over colour, normal and roughness of the ground. Made for things that stand still | Yes, worked out live from the shape, so things may move |
| [Nanite tessellation](https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-virtualized-geometry-in-unreal-engine) | Real relief from a height map | Covers have a body. **Relief in a thing's own texture: missing** |
| [Substrate](https://dev.epicgames.com/documentation/en-us/unreal-engine/overview-of-substrate-materials-in-unreal-engine), on by default since 5.7 | Layers on layers: varnish, fuzz, glints, light passing through, brushed metal | Layers of soil, damp, rust, cover; glints in snow. A prop keeps its varnish, cloth, glass, glow and shade map (since round 7f). **No stacking of several such layers** |
| [Decals](https://dev.epicgames.com/documentation/en-us/unreal-engine/decal-materials-in-unreal-engine) | Cracks, stains and leaks put in one spot | **Missing** |
| PCG, [production ready in 5.7](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-5-7-release-notes?application_version=5.7), scatter on the card in 5.8 | Scatter by rules | Grass, pebbles, leaves, for the foot only |

To build from, when it comes to it:
- Relief in a texture: three.js's own `parallaxOcclusionMapping` ([PR 36134](https://github.com/mrdoob/three.js/pull/36134), merged 23 December 2026 for r189; we are on r187). Or [threejs-silhouette-pom](https://github.com/SkyeShark/threejs-silhouette-pom) (MIT), which has shade inside the relief. Needs a height map: one more texture, and prop shaders are already at 16.
- Fine bumps up close: reoriented normals, [Blending in Detail](https://blog.selfshadow.com/publications/blending-in-detail/). Ours can come from the noise we already have, without a texture.
- Repeating textures: [hextile-demo](https://github.com/mmikk/hextile-demo) (MIT, handles normal maps), [Quilez](https://iquilezles.org/articles/texturerepetition/) (two reads a pixel, no licence stated).

### MeshBlend's own manual

Read 1 January 2027: [rules](https://meshblend.lervik.com/Knowledgebase/Rules%20of%20Blending.html), [sizes](https://meshblend.lervik.com/Getting%20started/Blend%20Sizes.html), [settings](https://meshblend.lervik.com/Getting%20started/Settings.html), [support](https://meshblend.lervik.com/Knowledgebase/General%20Support.html), [cost](https://meshblend.lervik.com/Knowledgebase/Performance.html).

- It works on the finished picture. Each mesh carries a number and one of four sizes (about 6, 10, 20 and 30 cm); where two sizes meet, the smaller one counts on both sides.
- The band is narrower where surfaces meet at a right angle (`SlopeFactor`), and noise breaks its edge.
- **`MinSize`: beyond 10 m the band grows with distance**, so a seam stays hidden from far away. Ours does too since round 7h, for the fading line.
- It also takes characters, plants and decals, and seams inside one mesh through a mask. Not see-through things, not forward shading, and the default setting gives up the material's own shade map.
- Cost by its own account: 0.2 to 0.4 ms at 1440p, however many meshes there are.
- It is a paid plugin with closed code: ideas only. Code to read: [realdegrees/meshblend](https://github.com/realdegrees/meshblend) (MIT, Unity). Right at the seam (3 to 12 pixels) a surface fades into the other one's own pixels, mirrored across the seam; further out it keeps its own detail and light and takes the other's colour.

[Mesh Terrain](https://dev.epicgames.com/documentation/en-us/unreal-engine/mesh-terrain-in-unreal-engine?application_version=5.8) (5.8, experimental) is for shaping ground with overhangs and tunnels, with painted layers. It builds terrain; its overview page says nothing about blending props.

Reddit could not be read.

### The fading line (`src/fade.js`): built from

No three.js version was found (GitHub and web searched, 1 January 2027; Reddit was down). Built from the blend step of [realdegrees/meshblend](https://github.com/realdegrees/meshblend) (MIT) and the mirroring of [Wicked Engine](https://github.com/turanszkij/WickedEngine) (MIT, `mesh_blendPS.hlsl`), rewritten, no code copied.
- They flood the picture to find the nearest line. Our field already gives each spot its neighbour, the distance and the direction, so only the last pixels are searched.
- Mirroring over the whole band (Wicked Engine) ran a groove between boards on up the stone. Mirror 3 to 12 pixels and take only the colour further out (realdegrees), and it is gone.
- With 4x antialiasing a pixel on the line holds a mix of both things' numbers: it has to follow its neighbour, or a dotted line stays.
- Distances are to the bare things. Sand (about 1 cm) is allowed for; snow (about 6 cm) is not, so it is off there.
- Width from far off: never under a set number of pixels, and the ragged edge goes smooth once its patches are a few pixels (both rules from realdegrees/meshblend, which uses 5 pixels; ours 10 lines of 1080). The minimum has to beat the limit for small things, or it never does anything. 2 January 2027: web searched, no three.js example; Reddit was down.

### Snow as a sheet (`src/blanket.js`): built from

[Ohlsson and Seipel 2004, Real-time Rendering of Accumulated Snow](https://ep.liu.se/ecp/013/007/ecp01307.pdf) (method only): one depth picture straight down says what lies open to the sky. They push the skin out and warn that it must be closed; a crate of loose boards isn't, and that was where our shards came from. So the sheet is made from the picture itself.
- Searched 2 January 2027: no three.js example of snow on props. Reddit was down. The thesis by Reynolds (occlusion-based snow) could not be opened.
- Gaps close by growing the heights and shrinking them back. Snow stays where it is flatter than about 48 degrees and nothing hangs over it. The pile beside a thing comes from our distances.
- One height for each spot can't show two levels at once. Where the height jumps, the sheet hangs down between them as a curtain or as threads. So where two neighbouring points are more than about 4 cm apart in height the sheet is cut, and the cut is smoothed over the points next to it. Deciding that per pixel left the edge in blocks.
- When a prop slides, its snow slides along and one sheet a frame is laid again. Only turning it lays its own sheet at once.

## A prop's whole material, and prop on prop: built from

- Material: three.js's own `MeshPhysicalNodeMaterial` (MIT). We only hide its effects under what lies on top. The two number tables (`touch`, `law`) moved from textures to storage buffers, which freed two of the 16 slots.
- Prop on prop: no three.js example found. The idea is Unreal's [DistanceToNearestSurface](https://forums.unrealengine.com/t/distancetonearestsurface-material-node/37003): dirt where things come close. There it also measures the thing itself and gives about 0; our field knows which piece is which. The colour rule is that of [realdegrees/meshblend](https://github.com/realdegrees/meshblend) (MIT, idea only). Reddit was down.
- Found while building: a film of dust that looks right on wood makes glass opaque, so glass gets a fifth of it; and glass is left out of the tone matching, it has no paint.

## One tone for props: built from

| Read | Used | Licence |
|---|---|---|
| [Xue, Agarwala, Dorsey, Rushmeier, SIGGRAPH 2012](https://graphics.cs.yale.edu/publications/understanding-and-improving-realism-image-composites), paper text read | Compare the lightest and darkest parts, not the average. Order: contrast, brightness, warmth, strength. Viewers forgave about 3 stops of brightness, 65 mired of warmth and 1 stop of strength, so a quarter of that is left alone | Method only |
| [jrosebr1/color_transfer](https://github.com/jrosebr1/color_transfer), code read | Shifting a colour's mean and spread (Reinhard 2001) | MIT. Rewritten, no code taken |

**Our own in `src/tone.js`:** the study compares a thing with its background. Here they already share one light, so a thing is compared with the other things and the soil. Matching it to snow would bleach everything. Something you call `kind: 'stone'` keeps its own colour for the most part (a fifth of the change in warmth and strength): grey is natural for stone. The colours are read on the graphics card, evenly over the mesh, because packed textures can't be read elsewhere.

## Leaves, twigs and small plants: built from

| Read | Used | Licence |
|---|---|---|
| [GroundsJS](https://github.com/maxliebscher/GroundsJS) by Max Liebscher, `src/litter/` (leaves, bed, support), code read | Curl an outline along an arc so the blade keeps its length. Let pieces travel until something stops them. Keep more in the shelter, and in patches | Apache-2.0. Written anew, no code taken, named in the file |

**Our own in `src/litter.js`:** the distance field of the objects stops the pieces, so any shape works without a list of corners. They lie on the blended ground, and the nearest ones lean against the object.
Searched, no better example found: general web and GitHub, January 2027. Reddit could not be read.

## Our own

1. **Broad tone in a small 3D grid for each scan.** A neighbour has its own UVs, so its texture can't be read at our pixel. Its broad colour can: each grid cell keeps the colour of the nearest surface point. Gaps between UV patches are left out of the average (the first version mixed their black into the seam).
2. **Fine detail as a ratio.** `own / own broad x shared broad`. A dark rock's grain stays as strong on a lighter tone, and nothing is ever blurred. 64 cells a side: 1 MB of colour and 2 MB of distance for each scan.
3. **Tone shared by nearness, over every joined neighbour.** All rocks near a point add their tone, weighted by distance. Both sides of a joint get the same sum, in any order, with three or more rocks too.
4. **The fillet belongs to the filling.** The rounded shape in a gap is soil and moss, with their own relief. The rocks keep their shape and meet in a dark crease.
5. **One climate for the whole group:** near a neighbour, near the ground, facing up. It drives moss, damp and soil on every rock.
6. **Beds and cracks in the group's frame,** so they run on from one rock into the next.

## Looked at, not used

| What | Why not now |
|---|---|
| Histogram-preserving blending (Heitz and Neyret 2018, [Burley 2019](https://www.jcgt.org/published/0008/04/02/)) | Solves averaging between copies of one texture. We no longer average fine detail at all. Worth it later against tile repeats |
| [good-meshblend](https://github.com/sotal1234/good-meshblend) (MIT with Unity parts), [mirai-meshblend](https://github.com/tomaszbk/mirai-meshblend) (MIT/Apache) | Screen or Unity terrain based; only their listings were opened |
| Unity's [Production Ready Rock](https://docs.unity3d.com/Packages/com.unity.shadergraph@17.2/manual/Shader-Graph-Sample-Production-Ready-Rock.html) | Moss on tops and large-scale detail per rock; rocks don't know each other |

## Found while building

- Moss must not count as stone when tones are shared. The mossy rock's average was green, so moving it to the group's grey turned its bare stone lilac.
- Single grains of an 8K map must not cut the edge of a moss patch: that gives pixel speckle. Clumps of 1 to 3 cm cut it and the grain only frays it.
- Soil doesn't stay in a steep gap. Moss does.
