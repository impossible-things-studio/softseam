import { DataTexture, FloatType, HalfFloatType, RGBAFormat, StorageTexture } from 'three/webgpu';
import {
	dot, float, Fn, If, instanceIndex, instancedArray, int, ivec2, Loop, max, min, mix, normalize,
	smoothstep, texture, textureLoad, textureStore, uint, uniform, uvec2, vec2, vec3, vec4
} from 'three/tsl';

/** Persistent compression in ground space. The first pass owns one sample per invocation.
 * Filtering starts only after all the new contacts have landed. */
export function makeTracks( { renderer, depth = 0.055, resolution: N = 256 }, { size, unit, capacity, base, pose, distance } ) {

	if ( ! renderer?.compute ) throw new Error( 'softseam: tracks need an initialized WebGPURenderer' );
	if ( ! Number.isFinite( depth ) || depth < 0 ) throw new RangeError( 'softseam: tracks.depth must be finite and nonnegative' );
	if ( ! Number.isInteger( N ) || N < 16 || N > 1024 ) throw new RangeError( 'softseam: tracks.resolution must be an integer from 16 to 1024' );

	const pressure = instancedArray( N * N, 'float' ), map = new StorageTexture( N, N );
	map.type = HalfFloatType;
	const moves = new DataTexture( new Float32Array( capacity * 12 ), 3, capacity, RGBAFormat, FloatType );
	const count = uniform( 0, 'int' ), strength = uniform( 1 );
	const pixel = () => uvec2( instanceIndex.mod( uint( N ) ), instanceIndex.div( uint( N ) ) );

	const press = Fn( () => {

		const xz = vec2( pixel() ).add( 0.5 ).mul( size / N ).sub( size / 2 ).toVar();
		const P = vec3( xz.x, base( xz ), xz.y ).toVar(), peak = pressure.element( instanceIndex ).toVar();
		Loop( { start: int( 0 ), end: count, name: 'stroke', type: 'int', condition: '<' }, ( { stroke } ) => {

			const info = textureLoad( moves, ivec2( 0, stroke ) ).toVar(), prev = textureLoad( moves, ivec2( 1, stroke ) ).toVar();
			const id = info.x, steps = info.y, next = pose( id, 0 ).toVar();
			const path = next.xyz.sub( prev.xyz ).toVar(), r = P.sub( prev.xyz ).toVar();
			const offset = r.sub( path.mul( dot( r, path ).div( dot( path, path ).max( 1e-10 ) ).clamp( 0, 1 ) ) ).toVar();
			// Reject the swept bounding sphere before walking the poses.
			If( dot( offset, offset ).lessThanEqual( info.z.mul( info.z ) ), () => {

				const q0 = textureLoad( moves, ivec2( 2, stroke ) ).toVar(), q1 = pose( id, 1 ).toVar(), B = pose( id, 2 ).toVar();
				Loop( { start: int( 0 ), end: int( steps ), type: 'int', name: 'sampleIndex', condition: '<=' }, ( { sampleIndex } ) => {

					const t = float( sampleIndex ).div( steps ).toVar(), A = mix( prev, next, t ).toVar();
					const q = normalize( mix( q0, q1, t ) ).toVar();
					const inside = distance( id, P.sub( A.xyz ), A.w, q, B ).negate().toVar();
					const limit = min( B.x.mul( A.w ), 0.18 * unit ).max( 1e-6 ).toVar();
					peak.assign( max( peak, smoothstep( 0, limit.mul( 0.36 ), inside ).mul( limit.div( 0.18 * unit ).sqrt() ) ) );

				} );

			} );

		} );
		pressure.element( instanceIndex ).assign( peak );

	} )().compute( N * N );

	// Two Gaussian kernels share the same reads. Their difference gives a soft
	// bank outside the cut. Separate X and Z passes keep the cost linear in radius.
	const horizontal = instancedArray( N * N, 'vec2' );
	const sigma = Math.min( 4, Math.max( 1, 0.029 * unit * N / size ) ), taps = Math.ceil( sigma * 4 );
	const weights = scale => {

		const a = Array.from( { length: taps * 2 + 1 }, ( _, i ) => Math.exp( - 0.5 * ( ( i - taps ) / scale ) ** 2 ) );
		const sum = a.reduce( ( x, y ) => x + y );
		return a.map( w => w / sum );

	};
	const narrow = weights( sigma ), wide = weights( sigma * 2.1 );
	const blur = alongX => Fn( () => {

		const xy = ivec2( pixel() ).toVar(), result = vec2( 0 ).toVar();
		for ( let i = - taps; i <= taps; i ++ ) {

			const axis = alongX ? xy.x : xy.y;
			const c = axis.add( int( i ) ).clamp( int( 0 ), int( N - 1 ) );
			const index = alongX ? xy.y.mul( int( N ) ).add( c ) : c.mul( int( N ) ).add( xy.x );
			const value = alongX ? pressure.element( index ) : horizontal.element( index );
			result.addAssign( vec2( narrow[ i + taps ], wide[ i + taps ] ).mul( value ) );

		}
		if ( alongX ) horizontal.element( instanceIndex ).assign( result );
		else {

			const cut = result.x, lip = max( 0, result.y.sub( cut ) ).mul( 2.25 ).mul( cut.oneMinus() );
			textureStore( map, pixel(), vec4( lip.sub( cut ), cut, 0, 1 ) );

		}

	} )().compute( N * N );
	const blurX = blur( true ), blurZ = blur( false );

	const erase = Fn( () => {

		pressure.element( instanceIndex ).assign( 0 );
		textureStore( map, pixel(), vec4( 0 ) );

	} )().compute( N * N );

	function record( changed ) {

		let n = 0;
		for ( const a of changed ) {

			if ( ! a.previous ) continue; // no stroke from the origin on first placement
			const { at, scale, q } = a.previous, radius = a.ball * Math.max( scale, a.scale );
			const travel = at.distanceTo( a.at ) + radius * q.angleTo( a.q ) + a.ball * Math.abs( scale - a.scale );
			const stride = Math.max( size / N, a.half * Math.min( scale, a.scale ) * 0.28 );
			const steps = Math.min( 64, Math.max( 1, Math.ceil( travel / stride ) ) );
			const sign = q.dot( a.q ) < 0 ? - 1 : 1;
			moves.image.data.set( [ a.id, steps, radius, 0, at.x, at.y, at.z, scale, sign * q.x, sign * q.y, sign * q.z, sign * q.w ], n ++ * 12 );

		}
		if ( ! n ) return;
		count.value = n;
		moves.needsUpdate = true;
		renderer.compute( [ press, blurX, blurZ ] );

	}

	const sample = xz => {

		const uv = xz.div( size ).add( 0.5 );
		const edge = min( uv, uv.oneMinus() );
		return texture( map, uv ).level( 0 ).xy.mul( strength ).mul( smoothstep( 0, 3 / N, min( edge.x, edge.y ) ) );

	};
	const compression = xz => sample( xz ).y;
	return { record, height: xz => sample( xz ).x.mul( depth * unit ), compression,
		controls: { strength, compression, clear: () => renderer.compute( erase ) } };

}
