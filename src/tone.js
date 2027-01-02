// Things from different makers, brought to one tone: contrast, then brightness, warmth and strength of colour.
// The rules come from Xue, Agarwala, Dorsey and Rushmeier, "Understanding and Improving the Realism of Image Composites" (SIGGRAPH 2012): what gives a pasted thing away is its
// lightest and darkest parts rather than its average, and people forgive brightness (3 stops) far sooner than strength of colour (1 stop). A shift of a colour's mean and spread is
// Reinhard's colour transfer, read in jrosebr1/color_transfer (MIT, Adrian Rosebrock). Our own: a thing is compared with the others here and with the soil, not with what is behind it,
// because here they already share one light; and only what sticks out is moved, so a dark thing stays dark.
import { texture, Fn, instancedArray, instanceIndex, vec4, vec3, dot, exp2, log2, max, mix } from 'three/tsl';

const N = 1024, LUM = [ 0.2126, 0.7152, 0.0722 ], mean = l => l.reduce( ( a, b ) => a + b, 0 ) / Math.max( l.length, 1 ), middle = l => { const s = [ ...l ].sort( ( a, b ) => a - b ), m = s.length >> 1; return s.length % 2 ? s[ m ] : ( s[ m - 1 ] + s[ m ] ) / 2; };

/** colours (linear, [ r, g, b ]) to the four things people notice, in stops: the darkest and lightest third, strength, warmth */
export function toneOf( colours ) {

	const light = colours.map( c => Math.log2( Math.max( c[ 0 ] * LUM[ 0 ] + c[ 1 ] * LUM[ 1 ] + c[ 2 ] * LUM[ 2 ], 3e-4 ) ) ).sort( ( a, b ) => a - b ), third = Math.ceil( light.length * 0.3 );
	return { low: mean( light.slice( 0, third ) ), high: mean( light.slice( - third ) ), strength: mean( colours.map( c => { const m = Math.max( ...c, 1e-4 ); return Math.log2( Math.max( ( m - Math.min( ...c ) ) / m, 0.03 ) ); } ) ), warmth: mean( colours.map( c => Math.log2( Math.max( c[ 0 ], 2e-3 ) / Math.max( c[ 2 ], 2e-3 ) ) ) ) };

}

/** what the things here have in common, and a share of the soil they stand in */
export function placeOf( tones, soil ) {

	const at = key => middle( tones.map( t => t[ key ] ) ), spread = middle( tones.map( t => t.high - t.low ) ), s = toneOf( [ soil ] ), pull = ( a, b ) => a * 0.7 + b * 0.3;
	return { spread, low: pull( at( 'low' ), s.low - spread / 2 ), high: pull( at( 'high' ), s.high + spread / 2 ), strength: pull( at( 'strength' ), s.strength ), warmth: pull( at( 'warmth' ), s.warmth ) };

}

/** the change one thing needs: [ contrast, brightness, strength, warmth ], all 0 when it already fits. The slack is a quarter of what the study's viewers forgave */
export function fitOf( t, place ) {

	const over = ( gap, slack ) => Math.sign( gap ) * Math.max( Math.abs( gap ) - slack, 0 ), hold = ( v, a, b ) => Math.min( b, Math.max( a, v ) ), spread = Math.max( t.high - t.low, 0.05 ), mid = ( t.high + t.low ) / 2;
	const k = spread < 0.3 ? 1 : hold( 1 + over( place.spread - spread, 0.75 ) / spread, 0.6, 1.4 ), low = mid + ( t.low - mid ) * k, high = mid + ( t.high - mid ) * k;
	const gap = [ place.low - low, place.high - high ].sort( ( a, b ) => Math.abs( a ) - Math.abs( b ) )[ 0 ]; // the nearer end: the other may be its nature
	return [ k - 1, mid * ( 1 - k ) + hold( over( gap, 0.75 ), - 1.5, 1.5 ), hold( over( place.strength - t.strength, 0.25 ), - 1.2, 0.3 ), hold( over( place.warmth - t.warmth, 0.22 ), - 0.6, 0.6 ) ];

}

/** the change, in a shader. how: the four numbers */
export function retone( color, how ) {

	const light = c => max( dot( c, vec3( ...LUM ) ), 3e-4 ), y = light( color ).toVar(), to = exp2( log2( y ).mul( how.x.add( 1 ) ).add( how.y ) ).min( 0.9 ).toVar();
	const c = color.mul( vec3( exp2( how.w.mul( 0.5 ) ), 1, exp2( how.w.mul( - 0.5 ) ) ) ).toVar(); c.mulAssign( to.div( light( c ) ) );
	return mix( vec3( to ), c, exp2( how.z ) ).max( 0 );

}

/** Reads a material's colours off the mesh, evenly over its surface. On the graphics card, because packed textures can't be read elsewhere */
export async function read( renderer, { geometry, material: m } ) {

	const tint = [ m.color.r, m.color.g, m.color.b ], uv = geometry.attributes.uv, p = geometry.attributes.position, index = geometry.index;
	if ( ! m.map || ! uv ) return [ tint ];
	const at = i => index ? index.getX( i ) : i, count = ( index ? index.count : p.count ) / 3, sums = new Float64Array( count ), P = ( i, k ) => p.getComponent( i, k ), points = new Float32Array( N * 4 ); let all = 0;
	for ( let t = 0; t < count; t ++ ) { const [ a, b, c ] = [ at( t * 3 ), at( t * 3 + 1 ), at( t * 3 + 2 ) ], u = [ 0, 1, 2 ].map( k => P( b, k ) - P( a, k ) ), v = [ 0, 1, 2 ].map( k => P( c, k ) - P( a, k ) ); sums[ t ] = all += Math.hypot( u[ 1 ] * v[ 2 ] - u[ 2 ] * v[ 1 ], u[ 2 ] * v[ 0 ] - u[ 0 ] * v[ 2 ], u[ 0 ] * v[ 1 ] - u[ 1 ] * v[ 0 ] ); }
	for ( let i = 0, t = 0; i < N; i ++ ) {

		while ( t < count - 1 && sums[ t ] < ( i + 0.5 ) / N * all ) t ++;
		const r = Math.sqrt( ( i * 0.754878 ) % 1 ), s = ( i * 0.56984 ) % 1, w = [ 1 - r, r * ( 1 - s ), r * s ], k = [ 0, 1, 2 ].map( j => at( t * 3 + j ) ); // an even spread inside each triangle
		points[ i * 4 ] = k.reduce( ( x, j, n ) => x + uv.getX( j ) * w[ n ], 0 ); points[ i * 4 + 1 ] = k.reduce( ( x, j, n ) => x + uv.getY( j ) * w[ n ], 0 );

	}
	const where = instancedArray( points, 'vec4' ), out = instancedArray( N, 'vec4' ), pass = Fn( () => { out.element( instanceIndex ).assign( vec4( texture( m.map, where.element( instanceIndex ).xy ).level( 1 ).rgb, 1 ) ); } )().compute( N );
	renderer.compute( pass ); const data = new Float32Array( await renderer.getArrayBufferAsync( out.value ) ); pass.dispose();
	return Array.from( { length: N }, ( _, i ) => tint.map( ( c, k ) => data[ i * 4 + k ] * c ) );

}
