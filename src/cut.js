// Stones cut by slanted planes, their edges worn: a handful of numbers that are the shape itself, so nothing needs baking.
// The way of cutting follows Rock Lab by Marshall Smith (github.com/smithmw7/rock-lab, MIT).
import { BufferGeometry, IcosahedronGeometry, Vector3 } from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export const MAX_PLANES = 16;

/** a small repeatable random row */
export function random( seed ) { let s = seed * 2654435761 >>> 0; return ( a = 0, b = 1 ) => { s = s + 0x6D2B79F5 >>> 0; let t = Math.imul( s ^ s >>> 15, 1 | s ); t = t + Math.imul( t ^ t >>> 7, 61 | t ) ^ t; return a + ( b - a ) * ( ( t ^ t >>> 14 ) >>> 0 ) / 4294967296; }; }

/** planes: [ [ nx, ny, nz, distance ], ... ] round the middle, at most 16. worn: how round the edges are, in world units */
export function cutStone( planes, worn = 0.008, detail = 26 ) {

	if ( planes.length > MAX_PLANES ) throw new Error( `softseam: ${ planes.length } planes, at most ${ MAX_PLANES }` );

	const ball = new IcosahedronGeometry( 1, detail ); ball.deleteAttribute( 'uv' ); ball.deleteAttribute( 'normal' );
	const geometry = mergeVertices( ball, 1e-5 ), p = geometry.getAttribute( 'position' ), v = new Vector3(), n = new Float32Array( p.count * 3 );

	for ( let i = 0; i < p.count; i ++ ) {

		v.fromBufferAttribute( p, i ).normalize();
		let far = Infinity; for ( const q of planes ) { const c = v.x * q[ 0 ] + v.y * q[ 1 ] + v.z * q[ 2 ]; if ( c > 1e-6 ) far = Math.min( far, q[ 3 ] / c ); }

		const g = new Vector3();
		for ( let k = 0; k < 5; k ++ ) { // in from the sharp corner to the worn one

			const f = field( planes, worn, v.x * far, v.y * far, v.z * far, g ), c = g.dot( v );
			far -= f / Math.max( c, 0.2 );

		}

		p.setXYZ( i, v.x * far, v.y * far, v.z * far ); g.toArray( n, i * 3 );

	}

	geometry.setAttribute( 'normal', new p.constructor( n, 3 ) );
	geometry.userData.cut = { planes, worn };
	return geometry;

}

/** distance to a cut stone (softened with the exponential maximum), and its slope */
export function field( planes, worn, x, y, z, slope ) {

	let top = - Infinity, sum = 0; if ( slope ) slope.set( 0, 0, 0 );
	const d = planes.map( q => q[ 0 ] * x + q[ 1 ] * y + q[ 2 ] * z - q[ 3 ] ); for ( const v of d ) top = Math.max( top, v );
	d.forEach( ( v, i ) => { const w = Math.exp( ( v - top ) / worn ); sum += w; if ( slope ) { slope.x += planes[ i ][ 0 ] * w; slope.y += planes[ i ][ 1 ] * w; slope.z += planes[ i ][ 2 ] * w; } } );
	if ( slope ) slope.normalize();
	return top + worn * Math.log( sum );

}

/** a stone from a seed. size: its half width, height and depth */
export function randomStone( seed, size = [ 0.4, 0.35, 0.35 ], detail ) {

	const r = random( seed ), rows = [], add = ( n, d ) => rows.push( [ n, d ] ), turn = r( 0, 6.28 );
	for ( let i = 0; i < 7; i ++ ) { const a = turn + i / 7 * 6.283 + r( - 0.2, 0.2 ); add( [ Math.cos( a ), r( - 0.3, 0.42 ), Math.sin( a ) ], r( 0.74, 0.98 ) ); }
	const a = r( 0, 6.28 ), s = r( 0.15, 0.45 ); add( [ Math.cos( a ) * s, 1, Math.sin( a ) * s ], r( 0.7, 0.9 ) ); add( [ 0, - 1, 0 ], 0.95 );
	for ( let i = 0; i < 6; i ++ ) { const b = turn + i / 6 * 6.283 + r( - 0.3, 0.3 ); add( [ Math.cos( b ), r( 0.75, 1.3 ), Math.sin( b ) ], r( 0.78, 1 ) ); }

	const planes = rows.map( ( [ n, d ] ) => { // the unit rock, stretched to its size

		const l = Math.hypot( ...n ), m = n.map( ( v, i ) => v / l / size[ i ] ), k = Math.hypot( ...m );
		return [ ...m.map( v => v / k ), d / k ];

	} );

	return cutStone( planes, 0.022 * Math.min( ...size ), detail );

}
