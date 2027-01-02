// node test/check.js : the grid of a ball and of a doughnut against the true distance
import assert from 'node:assert/strict';
import { BoxGeometry, SphereGeometry, TorusGeometry } from 'three';
import { bake } from '../src/bake.js';
import { clumpBlock } from '../src/cover.js';
import { fine, mapsOf } from '../src/props.js';
import { fade } from '../src/fade.js';
import { mrt, pass, vec4 } from 'three/tsl';
import { fitOf, placeOf, toneOf } from '../src/tone.js';
import { leaf } from '../src/litter.js';

for ( const [ name, geometry, truth ] of [
	[ 'ball', new SphereGeometry( 1, 64, 48 ), ( x, y, z ) => Math.hypot( x, y, z ) - 1 ],
	[ 'doughnut', new TorusGeometry( 1, 0.4, 32, 96 ), ( x, y, z ) => Math.hypot( Math.hypot( x, y ) - 1, z ) - 0.4 ],
] ) {

	const t = performance.now(), g = bake( geometry, 32 ), ms = performance.now() - t; let worst = 0;
	for ( let k = 0; k < 32; k ++ ) for ( let j = 0; j < 32; j ++ ) for ( let i = 0; i < 32; i ++ ) {

		const p = [ i, j, k ].map( ( v, a ) => g.min[ a ] + ( v + 0.5 ) * g.size[ a ] / 32 ), d = g.data[ ( i + 32 * ( j + 32 * k ) ) * 4 + 3 ];
		worst = Math.max( worst, Math.abs( d - truth( ...p ) ) );

	}

	assert( worst < 0.01, `${ name }: off by ${ worst }` );
	console.log( `${ name }: worst miss ${ worst.toFixed( 4 ) }, ${ ms.toFixed( 0 ) } ms` );

}

const cube = new BoxGeometry( 2, 2, 2 );
for ( const geometry of [ cube, cube.toNonIndexed() ] ) {

	const grid = bake( geometry, 14, { surfaceUV: true } );
	assert.equal( grid.surfaceUV.length, 14 ** 3 * 2 );
	// Front (+Z) UV chart is linear in X,Y. Test interior points in both triangles.
	for ( let j = 3; j <= 10; j ++ ) for ( let i = 3; i <= 10; i ++ ) {

		const offset = 2 * ( i + 14 * ( j + 14 * 12 ) );
		assert.ok( Math.abs( grid.surfaceUV[ offset ] - ( i - 1.5 ) / 10 ) < 1e-6 );
		assert.ok( Math.abs( grid.surfaceUV[ offset + 1 ] - ( j - 1.5 ) / 10 ) < 1e-6 );

	}

}
assert.throws( () => bake( cube.deleteAttribute( 'uv' ), 8, { surfaceUV: true } ), /requires texture coordinates/ );

// The cover's clumps repeat without a step, and the slope they carry is the slope of their height
{

	const N = 48, t = clumpBlock().image.data, at = ( x, y, z, k = 3 ) => t[ ( x + y * N + z * N * N ) * 4 + k ] / 255;
	let inside = 0, across = 0, off = 0;
	for ( let b = 0; b < N; b ++ ) for ( let a = 0; a < N; a ++ ) {

		for ( const [ p, q ] of [ [ [ 0, a, b ], [ N - 1, a, b ] ], [ [ a, 0, b ], [ a, N - 1, b ] ], [ [ a, b, 0 ], [ a, b, N - 1 ] ] ] ) across = Math.max( across, Math.abs( at( ...p ) - at( ...q ) ) );
		for ( let x = 1; x < N - 1; x ++ ) {

			inside = Math.max( inside, Math.abs( at( x, a, b ) - at( x - 1, a, b ) ) );
			off = Math.max( off, Math.abs( ( at( x, a, b, 0 ) - 0.5 ) * 32 - ( at( x + 1, a, b ) - at( x - 1, a, b ) ) * N / 2 ) );

		}

	}
	assert.ok( across < inside * 1.3, `a step where the clumps repeat: ${ across } against ${ inside }` );
	assert.ok( off < 0.35, `slope and height disagree by ${ off }` );

}

// A prop's skin gets points close enough to carry snow, and both faces of a hard edge push the same way, or it would tear there
{

	const g = fine( new BoxGeometry( 1, 1, 1 ), 0.5, 1 ), p = g.attributes.position, w = g.attributes.way, seen = new Map(); let long = 0;
	const v = ( a, i ) => [ a.getX( i ), a.getY( i ), a.getZ( i ) ], far = ( a, b ) => Math.hypot( ...a.map( ( x, k ) => x - b[ k ] ) );
	for ( let i = 0; i < p.count; i ++ ) {

		const next = i % 3 === 2 ? i - 2 : i + 1, key = v( p, i ).map( x => x.toFixed( 5 ) ).join(), way = v( w, i );
		long = Math.max( long, far( v( p, i ), v( p, next ) ) * 0.5 );
		assert.ok( Math.abs( Math.hypot( ...way ) - 1 ) < 1e-4, 'a prop has a point without a direction' );
		if ( seen.has( key ) ) assert.ok( far( way, seen.get( key ) ) < 1e-4, 'a prop would tear at an edge' ); else seen.set( key, way );

	}
	assert.ok( long < 0.0281, `a prop's points lie ${ long } apart` );

}

// One tone: what fits is left alone, what sticks out comes closer but not all the way
{

	const thing = ( rgb, spread ) => toneOf( Array.from( { length: 64 }, ( _, i ) => rgb.map( v => v * 2 ** ( spread * ( i / 63 - 0.5 ) ) ) ) );
	const plain = [ [ 0.2, 0.16, 0.12 ], [ 0.16, 0.13, 0.1 ], [ 0.24, 0.2, 0.15 ] ].map( c => thing( c, 1.5 ) ), loud = thing( [ 0.5, 0.06, 0.01 ], 1.5 ), pale = thing( [ 0.85, 0.85, 0.85 ], 0.4 ), place = placeOf( [ ...plain, loud, pale ], [ 0.085, 0.06, 0.038 ] );
	const quiet = fitOf( plain[ 0 ], place ); assert.ok( quiet.every( v => Math.abs( v ) < 0.06 ), `a thing that fits was changed: ${ quiet }` );
	assert.ok( fitOf( loud, place )[ 2 ] < - 0.2 && fitOf( loud, place )[ 3 ] < - 0.3, 'a loud thing should lose strength and warmth' );
	const dim = fitOf( pale, place ), mid = ( pale.low + pale.high ) / 2, to = mid * ( dim[ 0 ] + 1 ) + dim[ 1 ]; assert.ok( to < mid - 0.3 && to > ( place.low + place.high ) / 2, 'a pale thing should come down, and stay the palest' );

}

// A leaf: whole, as long as it says, and rolled up when it should be
{

	const width = l => Math.max( ...l.at.filter( ( v, i ) => i % 3 === 2 ) ) - Math.min( ...l.at.filter( ( v, i ) => i % 3 === 2 ) ), flat = leaf( 'beech', 0 ), rolled = leaf( 'beech', 1 );
	assert.ok( [ flat, rolled, leaf( 'oak', 0.5 ) ].every( l => l.at.every( Number.isFinite ) && Math.max( ...l.index ) < l.at.length / 3 ), 'a leaf has a broken point' );
	assert.ok( Math.abs( Math.max( ...flat.at.filter( ( v, i ) => i % 3 === 0 ) ) - 1 ) < 0.01 && width( rolled ) < width( flat ) * 0.9, 'a rolled leaf should be narrower' );

}

// A prop with more textures than a shader can read keeps the ones you would miss most
{

	const [ a, b, c, d, e, f ] = [ {}, {}, {}, {}, {}, {} ], m = { map: a, normalMap: b, roughnessMap: c, metalnessMap: c, aoMap: c, emissiveMap: d };
	assert.deepEqual( mapsOf( m ).left, [], 'four textures fit' );
	assert.deepEqual( mapsOf( { ...m, clearcoatMap: e, thicknessMap: f } ).left, [ 'thicknessMap' ], 'the sixth is left out' );
	assert.deepEqual( mapsOf( { ...m, clearcoatMap: e, transmission: 1 } ).left, [ 'clearcoatMap' ], 'glass takes one itself' );

}
{ // the fade adds its two pictures to the pass and keeps the ones you asked for

	const p = pass( null, null ); p.setMRT( mrt( { normal: vec4( 1 ) } ) ); assert.ok( fade( p ).isNode );
	assert.deepEqual( Object.keys( p.getMRT().outputNodes ).sort(), [ 'normal', 'output', 'softseamWay', 'softseamWho' ] );

}
