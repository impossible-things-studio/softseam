// Sand the wind leaves behind things: a tail on the sheltered side, a shallow trench on the other.
// Each spot of ground looks into the wind. A stone it sees there shelters it, less so the further off and the lower that stone is; the sand lies as high as
// its own slope allows (31 degrees), so the tail gets its sharp crest by itself. Any shape a piece has will do, nothing is prepared by hand.
// The look of such tails (drop-shaped, steep sides, a trench upwind): Hesp and Smyth 2017 on shadow dunes. directed-desert (MIT) lays a ready-made drop beside each rock.
import { HalfFloatType, StorageTexture } from 'three/webgpu';
import { exp, float, Fn, instanceIndex, int, Loop, min, mix, smoothstep, texture, textureStore, uint, uniform, uvec2, vec2, vec3, vec4 } from 'three/tsl';

/** renderer: yours, started. long: how far a tail runs, high: the most sand that gathers, dig: how deep the trench is. In the scene's units */
export function makeDrift( { renderer, resolution: N = 320, long = 1.5, high = 0.3, dig = 0.03 }, { size, unit, base, noise, wind, distance } ) {

	if ( ! renderer?.compute ) throw new Error( 'softseam: drift needs an initialized WebGPURenderer' );
	const map = new StorageTexture( N, N ); map.type = HalfFloatType;
	const strength = uniform( 1 ), pixel = uvec2( instanceIndex.mod( uint( N ) ), instanceIndex.div( uint( N ) ) ), STEPS = 16, RISE = 0.4, TAPER = 0.17;

	const settle = Fn( () => {

		const xz = vec2( pixel ).add( 0.5 ).mul( size / N ).sub( size / 2 ).toVar(), rag = noise( vec3( xz.x, 0, xz.y ), 0.16 ).toVar(), p = xz.add( rag.xz.mul( 0.02 * unit ) ).toVar();
		const P = vec3( p.x, base( xz ), p.y ).toVar(), up = vec3( wind.x.negate(), RISE, wind.y.negate() ), here = distance( P ).toVar(), best = here.toVar();
		Loop( { start: int( 1 ), end: int( STEPS ), type: 'int', condition: '<', name: 'upwind' }, ( { upwind } ) => {

			const t = float( upwind ).div( STEPS - 1 ).mul( long * unit ).toVar();
			best.assign( min( best, distance( P.add( up.mul( t ) ) ).add( t.mul( TAPER ) ) ) );

		} );
		const e = 0.03 * unit, ahead = distance( P.add( vec3( wind.x, 0, wind.y ).mul( e ) ) ).sub( here ).div( e ).negate().toVar(); // 1: the stone lies straight downwind
		const m = mix( 0.055 * unit, 0.012 * unit, smoothstep( - 0.2, 0.7, ahead ) ).sub( best ).toVar(), bank = m.add( m.mul( m ).add( ( 0.03 * unit ) ** 2 ).sqrt() ).mul( 0.3 );
		const u = here.div( 0.13 * unit ).max( 0 ).toVar(), trench = smoothstep( 0, 0.35, u ).mul( smoothstep( 1, 0.45, u ) ).sub( smoothstep( 0.8, 1.15, u ).mul( smoothstep( 1.8, 1.2, u ) ).mul( 0.35 ) );
		const h = float( 1 ).sub( exp( bank.div( - high * unit ) ) ).mul( high * unit ).sub( trench.mul( smoothstep( - 0.25, 0.75, ahead ) ).mul( dig * unit ) );
		textureStore( map, pixel, vec4( h, 0, 0, 1 ) );

	} )().compute( N * N );

	// Four reads half a cell apart: without them the light shows the map's cells
	const height = xz => {

		const uv = xz.div( size ).add( 0.5 ).toVar(), edge = min( uv, uv.oneMinus() ), k = 0.5 / N, at = ( x, y ) => texture( map, uv.add( vec2( x, y ) ) ).level( 0 ).x;
		return at( k, k ).add( at( - k, k ) ).add( at( k, - k ) ).add( at( - k, - k ) ).mul( 0.25 ).mul( strength ).mul( smoothstep( 0, 0.05, min( edge.x, edge.y ) ) );

	};
	return { height, strength, settle: () => renderer.compute( settle ) };

}
