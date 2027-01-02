// The ground comes up to whatever stands just above it. The thing itself never moves: where it stands is its maker's choice.
// Each spot of ground looks straight up for an underside. Only the lowest spot of an underside counts as a foot, and only if nothing near it already touches;
// otherwise the slope of a pot or a round stone would be buried. Under a foot the ground then rises in a small hump, no steeper than loose soil lies.
// The height map and the slope of loose ground are as in src/drift.js; the lowest-spot rule is our own.
import { float, Fn, If, instancedArray, instanceIndex, int, Loop, max, min, smoothstep, uint, uvec2, vec2, vec3 } from 'three/tsl';

/** renderer: yours, started. reach: how far above the ground a foot may be and still be met, in the scene's units. near: P => vec2( distance to the nearest piece, its size ). top: the ground, or the water on it */
export function makeMeet( { renderer, resolution: N = 224, reach = 0.22 }, { size, unit, top, noise, near } ) {

	if ( ! renderer?.compute ) throw new Error( 'softseam: meet needs an initialized WebGPURenderer' );
	const gaps = instancedArray( N * N, 'float' ), feet = instancedArray( N * N, 'float' ), hills = instancedArray( N * N, 'float' ), FAR = 1e3, cell = size / N, ROUND = Math.ceil( 0.12 * unit / cell ), WIDE = Math.ceil( ( 2.3 * reach * unit + 0.05 * unit ) / cell );
	const here = uvec2( instanceIndex.mod( uint( N ) ), instanceIndex.div( uint( N ) ) ), at = ( list, i, j ) => list.element( uint( j.clamp( 0, N - 1 ).mul( N ).add( i.clamp( 0, N - 1 ) ) ) );
	const around = ( n, step, use ) => Loop( { start: int( - n ), end: int( n ), type: 'int', condition: '<=', name: 'dj', update: step }, { start: int( - n ), end: int( n ), type: 'int', condition: '<=', name: 'di', update: step }, ( { di, dj } ) => { use( int( here.x ).add( di ), int( here.y ).add( dj ), vec2( float( di ), float( dj ) ).length().mul( cell ) ); } );

	const look = Fn( () => { // how far up to the first underside

		const xz = vec2( here ).add( 0.5 ).mul( cell ).sub( size / 2 ).toVar(), y = top( xz ).toVar(), t = float( 0 ).toVar(), gap = float( FAR ).toVar();
		Loop( { start: int( 0 ), end: int( 24 ), type: 'int', condition: '<', name: 'up' }, () => {

			const n = near( vec3( xz.x, y.add( t ), xz.y ) ).toVar();
			If( n.x.lessThan( 0.003 * unit ).and( gap.equal( FAR ) ).and( t.lessThan( min( n.y.mul( 0.6 ), reach * unit ) ) ), () => { gap.assign( t ); } );
			t.addAssign( n.x.max( 0.006 * unit ) );

		} );
		gaps.element( instanceIndex ).assign( gap );

	} )().compute( N * N );

	const choose = Fn( () => { // is this the lowest spot around?

		const mine = gaps.element( instanceIndex ).toVar(), low = float( FAR ).toVar();
		around( ROUND, 1, ( i, j ) => { low.assign( min( low, at( gaps, i, j ) ) ); } );
		feet.element( instanceIndex ).assign( mine.mul( mine.lessThan( FAR ).and( mine.lessThan( low.add( 0.02 * unit ) ) ).and( low.greaterThan( 0.004 * unit ) ).select( 1, 0 ) ) );

	} )().compute( N * N );

	const heap = Fn( () => {

		const xz = vec2( here ).mul( cell ).toVar(), h = float( 0 ).toVar(), rag = noise( vec3( xz.x, 0, xz.y ), 0.14 ).w.mul( 0.3 ).add( 1 ).toVar();
		around( WIDE, 1, ( i, j, r ) => {

			const foot = at( feet, i, j ).toVar();
			If( foot.greaterThan( 0 ), () => { h.assign( max( h, foot.add( 0.014 * unit ).mul( smoothstep( foot.mul( 2.1 ).add( 0.03 * unit ).mul( rag ), 0.008 * unit, r ) ) ) ); } );

		} );
		hills.element( instanceIndex ).assign( h );

	} )().compute( N * N );

	const height = xz => { // a list, not a texture: a shader may only read 16 of those. Nine reads make it smooth, or the light shows the cells

		const u = xz.div( cell ).add( N / 2 ).toVar(), i = int( u.x.floor() ).toVar(), j = int( u.y.floor() ).toVar(), f = u.fract().sub( 0.5 ).toVar();
		const share = a => [ float( 0.5 ).sub( a ).pow2().mul( 0.5 ), float( 0.75 ).sub( a.pow2() ), a.add( 0.5 ).pow2().mul( 0.5 ) ].map( w => w.toVar() ), X = share( f.x ), Y = share( f.y );
		return [ - 1, 0, 1 ].flatMap( b => [ - 1, 0, 1 ].map( a => at( hills, i.add( a ), j.add( b ) ).mul( X[ a + 1 ] ).mul( Y[ b + 1 ] ) ) ).reduce( ( a, b ) => a.add( b ) );

	};
	return { height, settle: () => renderer.compute( [ look, choose, heap ] ) };

}
