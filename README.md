# softseam

Put a stone in the snow and it looks like two things. Put it there with softseam and it looks like one.

![A stone dragged through the snow with the snow following it, then deeper snow, a rising tide and growing moss](docs/softseam.webp)

(Recorded frame by frame, so don't read its smoothness as speed. The real numbers are under [What it costs](#what-it-costs).)

![The same stones, log and ring, separate on the left and grown together on the right](docs/before-after.jpg)

A small library for [three.js](https://threejs.org) (WebGPU). It joins separate meshes to each other and to the ground while the page runs. No baking in Blender, no hand-painted edges. Drag a stone and the snow follows it.

## Try it

```sh
npm install
npm run dev
```

Open the address it prints. Drag the stones, press **Separate** and **Grown together**, and pull the slider to raise the snow, the tide or the moss.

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
5. A pixel only reads the pieces close to it, 8 at most. Pieces that stand close but don't touch are never joined.

The longer story is in [`docs/PLAN.md`](docs/PLAN.md), the plan it was built from.

## What it costs

Measured at 1280×720 on an RTX 3080, for the whole picture, shadow included:

| | |
|---|---|
| 5 stones in snow, seen whole | 0.9 ms |
| 5 stones in snow, close up | 1.3 ms |
| the demo, 16 pieces | about 3 ms |

The demo's number moves around a lot with what else the computer is doing. A mesh that isn't a cut stone takes about a tenth of a second to measure, once.

## What it can't do

- At most 8 pieces near one spot. More than that and the furthest are left out there, with a warning in the console.
- One kind of ground for each group.
- Pieces wear softseam's looks, not your own textures.
- Meshes have to be closed. A leaf or a sheet of cloth won't work.
- You can scale a piece evenly, but not stretch it. Bending and animated characters don't work.
- Thin parts get lost in the 32³ grid. If it's thinner than about a twentieth of the whole mesh, expect trouble.
- The mesh needs enough points to bend at the joint. A box with 8 corners won't show much.
- WebGPU only, and tried on one desktop computer. No phone or tablet yet.

## Thanks

- [Inigo Quilez](https://iquilezles.org/articles/smin/) for the smooth minimum and the idea of carrying the material along with it.
- [Rock Lab](https://github.com/smithmw7/rock-lab) by Marshall Smith (MIT) for how a painted stone should look.
- [meshblend](https://github.com/realdegrees/meshblend) by realdegrees (MIT, for Unity) for the idea that a joint's width should follow the angle between the two surfaces.
- [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) by Garrett Johnson (MIT) for how to turn a mesh into a distance grid.
- Christer Ericson's *Real-Time Collision Detection* for the nearest point on a triangle.
- [three.js](https://threejs.org), of course.

Made with a lot of help from Claude.

## Licence

MIT
