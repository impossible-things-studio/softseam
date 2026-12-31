// One small block of noise, made at load and looked up from then on: height in alpha, its slope in rgb. It repeats without a seam.
// A look needs 6 to 9 noises a pixel; read from here that is 6 to 9 fetches, and the slope (for the bumps) comes free.
import { Data3DTexture, LinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three';
import { random } from './cut.js';

export function noiseTexture( n = 64 ) {

	const v = new Float32Array( n ** 3 ), r = random( 7 );

	for ( const [ cells, amount ] of [ [ 8, 1 ], [ 16, 0.5 ], [ 32, 0.25 ] ] ) {

		const G = Float32Array.from( { length: cells ** 3 * 3 }, () => r( - 1, 1 ) ), step = n / cells;
		const corner = ( i, j, k, x, y, z ) => { const o = ( i % cells + cells * ( j % cells + cells * ( k % cells ) ) ) * 3; return G[ o ] * x + G[ o + 1 ] * y + G[ o + 2 ] * z; };
		const ease = t => t * t * t * ( t * ( t * 6 - 15 ) + 10 ), mix = ( a, b, t ) => a + ( b - a ) * t;

		for ( let c = 0, k = 0; k < n; k ++ ) for ( let j = 0; j < n; j ++ ) for ( let i = 0; i < n; i ++, c ++ ) {

			const x = ( i + 0.5 ) / step, y = ( j + 0.5 ) / step, z = ( k + 0.5 ) / step, X = Math.floor( x ), Y = Math.floor( y ), Z = Math.floor( z );
			const a = x - X, b = y - Y, d = z - Z, u = ease( a ), w = ease( b ), q = ease( d );
			const plane = ( K, d ) => mix( mix( corner( X, Y, K, a, b, d ), corner( X + 1, Y, K, a - 1, b, d ), u ), mix( corner( X, Y + 1, K, a, b - 1, d ), corner( X + 1, Y + 1, K, a - 1, b - 1, d ), u ), w );
			v[ c ] += amount * mix( plane( Z, d ), plane( Z + 1, d - 1 ), q );

		}

	}

	const px = new Uint8Array( n ** 3 * 4 ), at = ( i, j, k ) => v[ ( i + n ) % n + n * ( ( j + n ) % n + n * ( ( k + n ) % n ) ) ], byte = x => Math.max( 0, Math.min( 255, Math.round( ( x * 0.5 + 0.5 ) * 255 ) ) );
	for ( let c = 0, k = 0; k < n; k ++ ) for ( let j = 0; j < n; j ++ ) for ( let i = 0; i < n; i ++, c += 4 ) {

		px[ c ] = byte( ( at( i + 1, j, k ) - at( i - 1, j, k ) ) * 2.5 ); px[ c + 1 ] = byte( ( at( i, j + 1, k ) - at( i, j - 1, k ) ) * 2.5 ); px[ c + 2 ] = byte( ( at( i, j, k + 1 ) - at( i, j, k - 1 ) ) * 2.5 );
		px[ c + 3 ] = byte( at( i, j, k ) * 1.4 );

	}

	const t = new Data3DTexture( px, n, n, n );
	t.format = RGBAFormat; t.type = UnsignedByteType; t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = t.wrapR = RepeatWrapping; t.needsUpdate = true;
	return t;

}
