import { DataTexture, RedIntegerFormat, UnsignedIntType } from 'three/webgpu';
import { countTrailingZeros, float, floor, int, ivec2, Loop, textureLoad, uint } from 'three/tsl';

const GRID = 96;
const WAYS = Array.from( { length: 12 }, ( _, i ) => [ Math.cos( i * Math.PI / 6 ), Math.sin( i * Math.PI / 6 ) ] );

/** One bit per piece in each ground cell. Only rewrite the footprints that moved. */
export function neighbours( size, capacity ) {

	const words = Math.ceil( capacity / 32 ), step = size / GRID;
	const bits = new Uint32Array( GRID * GRID * words ), cells = new DataTexture( bits, GRID * words, GRID, RedIntegerFormat, UnsignedIntType );
	const footprints = Array.from( { length: capacity }, () => [] );
	cells.needsUpdate = true;

	function move( id, a ) {

		const mask = 1 << ( id % 32 ), indices = footprints[ id ];
		for ( const index of indices ) bits[ index ] &= ~ mask;
		indices.length = 0;

		const r = a.ball * a.scale + a.reach + step;
		const from = c => Math.max( 0, Math.floor( ( c - r + size / 2 ) / step ) );
		const to = c => Math.min( GRID - 1, Math.floor( ( c + r + size / 2 ) / step ) );
		for ( let z = from( a.at.z ); z <= to( a.at.z ); z ++ ) for ( let x = from( a.at.x ); x <= to( a.at.x ); x ++ ) {

			const dx = ( x + 0.5 ) * step - size / 2 - a.at.x, dz = ( z + 0.5 ) * step - size / 2 - a.at.z;
			if ( WAYS.some( ( w, k ) => dx * w[ 0 ] + dz * w[ 1 ] - a.foot[ k ] >= a.reach + step * 0.75 ) ) continue;
			const index = ( z * GRID + x ) * words + ( id >>> 5 );
			bits[ index ] |= mask;
			indices.push( index );

		}
		cells.needsUpdate = true;

	}

	// Visit low bits first. Adjacent cells fold their shared pieces in the same order.
	function each( P, visit ) {

		const c = floor( P.xz.add( size / 2 ).mul( GRID / size ) ).clamp( 0, GRID - 1 ).toVar();
		Loop( { start: int( 0 ), end: int( words ), name: 'word', type: 'int', condition: '<' }, ( { word } ) => {

			const mask = textureLoad( cells, ivec2( int( c.x ).mul( words ).add( word ), int( c.y ) ) ).r.toVar();
			Loop( mask.notEqual( uint( 0 ) ), () => {

				const id = float( uint( word ).mul( uint( 32 ) ).add( countTrailingZeros( mask ) ) ).toVar();
				mask.assign( mask.bitAnd( mask.sub( uint( 1 ) ) ) );
				visit( id );

			} );

		} );

	}

	return { each, move, cells, ways: WAYS };

}
