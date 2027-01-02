# Rock formations and living ground

## Start with a meadow

This assumes a Three.js WebGPU scene, camera, initialized renderer and an array of closed rock meshes. Use one copy of Three.js throughout. The demo uses r187.

```js
import * as THREE from 'three/webgpu';
import { float } from 'three/tsl';
import { looks, softseam } from './src/softseam.js';

const meadow = looks.meadow(); // or pass { grassMap, soilMap, tile: 0.65 }
const seam = softseam( {
    size: 4,
    ground: { kind: 'meadow', height: () => float( 0 ) },
    looks: { meadow, sandstone: looks.sandstone( { spacing: 0.135, dip: 0.14 } ) },
    blend: { width: 0.12, embed: 0.025 },
    tracks: { renderer, depth: 0.027, resolution: 256 }
} );

const floor = new THREE.PlaneGeometry( 4, 4, 320, 320 ).rotateX( - Math.PI / 2 );
scene.add( seam.floor( new THREE.Mesh( floor ) ) );
for ( const mesh of rocks ) {
    scene.add( seam.add( mesh, { kind: 'sandstone', group: 'cliff' } ) );
}

const grass = seam.grass( { renderer, resolution: 224, ledges: true } );
scene.add( grass.mesh );
let dirty = true;
renderer.setAnimationLoop( () => {
    const moved = seam.update();
    if ( moved || dirty ) grass.update();
    dirty = false;
    renderer.render( scene, camera );
} );
```

Create the grass after adding the pieces. Its mesh uses world coordinates and belongs at the scene root. Rebuild it if you change the mesh set. Mark `dirty = true` when changing growth, height, layer tilt, wind, blend settings or track visibility, or after clearing tracks. Motion only needs the regular update. Wind animation runs in the vertex shader. Remove the mesh and call `grass.dispose()` when retiring the patch.

## What a contact means

Softseam samples mesh vertices against neighbouring distance fields. A contact counts when the estimated penetration exceeds `embed` times the smaller half thickness. It releases at half that threshold to avoid flickering links. Every connected component of matching group keys inherits a common coordinate frame from its largest member by scaled bounding-box volume. A bridge can link two clusters even when their ends never touch. Detaching a fragment preserves its last local copy of the pattern. A merge can visibly realign the smaller cluster. This is a procedural model of connected material, with artist-controlled geology.

- `group` defaults to the material kind. Use different keys for independent formations, or `null` for ordinary contact. Omit `blend` for the original pair rules.
- `seam.formations` reports each component's anchor, members, contact count and frame after an update. Singletons represent loose pieces.
- `seam.blendWidth.value` controls the joint relative to the smaller piece. Try 0.04 to 0.2. Surfaces facing each other get a narrower geometric blend. The two nearest surfaces contribute their colour, roughness, material height and rotated bump vectors.
- `seam.showBlend.value = 1` highlights the two-material transition. `seam.erosion.value = 0` turns off physical bed relief. The geometry stays editable and separate throughout.
- `seam.update( { reframe: true } )` starts fresh frames at current poses. Use `seam.update( { stamp: false } )` after a teleport. Both skip new tracks for that update.
- `seam.tracks.strength.value` scales the visible deformation from 0 to 1. `seam.tracks.clear()` erases the stored compression. TSL functions `seam.height( xz )` and `seam.tracks.compression( xz )` expose terrain height including tracks, before local joint displacement, and the pressure mask.

The contact graph describes detected overlap. A very narrow intersection can fall between samples. The live union keeps the source topology, so coarse triangles, opposing faces and several coincident seams can leave creases. Use evenly scaled closed meshes. Sandstone relief follows an artistic hardness field. No rigid-body settling or fracture simulation runs.

## Texturing without UVs

Set `wrapS` and `wrapT` to `THREE.RepeatWrapping` on your maps. Use `THREE.SRGBColorSpace` for colour, leave data maps linear and enable mipmaps. The demo accepts local colour images in Grass > Textures and retains them in memory for this page session.

```js
const cliff = looks.triplanar( { map, roughnessMap, heightMap, size: 0.8 } );
// Pass looks: { cliff } in softseam(), then use kind: 'cliff' on the pieces.
```

This piece look projects each map onto three planes and weights them with the surface normal. Explicit screen derivatives select mip levels across boundaries. Roughness comes from green and material height from red. The latter decides how ground fills the surface, without displacing the mesh. A custom piece look also receives `formation.p`, `formation.n` and `formation.toLocal( slope )` when blending is enabled.

The meadow projects grass and soil in world space. Transparent pixels reveal procedural colour. `meadow.scale.value` sets tile width and `meadow.growth.value` sets coverage from 0 to 1. Grass colour also tints the blades. Both ground colour and blade growth use the same slope, patch noise, shelter and compression functions. Candidate roots on the ground follow two displacement steps. Ledge candidates are sampled by triangle area and follow the piece pose. Buried or steep candidates are suppressed. Roots are approximate, so blades can clip through very thin ledges or overhangs.

The root texture stores world xyz and vigour in RGBA16F. Each active tuft has five wind-bent blades. Resolution controls the number of candidates even for bare soil. Turn off ledge generation with `ledges: false`. Tracks also use a fixed patch centred on the origin. They retain peak compression, with up to 64 intervals per movement. Use shorter updates for very fast or thin objects.

## Imported rocks with their own UV maps

Pass a `surface` callback to `seam.add` to keep original colour and roughness away from contacts. Supply an optional world-space normal. The piece's ordinary look provides the shared surface inside the joint. The meadow can still cover either surface.

```js
import { cameraWorldMatrix, float, normalMap, texture, vec2, vec4 } from 'three/tsl';

seam.add( mesh, {
    kind: 'cliff', group: 'ridge',
    surface: () => ( {
        color: texture( albedo ).rgb,
        normal: cameraWorldMatrix.mul( vec4( normalMap( texture( normals ), vec2( 0.64 ) ), 0 ) ).xyz,
        rough: float( 0.83 )
    } )
} );
```

For a closed imported mesh with UVs, an optional `onBake( brick, id )` callback requests the nearest triangle's interpolated UV at each grid cell. Read the flat pairs in `brick.surfaceUV` with X varying fastest. Resolve colour per cell before spatial filtering to avoid sampling across unrelated UV islands. The custom piece look receives `at.id` and `at.local` in unscaled geometry coordinates. Use those to address the appropriate colour volume with `(local - brick.min) / brick.size`. The grid carries broad colour while full-resolution surface maps provide fine detail. Analytic cut stones bypass the mesh bake.

## Research and design choices

- [Paris et al., Modeling Rocky Scenery using Implicit Blocks](https://perso.liris.cnrs.fr/apeytavi/website/publication/hal-04360946/) describes fractured bedrock and gradient-weighted warping. Here the user places the meshes and contact components determine a shared material frame.
- [Differential Erosion, National Park Service](https://www.nps.gov/places/differential-erosion.htm) inspired harder bands standing proud of recessed sediment.
- [Epic's texturing material functions](https://dev.epicgames.com/documentation/en-us/unreal-engine/texturing-material-functions-in-unreal-engine) explain the motion problem with fixed world projections. Rock patterns move with the anchor, while vegetation stays grounded.
- [Mikkelsen, Surface Gradient-Based Bump Mapping Framework](https://jcgt.org/published/0009/03/04/) informed the projection of relief onto the surface tangent plane before lighting.
- [The Game Bakers on Cairn](https://unity.com/blog/cairn-technical-art-rendering-gameplay-rock-materials) discusses shared spatial information for rock shading. [Epic's mesh distance field overview](https://dev.epicgames.com/documentation/unreal-engine/mesh-distance-fields-in-unreal-engine) discusses local and combined distance fields.
- [NVIDIA GPU Gems 2 on virtual botany](https://developer.nvidia.com/gpugems/gpugems2/part-i-geometric-complexity/chapter-1-toward-photorealism-virtual-botany) discusses wind weights. Softseam bends each blade quadratically away from its fixed root.
- [Colin Barre-Brisebois on deformable snow](https://colinbarrebrisebois.com/wp-content/uploads/2022/06/gdc2014-deformable_snow_rendering.pdf) provided background on terrain deformation. Here each stroke evaluates the moving piece's own field at the undeformed ground height. Two Gaussian widths turn peak pressure into a trough and lip.

## Scanned rocks (`scan`)

For photo scans there is a shorter way than `surface` and `onBake`. The library reads the maps from the mesh's own material.

```js
const seam = softseam( { renderer, /* ... */ cells: 64, blend: { width: 0.075, fill: {
    moss: looks.tiles( { color, relief, layer: 0, size: 0.24 } ), soil: looks.tiles( { color, relief, layer: 1, size: 0.42 } ) } } } );
seam.add( mesh, { scan: true, group: 'ridge' } ); // needs material.map and material.normalMap
```

- The scan's fine detail is never mixed. Only its broad stone tone moves towards its neighbours', and moss is left out of that tone.
- The rounded fill between two rocks is soil or moss, never rock. Steep gaps fill with moss, flat ones with soil, and some stay open and dark.
- Moss, damp, beds and cracks are worked out once for the whole group, so they run from one rock into the next.
- A rock that leaves the group goes back to its own look in about half a second.
- `seam.unity`, `seam.reach`, `seam.moss` and `seam.geology` are uniforms: how far tones move, how wide, how much moss, how strong the shared cracks are.

## Moss, snow, small stones and ice

```js
const seam = softseam( { renderer, sun, ground: { kind: 'snow', height }, cells: 64, blend: { width: 0.075, cover: 'snow' } } );
seam.add( mesh, { scan: true, group: 'ridge' } );
seam.waterLevel.value = - 0.035;
scene.add( new THREE.Mesh( flatMesh, seam.ice() ) );
```

- `blend.cover` is `'moss'` or `'snow'`. The cover has a body: it pushes the rock's own points out, so the mesh needs a point every centimetre or so. `seam.moss` sets how much there is, for snow too. All settings are in `COVERS` in `src/cover.js`.
- Snow also fills the gaps, unless `blend.fill` says otherwise. It lies on single stones as well; moss only comes to stones that touch something.
- `sun`: the directional light. It gives snow its sparkles and the blue line at the edge of a shadow.
- `seam.ice()` is a material for a flat mesh at `waterLevel`, with a point every centimetre or two. Make the ground height dip where the pool is. Stones in the ice may be moved.
- `looks.shore( { above, below, level, unit } )` gives the ground one look above the ice and another under it.
- `seam.pebbles()` returns small stones that settle in the joints and at the feet. Add it to the scene after the rocks.

## Sand and desert

```js
const seam = softseam( { ground: { kind: 'dunes', height }, sun, drift: { renderer }, cells: 64, wind: [ 0.76, 0.42 ], blend: { width: 0.075, cover: 'sand' } } );
```

- `dunes` is a ground with wind ripples. `looks.dunes( { color, dark, wave, ripples } )` changes it. The older, simpler `sand` is unchanged.
- `drift` banks sand up behind every piece and digs a shallow trench in front, for any mesh. `long`, `high` and `dig` set how much. It needs a started `WebGPURenderer` and is only worked out again when a piece moves. It works with a snow ground too, but that has not been tried.
- `blend.cover: 'sand'` lays sand on ledges and in gaps, dusts the foot, and dries out the stone's colours. It works on scans and on props.
- `seam.pebbles( { top, color } )` gives the small stones a colour of their own.

## Props: crates, barrels, broken pillars

```js
seam.add( crate, { prop: true, kind: 'wood', age: 0.45, shape: new THREE.BoxGeometry( 0.62, 0.62, 0.62 ) } );
```

- A prop keeps its own hard shape and its whole own material: colour, normal, roughness, metalness, glow, shade map, varnish, cloth, see-through glass, cut-out leaves, both sides. Change your material and it shows, so a lamp may flicker. Under soil, moss or snow the glow and the gloss go out. A shader reads at most 16 textures: there is room for five of the prop's own, and softseam warns which it leaves out.
- Where a prop meets another prop or a rock they never melt together. Dirt, moss, snow or sand settles in the seam, each takes on a little of the other's colour (this needs `fit`), and it gets dark in the corner. `blend.contact` or live `seam.contact.value`: 0 off, 1 as it comes.
- Snow on props can lie as a sheet of its own, which you add to the scene:

  ```js
  scene.add( seam.blanket( { renderer } ) ); // with blend.cover 'snow'
  ```

  It is made from a picture straight down on each prop, so it lies over the gaps between boards, has a round edge and piles up against what stands on the prop. `deep` (0.05) is how thick, `bank` (0.06) how much higher it piles up, `resolution` (112) the points a side. Without it a prop's own skin is pushed out, which tears on things made of loose parts. One sheet per prop: a shelf under another shelf of the same prop stays bare. Glass gets none, and rocks keep their own snow.
- The line that is left between them can fade too. That happens on the finished picture, so you add it to your own render pipeline:

  ```js
  import { pass } from 'three/tsl';
  import { fade } from 'softseam/src/fade.js';
  const pipeline = new THREE.RenderPipeline( renderer, fade( pass( scene, camera ) ) );
  // each frame: pipeline.render() in place of renderer.render( scene, camera )
  ```

  `blend.fade` or live `seam.fade.value` sets how wide (0.06 by default). From far away it widens by itself, to at least 10 lines of a 1080-line picture, so the hard line doesn't come back; a small thing holds it narrower. It is off in snow, which lies too thick for it. It works between a prop and another prop or a scan, not against the ground (which banks up) and not for glass. Outputs you already set with `setMRT` stay.
- The place wears on it: damp and dirt at the foot, dirt in the grooves, dust on top, old runs of rain, rust on metal. The cover sets the colour of the dirt and how damp it is (`soil`, `wet` in `COVERS`). It needs `blend.cover` or `blend.fill`.
- `age`: 0 is new, 1 is old. It sets the dirt, the damp, the rust and how readily moss grows.
- Moss, snow or sand lies on it with a body. The library splits the prop's long edges itself, so a low model will do. It gets at most about 120,000 triangles.
- `shape`: a simple closed mesh in the same place, used for the distances. Needed when the prop is open or made of loose parts. Follow its big outline and its broken ends, leave out boards and flutes.
- Put a prop wherever you like, softseam never moves it. With `meet: { renderer }` the ground comes up to a foot that hovers just above it (`reach`, .22 by itself). Add things that are meant to hang with `hangs: true`.
- `fit: { renderer, strength }` brings props from different makers to one tone: contrast, brightness, warmth and strength of colour. What already fits is left alone, and your textures are never changed. `seam.fit.value` sets it live (0 to 1). `seam.add( mesh, { prop: true, fit: 0 } )` leaves one thing out, for instance a lamp that has to shine.
- `scene.add( seam.litter( { renderer } ) )` puts dead leaves, twigs and small plants at the foot of everything, and lays them again when something moves. Options: `count`, `reach`, `size`, `twigs` and `plants` (shares), `colors`, `wood`, `green`. Use `plants: 0` in snow and sand.
- Left to itself `age` is .3. Small and thin props carry less moss, snow, sand and dirt.
- An object made of several meshes: add each of them as a prop. Meshes in exactly the same place (same world matrix) count as parts of one object, and nothing settles between them. If a file holds two versions of one shape over each other, add only one.
