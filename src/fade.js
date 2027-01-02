// The line between two things that only touch. Right at it each side shows half of the other one's surface, mirrored across the line, so both show the same there.
// A few pixels further out it keeps its own grain and light and only takes on the other one's colour: mirrored that far, a groove would run on up the wall.
//
// Mirroring: Wicked Engine (Turánszki János, MIT). The colour further out, the clean edge pixels and the band that follows the real surface: realdegrees/meshblend (MIT).
// They search the picture for the line. Here every surface already knows how far its neighbour is and which way, so there is nothing to search but the last few pixels.
import { dot, float, Fn, If, int, ivec2, Loop, Break, mix, mrt, output, property, screenCoordinate, smoothstep, vec2, vec3, vec4 } from 'three/tsl';

export const WAY = property( 'vec4', 'softseamWay' ); // on the picture, from here towards the line: as far as the band is wide | how strongly | how much of the band lies between here and the line
export const WHO = property( 'vec4', 'softseamWho' ); // this piece + 1 | the one it meets + 1. Anything that isn't a piece leaves both at 0

/**
 * Give it your scene pass, and use what you get as the picture:
 *   const scenePass = pass( scene, camera ), pipeline = new THREE.RenderPipeline( renderer, fade( scenePass ) );
 */
export function fade( scenePass ) {

	const mine = mrt( { output, softseamWay: WAY, softseamWho: WHO } ), yours = scenePass.getMRT();
	mine.setClearColor( 'softseamWay', 0, 0 ); mine.setClearColor( 'softseamWho', 0, 0 );
	scenePass.setMRT( yours ? yours.merge( mine ) : mine );
	const picture = scenePass.getTextureNode(), way = scenePass.getTextureNode( 'softseamWay' ), who = scenePass.getTextureNode( 'softseamWho' );

	return Fn( () => {

		const size = ivec2( picture.size( int( 0 ) ) ).toVar(), at = vec2( screenCoordinate.xy ).floor().toVar();
		const pixel = p => ivec2( p ).clamp( ivec2( 0 ), size.sub( 1 ) );
		const load = ( t, p ) => t.load( pixel( p ) ), near = ( a, b ) => a.sub( b ).abs().lessThan( 0.02 );
		const here = load( picture, at ).toVar(), id = load( who, at ).toVar(), W = load( way, at ).toVar();

		// A pixel on the line itself is a mix of the two, and its numbers are too. It follows the one beside it
		If( id.x.greaterThan( 0.5 ).and( id.y.greaterThan( 0.02 ) ), () => {

			for ( const o of [ vec2( 0, 1 ), vec2( 1, 0 ), vec2( 0, - 1 ), vec2( - 1, 0 ) ] ) {

				const side = load( who, at.add( o ) ).toVar();
				If( near( id.x, side.x ).not().and( near( id.x, load( who, at.sub( o ) ).x ).not() ).and( side.y.greaterThan( 0.5 ) ).and( near( side.y, load( who, at.sub( o ) ).x ) ), () => {

					at.addAssign( o ); id.assign( side ); W.assign( load( way, at ) ); here.assign( load( picture, at ) );

				} );

			}

		} );
		const step = W.xy.mul( vec2( size ) ).toVar(), band = step.length().toVar(), lines = float( size.y ).div( 1080 );
		const other = p => near( load( who, p ).x, id.y ), own = p => near( load( who, p ).x, id.x );

		If( W.z.greaterThan( 0.01 ).and( band.greaterThan( 1 ) ).and( id.y.greaterThan( 0.5 ) ), () => {

			// where the other one begins, to half a pixel
			const dir = step.div( band ).toVar(), lo = float( 0 ).toVar(), hi = float( - 1 ).toVar(), t = float( 0 ).toVar(), on = t => at.add( dir.mul( t ) ).add( 0.5 ).floor();
			Loop( { start: int( 1 ), end: int( 12 ), type: 'int', condition: '<=' }, ( { i } ) => {

				t.assign( band.mul( float( i ).div( 12 ).pow( 1.6 ) ).max( float( i ) ) ); // close by, every pixel
				If( t.greaterThan( band.add( 1 ) ), () => { Break(); } );
				If( other( on( t ) ), () => { hi.assign( t ); Break(); } );
				lo.assign( t );

			} );
			// met much sooner than the real distance says: that is something standing in front of the line, not the line
			const sure = smoothstep( 0.35, 0.75, hi.add( 2 ).div( band.mul( W.w ).add( 0.01 ) ) ).toVar();
			If( hi.greaterThan( 0 ).and( sure.greaterThan( 0 ) ), () => {

				Loop( { start: int( 0 ), end: int( 4 ), type: 'int', condition: '<' }, () => {

					const half = lo.add( hi ).mul( 0.5 ).toVar();
					If( other( on( half ) ), () => { hi.assign( half ); } ).Else( () => { lo.assign( half ); } );

				} );
				const strength = W.z.mul( sure ).toVar();
				const take = ( q, whose ) => { // only the pixels of the one asked for count

					const corner = q.floor().toVar(), f = q.sub( corner ).toVar(), sum = vec4( 0 ).toVar();
					for ( const [ x, y ] of [ [ 0, 0 ], [ 1, 0 ], [ 0, 1 ], [ 1, 1 ] ] ) {

						const p = corner.add( vec2( x, y ) ).toVar(), share = ( x ? f.x : f.x.oneMinus() ).mul( y ? f.y : f.y.oneMinus() );
						If( whose( p ), () => { sum.addAssign( vec4( load( picture, p ).rgb, 1 ).mul( share ) ); } );

					}
					return sum;

				};
				If( hi.lessThan( 1.5 ), () => { // the last pixel before the line is often too dark: it shows its surface from a little further in

					const clean = take( at.sub( dir.mul( 1.5 ) ), own );
					If( clean.w.greaterThan( 0.25 ), () => { here.rgb.assign( mix( here.rgb, clean.rgb.div( clean.w ), strength ) ); } );

				} );

				// both colours right at the line, where they stand in the same light
				const theirs = vec4( 0 ).toVar(), ours = vec4( 0 ).toVar(), line = at.add( dir.mul( hi ) ).toVar(), spread = lines.mul( 8 ).max( hi ).toVar(), back = vec2( dir.y.negate(), dir.x ).toVar();
				for ( const [ along, off ] of [ [ - 0.9, 0.25 ], [ - 0.45, 0.6 ], [ 0, 0.3 ], [ 0.45, 0.75 ], [ 0.9, 0.35 ], [ - 0.7, 0.95 ], [ 0.15, 1 ], [ 0.7, 0.9 ] ] ) {

					const a = back.mul( spread.mul( along ) ), b = dir.mul( spread.mul( off ).add( 1.5 ) ), p = line.add( a ).add( b ).add( 0.5 ).floor().toVar(), q = line.add( a ).sub( b ).add( 0.5 ).floor().toVar();
					If( other( p ), () => { theirs.addAssign( vec4( load( picture, p ).rgb, 1 ) ); } ); If( own( q ), () => { ours.addAssign( vec4( load( picture, q ).rgb, 1 ) ); } );

				}
				const light = c => dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ), goal = here.rgb.toVar();
				If( theirs.w.greaterThan( 0.5 ).and( ours.w.greaterThan( 0.5 ) ), () => { goal.assign( theirs.rgb.div( theirs.w ).mul( light( here.rgb ).div( light( ours.rgb.div( ours.w ) ).max( 1e-3 ) ).clamp( 0.25, 2.5 ) ) ); } );
				const mirror = smoothstep( 3, 12, hi.div( lines ) ).oneMinus().toVar();
				If( mirror.greaterThan( 0 ), () => {

					const there = take( at.add( dir.mul( hi.mul( 2 ).max( hi.add( 1.5 ) ) ) ), other );
					goal.assign( mix( goal, there.rgb.div( there.w.max( 1e-4 ) ), mirror.mul( smoothstep( 0, 0.5, there.w ) ) ) );

				} );
				here.rgb.assign( mix( here.rgb, goal, smoothstep( 0, 1, hi.sub( 0.5 ).div( band ).clamp( 0, 1 ).oneMinus() ).mul( strength ).mul( 0.5 ) ) );

			} );

		} );
		return here;

	} )();

}
