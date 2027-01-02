import { AmbientLight, DataTexture, Mesh, OrthographicCamera, RenderTarget, RepeatWrapping, Scene, SphereGeometry, WebGPURenderer } from 'three/webgpu';
import { Fn, cameraWorldMatrix, normalMap, texture, vec4, float, instancedArray, instanceIndex, ivec2, textureLoad, uint, vec2, vec3 } from 'three/tsl';
import { neighbours } from '../src/neighbours.js';
import { looks, randomStone, softseam } from '../src/softseam.js';

const status = document.querySelector( 'pre' );
function check( ok, label ) {

	if ( ! ok ) throw new Error( label );
	status.textContent += '\nPassed: ' + label;

}

async function test() {

	const renderer = new WebGPURenderer();
	await renderer.init();
	const grid = neighbours( 4, 65 );
	for ( let i = 0; i < 65; i ++ ) grid.move( i, { at: { x: 0, z: 0 }, ball: 1, scale: 1, reach: 0.3, foot: grid.ways.map( () => 1 ) } );
	const ids = instancedArray( 66, 'float' );
	const gather = Fn( () => {

		const i = float( 0 ).toVar();
		grid.each( vec3( 0 ), id => {

			ids.element( i ).assign( id );
			i.addAssign( 1 );

		} );
		ids.element( 65 ).assign( i );

	} )().compute( 1 );
	renderer.compute( gather );
	const list = new Float32Array( await renderer.getArrayBufferAsync( ids.value ) );
	check( list.length >= 66 && list.slice( 0, 66 ).every( ( v, i ) => v === i ), '65 IDs in ascending order, including bits 31 and 63' );

	const seam = softseam( { ground: { kind: 'snow', height: () => 0 }, tracks: { renderer, resolution: 128 } } );
	const stone = seam.add( new Mesh( randomStone( 2, [ 0.32, 0.32, 0.32 ] ) ) );
	const ball = seam.add( new Mesh( new SphereGeometry( 0.28, 32, 24 ) ) );
	stone.position.set( - 1, 1, 0 );
	ball.position.set( - 1, 0, 1 );
	seam.update();
	const samples = instancedArray( 6, 'float' );
	const probe = Fn( () => {

		for ( const [ i, xz ] of [ [ 0, 0 ], [ 0, 1 ], [ 3, 0 ] ].entries() ) {

			samples.element( 2 * i ).assign( seam.height( vec2( ...xz ) ) );
			samples.element( 2 * i + 1 ).assign( seam.tracks.compression( vec2( ...xz ) ) );

		}

	} )().compute( 1 );
	const read = async () => {

		renderer.compute( probe );
		return new Float32Array( await renderer.getArrayBufferAsync( samples.value ) ).slice( 0, 6 );

	};
	const blank = async () => ( await read() ).every( v => v === 0 );
	check( await blank(), 'placement' );
	stone.position.x = 1;
	seam.update();
	check( await blank(), 'airborne movement' );
	stone.position.set( - 1, 0, 0 );
	seam.update( { stamp: false } );
	check( await blank(), 'teleport' );
	stone.position.x = ball.position.x = 1;
	stone.rotation.y = 1;
	seam.update();
	const [ h, c, h2, c2, outside, edge ] = await read();
	check( h < - 0.045 && c > 0.9, 'rotating plane-cut stone swept through midpoint' );
	check( h2 < - 0.045 && c2 > 0.9, 'baked sphere in same update' );
	check( outside === 0 && edge === 0, 'no smear outside the grid' );
	seam.tracks.strength.value = 0;
	check( await blank(), 'hide' );
	seam.tracks.strength.value = 1;
	check( ( await read() )[ 0 ] === h, 'restore' );
	seam.tracks.clear();
	check( await blank(), 'clear' );
	ball.position.x = - 1;
	seam.update();
	const after = await read();
	check( after[ 0 ] === 0 && after[ 2 ] < 0, 'clear removed earlier history' );
	const map = new DataTexture( new Uint8Array( [ 230, 70, 25, 255, 190, 40, 18, 255, 150, 50, 30, 255, 255, 90, 40, 255 ] ), 2, 2 );
	map.wrapS = map.wrapT = RepeatWrapping;
	map.needsUpdate = true;
	const mapped = softseam( { ground: { kind: 'soil', height: () => - 2 }, blend: {},
		looks: { rock: looks.triplanar( { map, roughnessMap: map, heightMap: map, size: 0.4 } ) } } );
	const scene = new Scene(), camera = new OrthographicCamera( - 1, 1, 1, - 1, 0.1, 5 ), target = new RenderTarget( 64, 64 );
	camera.position.z = 2;
	scene.add( new AmbientLight( 0xffffff, 2 ) );
	for ( const x of [ - 0.24, 0.24 ] ) {

		const m = mapped.add( new Mesh( randomStone( 5 ) ), { kind: 'rock' } );
		m.position.x = x; scene.add( m );

	}
	mapped.update();
	renderer.setRenderTarget( target );
	renderer.render( scene, camera );
	const rgb = await renderer.readRenderTargetPixelsAsync( target, 32, 32, 1, 1 );
	check( mapped.formations.length === 1 && rgb[ 0 ] > 40 && rgb[ 0 ] > rgb[ 1 ] * 1.5, 'triplanar colour on a blended contact without UVs' );
	// A mapped rock should keep its original UV colour above the soil, even
	// when its tangent-space normal is used alongside the contact material.
	scene.remove( ...scene.children.filter( child => child.isMesh ) );
	const native = softseam( { ground: { kind: 'meadow', height: () => - 2 }, blend: {}, looks: { meadow: looks.meadow() } } );
	const geo = new SphereGeometry( 0.5, 32, 24 );
	native.add( new Mesh( geo ) ).position.x = - 1.5;
	let chart;
	const rock = native.add( new Mesh( geo ), {
		onBake: brick => { chart = brick.surfaceUV; },
		surface: () => ( {
			color: texture( map ).rgb, rough: float( 0.8 ),
			normal: cameraWorldMatrix.mul( vec4( normalMap( texture( map ), vec2( 0.1 ) ), 0 ) ).xyz,
		} )
	} );
	check( chart?.length === 2 * 32 ** 3, 'shared geometry can add UV transfer after a distance-only bake' );
	scene.add( rock );
	native.update();
	renderer.render( scene, camera );
	const face = await renderer.readRenderTargetPixelsAsync( target, 32, 32, 1, 1 );
	check( face[ 0 ] > 40 && face[ 0 ] > face[ 1 ] * 1.5, 'UV colour and normal survive outside contacts' );
	renderer.setRenderTarget( null );
	const meadow = looks.meadow();
	const grassSeam = softseam( { ground: { kind: 'meadow', height: () => 0 }, looks: { meadow } } );
	const boulder = grassSeam.add( new Mesh( randomStone( 5, [ 0.6, 0.5, 0.6 ] ) ) );
	const blades = grassSeam.grass( { resolution: 32, renderer } );
	const roots = instancedArray( 1024, 'float' );
	const collect = Fn( () => {

		const xy = ivec2( instanceIndex.mod( uint( 32 ) ), instanceIndex.div( uint( 32 ) ) );
		roots.element( instanceIndex ).assign( textureLoad( blades.roots, xy ).w );

	} )().compute( 1024 );
	const measure = async () => {

		grassSeam.update();
		blades.update();
		renderer.compute( collect );
		return new Float32Array( await renderer.getArrayBufferAsync( roots.value ) );

	};
	meadow.growth.value = 1;
	const planted = await measure();
	check( planted[ 16 * 32 + 16 ] === 0 && planted.some( v => v > 0.8 ), 'rock excludes grass while exposed ground grows blades' );
	boulder.position.x = 1.2;
	check( ( await measure() )[ 16 * 32 + 16 ] > 0, 'grass follows moving contact' );
	meadow.growth.value = 0;
	check( ( await measure() ).every( v => v === 0 ), 'bare soil at zero cover' );
	blades.dispose();
	status.textContent += '\nAll passed';

}

test().catch( e => { status.textContent += '\nFailed: ' + e; throw e; } );
