// Scanned rocks in one formation: what they share, and what each keeps.
//
// A scan's colour is split in two. The broad part (stains, mineral tone: lumps of several centimetres) is shared between neighbours over a
// wide band. The fine part (grain, pores, cracks) is never mixed, only carried along. So a join has no smear: there is no second picture to fade to.
// The idea is Laplacian texture blending, where coarse detail blends wide and fine detail sharp (Wronski 2025, jcgt.org/published/0014/01/02).
// Ours differs in two ways: a neighbour's texture can't be read here, its UVs are its own, so the broad part lives in a small 3D grid; and the
// fine part is a ratio, not a difference, so a dark rock's grain stays as strong on a lighter tone.
import { abs, float, smoothstep, texture, vec3 } from 'three/tsl';

/** How much of a colour is moss, 0 to 1. It must not count as stone: take a mossy rock's middle tone to a grey one's and its bare stone turns lilac. */
const LEAST = 0.07, MOST = 0.26;
const green = ( r, g, b ) => { const t = Math.min( 1, Math.max( 0, ( ( 2 * g - r - b ) / ( r + g + b + 1 ) - LEAST ) / ( MOST - LEAST ) ) ); return t * t * ( 3 - 2 * t ); };
export const greenness = linear => { const c = linear.max( 0 ).pow( 1 / 2.2 ).toVar(); return smoothstep( LEAST, MOST, c.y.mul( 2 ).sub( c.x ).sub( c.z ).div( c.x.add( c.y ).add( c.z ).add( 0.004 ) ) ); };

/** The broad colour round a scan's bare stone, one sRGB texel for each cell of its grid (alpha: how mossy it is there), and its middle tone (log, linear light). Gaps between UV islands and moss are left out. */
export function broadColour( image, { res, surfaceUV: uv, data }, cell ) {

	const n = 1024, canvas = document.createElement( 'canvas' ), c = canvas.getContext( '2d', { willReadFrequently: true } );
	canvas.width = canvas.height = n; c.imageSmoothingQuality = 'high'; c.drawImage( image, 0, 0, n, n );
	const px = c.getImageData( 0, 0, n, n ).data, clip = t => Math.min( n - 1, Math.max( 0, Math.floor( t * n ) ) );
	const count = res ** 3; let a = new Float32Array( count * 5 ), b = new Float32Array( count * 5 ); // colour, how much bare stone, how much of anything

	for ( let i = 0; i < count; i ++ ) {

		const k = 4 * ( clip( uv[ i * 2 ] ) + n * clip( 1 - uv[ i * 2 + 1 ] ) );
		if ( px[ k ] + px[ k + 1 ] + px[ k + 2 ] < 30 ) continue; // the black between two islands, or a texel half in it
		const w = 1.01 - green( px[ k ], px[ k + 1 ], px[ k + 2 ] ); // a rock with no bare stone at all still has a tone
		a.set( [ px[ k ] * w, px[ k + 1 ] * w, px[ k + 2 ] * w, w, 1 ], i * 5 );

	}

	for ( let pass = 0; pass < 6; pass ++ ) { // 1 2 1, twice along each axis

		const s = [ 1, res, res * res ][ pass % 3 ] * 5, line = [ 1, res, res * res ][ pass % 3 ];
		for ( let i = 0; i < count; i ++ ) {

			const at = Math.floor( i / line ) % res, lo = at ? - s : 0, hi = at < res - 1 ? s : 0;
			for ( let k = i * 5; k < i * 5 + 5; k ++ ) b[ k ] = a[ k ] * 0.5 + ( a[ k + lo ] + a[ k + hi ] ) * 0.25;

		}
		[ a, b ] = [ b, a ];

	}

	const bytes = new Uint8Array( count * 4 ), tone = [ 0, 0, 0 ]; let skin = 0;
	for ( let i = 0; i < count; i ++ ) {

		const w = Math.max( a[ i * 5 + 3 ], 1e-6 ), near = Math.abs( data[ i * 4 + 3 ] ) < cell && a[ i * 5 + 3 ] > 0.005, share = near ? a[ i * 5 + 3 ] : 0;
		for ( let k = 0; k < 3; k ++ ) { const v = a[ i * 5 + k ] / w; bytes[ i * 4 + k ] = v; tone[ k ] += Math.log( Math.max( v / 255, 0.02 ) ) * 2.2 * share; }
		bytes[ i * 4 + 3 ] = a[ i * 5 + 4 ] > 0 ? 255 * Math.max( 0, 1.01 - a[ i * 5 + 3 ] / a[ i * 5 + 4 ] ) : 0; skin += share;

	}
	return { bytes, tone: tone.map( v => v / Math.max( skin, 1e-6 ) ) };

}

/** One layer of a stack of tiles as a look. color: sRGB array texture. relief: array texture with the normal map's x, y and the height in b. soft: above 1 for a picture that is too busy from a distance */
export function tiles( { color, relief, layer = 0, size = 0.3, soft = 1, roughness = 0.92, tint = [ 1, 1, 1 ] } ) {

	const look = at => {

		const f = at.formation ?? at, p = f.p.div( size ).toVar(), dx = f.dx.mul( soft / size ).toVar(), dy = f.dy.mul( soft / size ).toVar();
		const n = f.n.toVar(), a = abs( n ).pow( 6 ).toVar(), w = a.div( a.x.add( a.y ).add( a.z ) ).toVar();
		const read = ( map, axes ) => texture( map, p[ axes ] ).depth( layer ).grad( dx[ axes ], dy[ axes ] );
		const hue = vec3( 0 ).toVar(), high = float( 0 ).toVar(), bump = vec3( 0 ).toVar();
		for ( const [ axes, share, u, v ] of [ [ 'zy', w.x, vec3( 0, 0, 1 ), vec3( 0, 1, 0 ) ], [ 'xz', w.y, vec3( 1, 0, 0 ), vec3( 0, 0, 1 ) ], [ 'xy', w.z, vec3( 1, 0, 0 ), vec3( 0, 1, 0 ) ] ] ) {

			const r = read( relief, axes ).toVar(), s = r.xy.mul( 2 ).sub( 1 );
			hue.addAssign( read( color, axes ).rgb.mul( share ) ); high.addAssign( r.z.mul( share ) );
			bump.addAssign( v.mul( s.y ).sub( u.mul( s.x ) ).mul( share ) ); // the picture's rows run down, its green channel up

		}
		const slope = bump.sub( n.mul( bump.dot( n ) ) );
		return { color: hue.mul( vec3( ...tint ) ), rough: float( roughness ), high, bump: at.formation ? at.formation.toLocal( slope ) : slope };

	};
	look.usesGradients = true;
	return look;

}
