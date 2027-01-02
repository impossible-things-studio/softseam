# softseam

You place the meshes. softseam takes care of what happens where they touch, live, in [three.js](https://threejs.org) WebGPU. It never moves your objects.

**[Try it in your browser](https://impossible-things-studio.github.io/softseam/)**, with your own object if you like.

- **Rocks** grow into one outcrop, with the layers, cracks and moss running from one into the next. Photo scans keep their own textures.
- **Props** (a crate, a barrel, whatever your scene has) keep their hard shape and their own material. Dirt, moss, sand or snow settles where they meet something, and the line between them fades.
- **Ground** comes up to meet things. There is grass, moss, soil, sand, desert dunes and snow.
- **Snow** lies on props as a real layer and piles up against whatever stands there.
- **Leaves, twigs and pebbles** collect at the foot of things and settle again when something moves.

![The same sandstone beds run through the arch and the cliff](docs/formation.jpg)

| Separate meshes | Joined surfaces |
| --- | --- |
| ![Independent layers](docs/rock-before.jpg) | ![Bedding and relief across the joint](docs/rock-after.jpg) |

![Soil and grass settling around the outcrop and on its ledges](docs/meadow.jpg)

![A stone dragged through the snow with the snow following it, then deeper snow, a rising tide and growing moss](docs/softseam.webp)

(Recorded frame by frame, so don't read its smoothness as speed. The real numbers are under [What it costs](#what-it-costs).)

![The same stones, log and ring, separate on the left and grown together on the right](docs/before-after.jpg)

No baking in Blender, no hand-painted edges. Drag a stone and the snow follows it.

## Try it

The [demo](https://impossible-things-studio.github.io/softseam/) runs in a WebGPU browser, such as a recent Chrome or Edge. To run it on your own computer:

```sh
npm install
npm run dev
```

Open the address it prints in a WebGPU browser.

- **Add your object**. Pick a `.glb`, or drop one on the page where you want it. Then drag it against a stone, and try it in the other places. The file stays on your computer. It may have up to 12 materials and 500,000 triangles, it's scaled to fit the scene, and animation isn't played.
- **Rock**. Drag the loose stone on the right into the outcrop. Watch the linked count, vary the layer tilt, then check **Blend mask** for the material transition. Compare **Separate** and **Joined** from the same angle.
- **Grass**. Open **Textures** to load local grass and soil colour images. Switch off 3D blades to inspect the projections. Drag a stone through the grass and clear the tracks to see it regrow.
- **Alpine**. Carve a trail between two cairns. The left stack has ten separate meshes above the same patch of snow.
- **Snow**, **Shore** and **Moss** retain the original test scene.

How to use props and photo scans in your own scene is in the [guide](docs/FORMATIONS.md).

![Snow, a shore and moss](docs/places.jpg)

## Use it

Copy `src/` into your project. It needs `three` and nothing else.

```js
import * as THREE from 'three/webgpu';
import { float } from 'three/tsl';
import { randomStone, softseam } from './softseam/softseam.js';

const seam = softseam( { ground: { kind: 'snow', height: xz => float( 0 ) } } );

// the ground: a plane with plenty of points, turned to lie flat
scene.add( seam.floor( new THREE.Mesh( new THREE.PlaneGeometry( 4, 4, 400, 400 ).rotateX( - Math.PI / 2 ) ) ) );

// a stone
const stone = seam.add( new THREE.Mesh( randomStone( 1, [ 0.5, 0.4, 0.45 ] ) ), { kind: 'stone' } );
scene.add( stone );

// any other closed mesh
scene.add( seam.add( new THREE.Mesh( new THREE.TorusGeometry( 0.3, 0.08, 24, 64 ) ), { kind: 'wood' } ) );

// once a frame. It does nothing until something moved
renderer.setAnimationLoop( () => { seam.update(); renderer.render( scene, camera ); } );
```

`height` is written in TSL, so the ground can be any shape you can write down.

| | |
|---|---|
| `seam.add( mesh, { kind } )` | adds a piece: `stone`, `wood`, or a look of your own |
| `seam.floor( mesh )` | the ground's mesh |
| `seam.update()` | call it once a frame |
| `seam.amount.value` | 0 is separate, 1 is grown together |
| `seam.wind.value` | where the wind blows to. Snow and sand pile up on the sheltered side |
| `seam.water()` | a material for a water plane, with foam where it touches things |
| `seam.waterLevel.value` | how high the water stands. Stones get dark and wet just above it |

### Rock formations, textures and grass

Enable these features per scene. See the [integration guide and research notes](docs/FORMATIONS.md) for a complete example with local maps, independent groups, track controls and limits.

```js
const seam = softseam( {
    ground: { kind: 'sand', height: () => float( 0 ) },
    blend: { width: 0.12, embed: 0.025 }
} );
for ( const mesh of rocks ) scene.add( seam.add( mesh, { kind: 'sandstone', group: 'cliff' } ) );
```

### Your own props and scans

```js
const seam = softseam( {
    ground: { kind: 'snow', height: () => float( 0 ) }, cells: 64, sun,
    meet: { renderer }, fit: { renderer }, // the ground comes up to things, and things move to one tone
    blend: { width: 0.075, cover: 'snow' } // or 'moss' or 'sand'
} );
scene.add( seam.add( crate, { prop: true, kind: 'wood', age: 0.45 } ) ); // keeps its own material
scene.add( seam.add( rock, { scan: true, group: 'ridge' } ) ); // a photo scan with a colour and a normal map

scene.add( seam.litter( { renderer, plants: 0 } ) ); // leaves and twigs
scene.add( seam.blanket( { renderer } ) ); // snow lying on the props
```

`renderer` is your started `WebGPURenderer`. What each option does, and how to fade the line between two props, is in the [guide](docs/FORMATIONS.md#props-crates-barrels-broken-pillars).

### How two materials meet

It's a table. Snow climbs a stone, sand hardly does, moss creeps up it, and stone against stone leaves a dark crack.

```js
seam.rules[ 'stone+snow' ].width = 0.2; // wider drifts
seam.refresh();
```

All of them are in [`src/rules.js`](src/rules.js), with a line on what each number does. The grounds are `snow`, `sand`, `moss` and `soil`. The looks are in [`src/looks.js`](src/looks.js), and you can pass your own.

## How it works

Every pixel asks one question: *what is the joined shape here, and who made it?*

1. A stone is up to 16 flat cuts, so its distance from any spot is a few sums. Any other mesh is measured once into a small 32×32×32 grid.
2. The nearby distances are folded into one with a smooth minimum. That gives one slope and one mix of materials.
3. Two pieces that touch ask at the same spot, so they get the same answer. There's no seam to hide.
4. The meshes' own points move out to the joined shape as well, so the outline and the shadow join too.
5. Each cell stores one bit per piece. The GPU visits the set bits in ascending order. The CPU rewrites only the footprints and contact pairs affected by movement.
6. With blending enabled, embedded neighbours form connected groups. Each group shares a moving coordinate frame. Sandstone uses that frame for colour, grain, roughness, fractures and relief.

The longer story is in [`docs/PLAN.md`](docs/PLAN.md), the plan it was built from.

## What it costs

Measured on one RTX 3080 with desktop Chrome at 1280×720, shadows enabled. Median of three 90-frame batches, including queue completion. Movement runs one foreground stone along a path. These are throughput measurements, not input latency or promises about other GPUs.

| Scene | Still | Moving |
| --- | ---: | ---: |
| Grass, eight meshes, animated blades and persistent tracks | 2.90 ms | 3.60 ms |
| Alpine, 46 pieces and persistent tracks | 3.24 ms | 3.45 ms |

Scans and props cost more. A scanned rock, a crate, a barrel and two pillars in snow, with leaves and the snow layer, take about 8 ms at 1440×900 on the same card, standing still. Turning a prop in snow adds about 13 ms to that frame, sliding it about 1 ms.

At the default capacity of 64 pieces the 96×96 neighbour grid takes 72 KiB. Higher overlap increases shading cost. The contact table still takes space proportional to capacity squared.

Run `npm test` for CPU checks, `npm run build` for the demo build, and open [the WebGPU checks](http://127.0.0.1:5210/test/webgpu.html) with the dev server running.

## What it can't do

- The group capacity defaults to 64 pieces. Raise `max` when constructing larger groups.
- One kind of ground for each group.
- Scans and props keep their own textures. Plain pieces wear softseam's looks, or triplanar maps and looks of your own. Materials built from your own node graphs are not read.
- Snow on props is one layer seen from above. A shelf under another shelf of the same prop stays bare, and drips can hang from very small, rounded things.
- Meshes have to be closed. For a prop that is open or made of loose parts, pass a simple closed `shape`. A leaf or a sheet of cloth won't work.
- You can scale a piece evenly, but not stretch it. Bending and animated characters don't work.
- Thin parts get lost in the 32³ grid. If it's thinner than about a twentieth of the whole mesh, expect trouble.
- The mesh needs enough points to bend at the joint. A box with 8 corners won't show much.
- WebGPU only, and tried on one desktop computer. No phone or tablet yet.

## Thanks

- [Inigo Quilez](https://iquilezles.org/articles/smin/) for the smooth minimum and the idea of carrying the material along with it.
- [Rock Lab](https://github.com/smithmw7/rock-lab) by Marshall Smith (MIT) for how a painted stone should look.
- [meshblend](https://github.com/realdegrees/meshblend) by realdegrees (MIT, for Unity) for the idea that a joint's width should follow the angle between the two surfaces, and for how the line between two props fades (`src/fade.js`).
- [Wicked Engine](https://github.com/turanszkij/WickedEngine) by Turánszki János (MIT) for mirroring each side across that line.
- [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) by Garrett Johnson (MIT) for how to turn a mesh into a distance grid.
- Christer Ericson's *Real-Time Collision Detection* for the nearest point on a triangle.
- [weathered-shaders](https://github.com/TonyFyled/weathered-shaders) by TonyFyled (MIT) for the order in which damp, dirt, dust and rust lie on a prop.
- Ohlsson and Seipel, [Real-time Rendering of Accumulated Snow](https://ep.liu.se/ecp/013/007/ecp01307.pdf), for finding out from above where snow lies.
- [three-gltf-viewer](https://github.com/donmccurdy/three-gltf-viewer) by Don McCurdy (MIT) for how the demo opens a dropped file.
- The rest of what was read and used, with licences, is in [`docs/RESEARCH.md`](docs/RESEARCH.md).
- [three.js](https://threejs.org), of course.

Made with a lot of help from Claude.

## Licence

MIT
