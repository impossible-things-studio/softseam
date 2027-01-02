# softseam: build plan

Separate pieces (rocks, props, ground, snow, water) that grow together at their joints, live, in three.js 0.187 WebGPU + TSL. MIT. No new packages.
This is the plan as it was written before the build, so every cost in it is a guess. The current implementation uses a bit grid and connected formations. See [the updated guide](FORMATIONS.md) and the README for measurements.

**The one idea.** Every surface asks the same question at its world position P: "what is the joined shape here, and which pieces made it?" Because all skins evaluate the *same function of P* (same pieces, same order), two pieces agree at a joint by construction: shape, normal, colour and shade. Today that function is one exponential smooth minimum over all stones. The plan keeps the idea and changes the function: **pairwise, local, and decided by what meets what**.

## A. Build order (biggest visible gain per cost first)

**1. Pairwise local join with a material share and a profile.** Fixes: melted-wax joints, bulge, and makes culling exact. From Inigo Quilez, *smooth minimum* (quadratic version with material factor, and the gradient version).
```
join(a, b, ga, gb, w, round):                 // a,b distances; w = joint width in metres
  h = max(4w - |a-b|, 0) / (4w)               // zero outside the band: a far piece costs and changes nothing
  fillet  = min(a,b) - h*h*w                  // snow, sand: draped
  chamfer = min(min(a,b), (a+b-w)*0.7071)     // rock: a flat broken bevel, not a round one
  d = mix(chamfer, fillet, round);  m = .5*h*h; if (b<a) m = 1-m      // m = share of b
  g = normalize(mix(ga, gb, m))               // joined slope; every attribute (tone, grey, worn) mixes by m too
w = pair.width * min(sizeA,sizeB) * touch * (.5 + noise(P*pair.edge/size)) * (1 + 1.5*sat(dot(ga,gb))^4)
w = min(w, .25*min(sizeA,sizeB))              // flat contacts get a wider band, steep ones narrow (idea: realdegrees/meshblend)
```
Fold the cell's pieces in ascending id, ground last, so every skin folds in the same order (the quadratic join is not associative). Keep the exponential smooth *maximum* only inside one plane-cut stone (its worn edges), with the running-top rescale. Cost: less than today (no exp/log per piece). Start: stone+stone width .02, round .3; stone+snow .19, round 1.

**2. Near pieces from one ground grid** (section C). Fixes: every pixel reads all stones. Cost: 1 texel load + up to 4 rows; the demo's typical pixel drops from 5 stones to 1-2.

**3. Touch gate and tuck-under.** Fixes: flecks where two stones nearly touch.
```
touch[i][j] = sat(overlapDepth(i,j) / (.5*w0))    // CPU, on move, N x N bytes; 0 = not touching = never joined, so no webbing across a gap
vertex: lift = -g*d  only if other >= 0            // skins meet at the joint's middle line, they never share a surface
        if (other < 0) p -= nOwn * min(-other, w)  // buried part sinks deeper instead of lying under the neighbour's fillet
```
A join then grows as a dragged stone presses in. Cost: one byte load per neighbour.

**4. The edge is decided by detail height, not by a threshold.** Fixes: the even little wave at a stone's foot; grit and snow fill cracks first. From A. Mishkinis, *Advanced terrain texture splatting* (formula rewritten).
```
ha = ownDetail(P)   // 0 in cracks and pits, 1 on worn edges and facets' high spots (reuse the rock's own noise)
hb = fillDetail(P)  // the arriving material's own lumps
top = max(ha + 1-v, hb + v) - depth                    // v = share of the arriving material (m, or the climb cover); depth .2
cover = max(hb+v-top,0) / (max(ha+1-v-top,0) + max(hb+v-top,0))
```
Feed v with two noise scales (3 and 14 per piece size) so the line has long and short waves. Cost: no new reads.

**5. Deposits obey wind, overhang and size** (snow, sand). Fixes: patchy caps on small stones; flat-looking banks. Built from an earlier version of ours (lee side and overhang already there); the scour hollow and the tail are new.
```
u = dot(normalize(gWide.xz), windTo.xz)     // +1 lee, -1 windward; gWide = the stone's shape without its edges
w *= mix(pair.windward, pair.lee, smoothstep(-.6,.9,u)) * mix(pair.over, 1, smoothstep(-.4,.1,gWide.y))
groundY += -pair.scour*S*sat(-u)*exp(-dStone/(.35*S)) + .5*pair.width*S*sat(u)^2*exp(-dStone/(1.5*S))   // hollow in front, tail behind
dGround = (P.y - groundY) * nGround.y       // a height is not a distance: scale by the slope
cap = mix(perPixel(gWide.y + noise), perPiece(hash(id) < exposure), smoothstep(3*capT, 1.5*capT, S))    // a small stone is capped whole or not at all
```
**6. Joint dressing from the distance to the other piece `o`** (already computed). Fixes: joints that read as paint, not as contact.
```
shade = 1 - pair.shade * exp(-max(o,0)/(pair.shadeR*S))          // both skins read the same o at the seam: no one-sided rim
crack = (1 - smoothstep(0, pair.crack*S, |a-b|)) * step(max(a,b), 2w)   // a thin dark line with grit along the joint's middle
wet   = smoothstep(pair.wet*S*(1+.4*noise), 0, heightAboveWinner); albedo *= 1 - pair.wetDark*wet; rough = mix(rough,.3,wet)
```
**7. Any mesh through a baked distance brick** (section D). Cost: one 3D fetch per mesh neighbour per pixel; none for the piece's own skin.

**8. Calm edges without TAA** (section E, last trap). Cost: a few derivatives.

**Skip:** screen-space seam passes (MeshBlend / MeshFuse style; we tried one: 1-3 px bands, sandy dither without TAA); virtual textures (the ground height texture already is ours); tessellation or displacement of the joint; a world-wide distance volume (pieces move); jump-flood bakes on the GPU; generalized winding numbers; cross-fading two rock textures (cover the joint with a fill instead).

## B. Material pairs (plain data; lengths are x the smaller piece's size S)

| pair | width | profile, round | wins | climb | lee / windward | over | scour | edge (scale/S, amp) | wet (band, dark) | shade (amount, radius) | crack | grit | tint |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **stone+snow** | .19 | fillet 1 | snow | .10 | 2.2 / .45 | .35 | .08 | 3 & 14, .5 | .04, .20 | .25, .12 | 0 | 0 | .42 .53 .80 (blue shade) |
| **stone+stone** | .02 | chamfer .3 | none | 0 | 1 / 1 | 1 | 0 | 9, .6 | 0 | .55, .10 | .006 | .5 in .05 | .90 .88 .85 |
| stone+water | 0 | crease | none | 0 | - | - | 0 | 20, .5 (foam) | .06, .45 | .15, .05 | 0 | foam line .03 | dark, glossy |
| stone+soil | .08 | fillet .8 | soil | .06 | 1.2 / .9 | .6 | 0 | 6, .7 | .03, .15 | .45, .08 | 0 | .5 in .10 | soil's |
| stone+sand | .14 | fillet 1 | sand | .10 | 1.8 / .6 | .4 | .06 | 5, .4 | 0 | .30, .10 | 0 | .2 | sand's |
| stone+moss | .03 | fillet .5 | moss | .25, up-faces and shade side only | 1 / 1 | .2 | 0 | 12, .9 | .05, .10 | .20, .06 | 0 | 0 | moss's |
| wood+snow | .12 | fillet 1 | snow | .08 | 2.0 / .5 | .3 | .05 | 4, .4 | .03, .25 | .25, .10 | 0 | 0 | as stone+snow |
| wood+stone | .01 | crease | none | 0 | 1 / 1 | 1 | 0 | 8, .4 | 0 | .60, .06 | .004 | .2 in .03 | dust |

`wins`: whose look covers the joint band. `none` = each keeps its own and a third fill (grit, dust, foam) sits in the crease. Wood grain is never blended into stone. Two stones tagged as one `group` use chamfer .05, no shade, no crack: one rock. The demo needs the first two rows; water is third.

## C. How a pixel finds its near pieces (one scheme, 5-60 pieces)

One RGBA8 grid over the ground's xz, cell = half a typical piece, e.g. 64 x 64 = 16 KB. Each cell holds up to 4 piece ids, ascending. Rebuilt on the CPU only when a piece moves: a piece enters every cell its bounds touch, inflated by its widest joint plus half a cell (60 pieces: well under a millisecond, guess). Skins and ground read the same cell, so both sides of a joint get the same list in the same order; with the local join of step 1 a piece left out is one that could not matter. On overflow keep the 4 nearest the cell's middle and warn in dev.
Piece data sits in one RGBA32F texture read with `textureLoad` (no filtering needed): row = planes, then position, quaternion, uniform scale, size, material, brick index. A dragged piece rewrites one row. P goes into the piece's own space (`rotate(q*, P - c) / s`), distances come back times s. No non-uniform scale.

## D. The any-mesh distance brick

- **Bake once per unique mesh, at load, on the CPU, in the piece's own space.** Box = bounds + 15 %. 32^3 voxels (24^3 for small props). Narrow band only: each triangle visits the voxels within 4 voxels of its box and keeps the smallest exact point-to-triangle distance; everything else is clamped to +-band. Guess: under 100 ms for 5k triangles.
- **Sign:** parity of crossings along each of the three axes per voxel column, majority vote (needs a mostly closed mesh; the vote forgives small holes). Method after the three-mesh-bvh SDF example (closest point for size, side for sign); no code taken.
- **Store RGBA8: rgb = direction away from the closest point (the gradient, exact at bake), a = distance / band.** One trilinear fetch gives distance and slope; no finite differences. 131 KB per unique mesh.
- **One 3D atlas for all bricks** (e.g. 256 x 256 x 32 = 64 bricks, 8 MB; instances share a brick). WGSL has no arrays of textures and only 16 sampled textures per stage, so many textures cannot be indexed per pixel. Clamp uvw half a texel inside the brick; outside the box add the distance to the box.
- **Hiding the error (about a third of a voxel, 1 % of S):** a mesh piece never reads its own brick: on its own skin its distance is the `lift` its vertex was moved by and its normal is its own mesh normal, so only *neighbours* see the brick (this also avoids Unreal's "reads zero against itself" trap). Joint width never under 1.5 voxels of the coarser piece; edge noise coarser than a voxel; the height-decided edge of step 4 on top.

## E. Traps

- **Normals under displacement:** never mesh or derivative normals on a moved skin. Normal = the joined gradient at the pixel's world position (plane pieces), or `mix(meshNormal, gOther, m)` (mesh pieces).
- **Shadow pass:** it must use the same moved position or the bank floats over its own shadow. Check in the three 0.187 source how `positionNode` reaches the shadow material (`castShadowPositionNode` exists in recent versions; not confirmed for 0.187). One displacement step there, two in the colour pass.
- **exp overflow:** gone from the joins (polynomial). Inside a stone keep the running-top form `e = e*exp((top-up)/k) + exp((d-up)/k)`.
- **Bulge and crisp rock:** the exponential minimum fattens a stone wherever another is merely near; the local join is exact outside the band. Rock stays hard through chamfer + small width + noisy width + crack line; only deposits get a round fillet.
- **Two skins on one surface:** step 3. Where they still overlap they compute the same colour, so the fight is invisible; give the sun `normalBias` of about a quarter of the smallest width.
- **Coarse skins:** the joint's *shape* is only as fine as the triangles. Edge length near possible joints at most half the widest joint. Shading stays right regardless.
- **Edge aliasing without TAA:** every threshold becomes `smoothstep(t-s, t+s, v)` with `s = max(.75*fwidth(v), floor)`; fade a noise octave out when its wavelength is under 2 px; raise roughness by the normal's screen change (`rough^2 += min(2*(|dFdx n|^2 + |dFdy n|^2), .18)`); 4x MSAA for silhouettes; alpha-to-coverage, not blending, for a cap skin.

## F. Honest comparison

**Better than Unreal's usual answers:** the joint is real shape (a bank with a silhouette that casts and takes shadow), where virtual-texture blends and screen-space plugins only move colour. It knows what meets what (snow banks on the lee side, rock cracks, water wets) where they blend every pair the same way. Both sides agree by construction, so it is stable with no temporal AA, works behind other objects and off screen, and follows a dragged piece with nothing baked for the arrangement. Up to Unreal 5.8 we found no built-in mesh-to-mesh blend; 5.8's experimental Mesh Terrain is a true 3D terrain, not a joint blend.
**Where a browser cannot follow:** hundreds or thousands of pieces (the grid holds 4 per cell); film-dense geometry on the joint (no Nanite tessellation; our joint is as fine as the skin); thin or sharp mesh features under a voxel; skinned or non-uniformly scaled pieces; distance-field soft shadows and bounced light in the crease; blending full scanned material stacks. A commercial Blender plugin we compared against bakes one arrangement with ragged, lit-through edges; ours is cleaner and live, but today rounder than real rock, which steps 1 and 6 are there to fix.

## G. Sources

| what we take | source | licence |
|---|---|---|
| quadratic smooth minimum, material share, gradient mix, locality table | Inigo Quilez, https://iquilezles.org/articles/smin/ ; rounding/onion https://iquilezles.org/articles/distfunctions/ | articles carry no licence text; short formulas rewritten, credited |
| height-decided blend | Andrey Mishkinis, https://www.gamedeveloper.com/programming/advanced-terrain-texture-splatting | article, no open licence; idea only, rewritten |
| band width by contact angle, cap by the smaller piece, ragged outer edge with a fixed seam, priority, touch test | https://github.com/realdegrees/meshblend (`Runtime/Shaders/MeshBlend.shader`, read) | MIT; ideas moved from screen space into the field, no code |
| brick bake: closest point for size, side for sign, 3D texture + margin | https://github.com/gkjohnson/three-mesh-bvh (`example/sdfGeneration.js`, `example/utils/GenerateSDFMaterial.js`, read) | MIT; method only |
| chamfer / groove joint as an idea | Mercury, hg_sdf, https://mercury.sexy/hg_sdf/ | CC BY-NC: **not copied**; our one-line bevel is written from the geometry |
| world lookup shared by all rock shaders | The Game Bakers, https://unity.com/blog/cairn-technical-art-rendering-gameplay-rock-materials | article, idea |
| screen-space seam method (skipped) | Jack Tollenaar, https://sites.google.com/view/jack-tollenaar/mesh-seam-smoothing-blending ; Angelo Pesce, https://c0de517e.com/024_meshblend.htm ; MeshBlend thread https://forums.unrealengine.com/t/1937887 | articles |
| Unreal state | https://www.unrealengine.com/news/unreal-engine-5-7-is-now-available ; https://www.unrealengine.com/news/unreal-engine-5-8-is-now-available | - |
| lee drifts, windward erosion | https://eprints.lib.hokudai.ac.jp/repo/huscap/all/20365/2_p1119-1136.pdf ; https://en.wikipedia.org/wiki/Snowdrift | papers; evidence for the hollow around a single boulder is mixed, treat the numbers as art direction |
| limits | https://developer.mozilla.org/en-US/docs/Web/API/GPUSupportedLimits | - |

Not confirmed: any AAA studio's rock-to-rock method beyond Battlefront's terrain colour and normals on assets and Cairn; Reddit could not be read; the Wicked Engine mesh-blend shaders (MIT) that realdegrees credits were not opened.
