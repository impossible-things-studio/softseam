// softseam: separate pieces that grow together where they touch, worked out live, for three.js WebGPU.
//
// Every surface asks ONE question at its own spot in the world: what is the joined shape here, and who made it?
// Two pieces that meet ask it at the same spot, so they get the same slope, the same colour and the same shade. There is no seam to hide.
//
// The joint itself is Inigo Quilez's quadratic smooth minimum with a material share (iquilezles.org/articles/smin).
import * as THREE from 'three/webgpu';
import {
	abs, cameraViewMatrix, cross, dot, exp, float, floor, Fn, fract, If, int, ivec2, Loop, Break, log, mat4, max, min, mix, modelWorldMatrix, modelWorldMatrixInverse,
	normalLocal, normalize, positionLocal, positionWorld, select, sin, smoothstep, texture3D, textureLoad, time, uniform, varyingProperty, vec2, vec3, vec4
} from 'three/tsl';
import { bake } from './bake.js';
import { cutStone, field as cutField, MAX_PLANES, randomStone } from './cut.js';
import { LOOKS } from './looks.js';
import { noiseTexture } from './noise.js';
import { ORDER, ruleFor, RULES } from './rules.js';

export { bake, cutStone, LOOKS, randomStone, RULES };
export * as looks from './looks.js';

const NEAR = 8, GRID = 96, RES = 32, PER = MAX_PLANES + 6; // pieces a pixel may read, cells of ground a side, cells of a mesh's own grid, texels a piece
const table = ( w, h, format, type, A ) => { const t = new THREE.DataTexture( new A( w * h * ( format === THREE.RedFormat ? 1 : 4 ) ), w, h, format, type ); t.needsUpdate = true; return t; };
const turn = ( q, v ) => v.add( cross( q.xyz, cross( q.xyz, v ).add( v.mul( q.w ) ) ).mul( 2 ) );

/**
 * ground: { kind, height: xz => TSL height }    what the pieces stand in
 * size: how much ground the pieces may use, centred on 0, 0      unit: the size of a typical piece's texture; leave at 1 for stones about half a unit wide
 * wind: [ x, z ] where it blows to     max: how many pieces      rules, looks: your own, laid over the built-in ones
 */
export function softseam( { ground, size = 4, unit = 1, wind = [ 0.8, 0.6 ], max: MAX = 64, rules = {}, looks = {} } ) {

	const RULE = Object.fromEntries( Object.entries( { ...RULES, ...rules } ).map( ( [ k, v ] ) => [ k, { ...v } ] ) ), LOOK = { ...LOOKS, ...looks };
	const pieces = [], bricks = [], kinds = []; let brickTexture = null;
	const amount = uniform( 1 ), waterY = uniform( - 1e4 ), blow = uniform( new THREE.Vector2( ...wind ).normalize() );

	const rows = table( PER, MAX, THREE.RGBAFormat, THREE.FloatType, Float32Array ), touch = table( MAX, MAX, THREE.RedFormat, THREE.FloatType, Float32Array );
	const cells = table( GRID * 2, GRID, THREE.RGBAFormat, THREE.FloatType, Float32Array ), KINDS = 8, law = table( 4, KINDS * KINDS, THREE.RGBAFormat, THREE.FloatType, Float32Array );
	const noise3 = noiseTexture(), kindOf = k => { if ( ! LOOK[ k ] ) throw new Error( `softseam: no look for "${ k }"` ); if ( ! kinds.includes( k ) ) { if ( kinds.length === KINDS ) throw new Error( 'softseam: at most 8 kinds' ); kinds.push( k ); refresh(); } return kinds.indexOf( k ); };
	const noise = ( p, s ) => texture3D( noise3, p.div( unit * 8 * s ) ).level( 0 ).mul( 2 ).sub( 1 );

	/** call after changing seam.rules */
	function refresh() { kinds.forEach( ( a, i ) => kinds.forEach( ( b, j ) => ORDER.forEach( ( key, k ) => { law.image.data[ ( j * KINDS + i ) * 16 + k ] = ruleFor( RULE, a, b )[ key ]; } ) ) ); law.needsUpdate = true; }

	const G = kindOf( ground.kind );

	// ---- the question ------------------------------------------------------------------------------------------------------------------------

	const row = ( x, id ) => textureLoad( rows, ivec2( int( x ), int( id ) ) );
	const rule = ( x, a, b ) => textureLoad( law, ivec2( int( x ), int( b ).mul( KINDS ).add( int( a ) ) ) );
	const empty = new THREE.Data3DTexture( new Uint8Array( 4 ), 1, 1, 1 ); empty.needsUpdate = true;
	const brickNode = texture3D( empty ), brickCount = uniform( 1 );
	const height = xz => float( ground.height( xz ) );

	/** a piece's own distance at p (in its own space): slope and distance, whole-shape slope and worn edge, tone */
	const shape = ( id, p, B ) => {

		const g = vec3( 0, 1, 0 ).toVar(), d = float( 0 ).toVar(), wide = vec3( 0, 1, 0 ).toVar(), worn = float( 0 ).toVar(), tone = float( 0.5 ).toVar();

		If( B.z.lessThan( - 0.5 ), () => { // cut by planes

			const k = B.w.mul( sin( p.x.mul( 9 / unit ).add( 1.3 ) ).mul( sin( p.y.mul( 7 / unit ).add( p.z.mul( 10 / unit ) ).add( 0.7 ) ) ).mul( 0.6 ).add( 1 ) ).toVar(), k2 = B.x.mul( 0.3 ).toVar();
			const top = float( - 1e3 ).toVar(), e = float( 0 ).toVar(), n = vec3( 0 ).toVar(), m = vec3( 0 ).toVar(), t = float( 0 ).toVar();

			Loop( { start: int( 0 ), end: int( MAX_PLANES ), type: 'int', condition: '<', name: 'j' }, ( { j } ) => {

				const q = row( j, id ).toVar(); If( q.w.lessThan( 0 ), () => { Break(); } );
				const x = dot( p, q.xyz ).sub( q.w ).toVar(), up = max( top, x ).toVar(), old = exp( top.sub( up ).div( k ) ).toVar(), now = exp( x.sub( up ).div( k ) ).toVar(); // a running sum, kept in range
				e.assign( e.mul( old ).add( now ) ); n.assign( n.mul( old ).add( q.xyz.mul( now ) ) ); t.assign( t.mul( old ).add( fract( sin( float( j ).mul( 12.9898 ).add( id.mul( 78.233 ) ) ).mul( 43758.5453 ) ).mul( now ) ) );
				m.assign( m.mul( exp( top.sub( up ).div( k2 ) ) ).add( q.xyz.mul( exp( x.sub( up ).div( k2 ) ) ) ) ); top.assign( up );

			} );

			d.assign( top.add( log( e ).mul( k ) ) ); g.assign( normalize( n ) ); wide.assign( normalize( m ) ); worn.assign( smoothstep( 1.05, 1.9, e ) ); tone.assign( t.div( e ) );

		} ).Else( () => { // any mesh, from its own small grid

			const lo = row( MAX_PLANES + 3, id ).toVar(), box = row( MAX_PLANES + 4, id ).xyz.toVar(), u = p.sub( lo.xyz ).div( box ).toVar(), c = u.clamp( 0.5 / RES, 1 - 0.5 / RES ).toVar();
			const s = brickNode.sample( vec3( c.xy, c.z.add( B.z ).div( brickCount ) ) ).level( 0 ).toVar(), out = u.sub( c ).mul( box ).toVar();
			wide.assign( normalize( s.xyz.add( out.mul( 8 ) ).add( vec3( 0, 1e-4, 0 ) ) ) ); d.assign( s.w.add( dot( out, out ).sqrt() ) ); g.assign( wide );

		} );

		return { g, d, wide, worn, tone };

	};

	/** the edge of a contact: where between two distances we are (0: all a, 1: all b), softly, over 4 widths each way */
	const between = t => { const x = t.clamp( - 1, 1 ).toVar(); return select( x.lessThan( 0 ), x.add( 1 ).pow( 2 ).mul( 0.5 ), float( 1 ).sub( x.oneMinus().pow( 2 ).mul( 0.5 ) ) ); };
	const joint = ( a, b, w, round ) => { const h = max( w.mul( 4 ).sub( abs( a.sub( b ) ) ), 0 ).div( w.mul( 4 ) ), low = min( a, b ).toVar(); return mix( min( low, a.add( b ).sub( w ).mul( 0.7071 ) ), low.sub( h.mul( h ).mul( w ) ), round ); };

	/** everything at P, asked by the piece `own` (-1: the ground). Rows: slope, distance | whole-shape slope, the ground's share | piece, second piece, their distances | distance to the ground, tone, worn, size */
	const field = Fn( ( [ P, own, ownN, ownD ] ) => {

		const d = float( 1e3 ).toVar(), g = vec3( 0, 1, 0 ).toVar(), wide = vec3( 0, 1, 0 ).toVar(), top = float( - 1 ).toVar(), topK = float( 0 ).toVar(), topS = float( unit * 0.3 ).toVar(), tone = float( 0.5 ).toVar(), worn = float( 0 ).toVar();
		const first = float( 1e3 ).toVar(), second = float( 1e3 ).toVar(), mate = float( - 1 ).toVar(), sum = float( 0 ).toVar(), sumS = float( 0 ).toVar(), sumN = vec3( 0 ).toVar(), sum0 = vec4( 0 ).toVar(), sum1 = vec4( 0 ).toVar(), wob = noise( P, 0.11 ).w.toVar();
		const c = floor( P.xz.add( size / 2 ).mul( GRID / size ) ).clamp( 0, GRID - 1 ).toVar(), list = textureLoad( cells, ivec2( int( c.x.mul( 2 ) ), int( c.y ) ) ).toVar();

		Loop( { start: int( 0 ), end: int( NEAR ), type: 'int', condition: '<', name: 'i' }, ( { i } ) => {

			If( i.equal( 4 ), () => { list.assign( textureLoad( cells, ivec2( int( c.x.mul( 2 ).add( 1 ) ), int( c.y ) ) ) ); } );
			const id = list.element( i.mod( 4 ) ).sub( 1 ).toVar(); If( id.lessThan( - 0.5 ), () => { Break(); } );
			const A = row( MAX_PLANES, id ).toVar(), B = row( MAX_PLANES + 2, id ).toVar(), more = row( MAX_PLANES + 5, id ).toVar(), r = P.sub( A.xyz ).toVar(), S = B.x.mul( A.w ).toVar(), reach = more.x.add( S.mul( 1.2 ) );

			If( dot( r, r ).lessThan( reach.mul( reach ) ), () => {

				const q = row( MAX_PLANES + 1, id ).toVar(), back = vec4( q.xyz.negate(), q.w ), mine = abs( own.sub( id ) ).lessThan( 0.5 ).and( B.z.greaterThan( - 0.5 ) );
				const s = shape( id, turn( back, r ).div( A.w ).toVar(), B ), e = select( mine, ownD, s.d.mul( A.w ) ).toVar(), n = select( mine, ownN, turn( q, s.g ) ).toVar(), nw = turn( q, s.wide ).toVar();
				const k = max( e, 0 ).add( 0.03 * unit ).pow( - 2 ).toVar(); // what the ground feels is shared out by nearness, or it would jump where the nearest piece changes
				sum.addAssign( k ); sumS.addAssign( S.mul( k ) ); sumN.addAssign( nw.mul( k ) ); sum0.addAssign( rule( 0, B.y, G ).mul( k ) ); sum1.addAssign( rule( 1, B.y, G ).mul( k ) );

				If( top.lessThan( - 0.5 ), () => { d.assign( e ); g.assign( n ); wide.assign( nw ); top.assign( id ); topK.assign( B.y ); topS.assign( S ); tone.assign( s.tone ); worn.assign( s.worn ); first.assign( e ); } ).Else( () => {

					const R = rule( 0, topK, B.y ).toVar(), small = min( S, topS ).toVar(), T = textureLoad( touch, ivec2( int( id ), int( top ) ) ).r;
					const w = R.x.mul( small ).mul( T ).mul( wob.mul( 0.9 ).add( 1 ) ).mul( dot( g, n ).clamp( 0, 1 ).pow( 4 ).mul( 1.5 ).add( 1 ) ).mul( amount ).min( small.mul( 0.25 ) ).max( small.mul( 1e-4 ) ).toVar();
					const m = between( d.sub( e ).div( w.mul( 4 ) ) ).toVar(), nearer = e.lessThan( first ).toVar();
					d.assign( joint( d, e, w, R.y ) ); g.assign( normalize( mix( g, n, m ) ) ); wide.assign( normalize( mix( wide, nw, m ).add( vec3( 0, 1e-4, 0 ) ) ) ); tone.assign( mix( tone, s.tone, m ) ); worn.assign( mix( worn, s.worn, m ) );
					mate.assign( select( nearer, top, select( e.lessThan( second ), id, mate ) ) ); second.assign( select( nearer, first, min( second, e ) ) ); first.assign( min( first, e ) );
					If( nearer, () => { top.assign( id ); topK.assign( B.y ); topS.assign( S ); } );

				} );

			} );

		} );

		// the ground, last. It lies deep on the sheltered side, thin under an overhang, and the wind digs in front of a piece
		const eps = unit * 0.01, y0 = height( P.xz ).toVar(), nG = normalize( vec3( y0.sub( height( P.xz.add( vec2( eps, 0 ) ) ) ), eps, y0.sub( height( P.xz.add( vec2( 0, eps ) ) ) ) ) ).toVar(), y = y0.toVar(), b = float( 0 ).toVar(), share = float( 1 ).toVar();

		If( top.greaterThan( - 0.5 ), () => {

			const R = sum0.div( sum ).toVar(), Q = sum1.div( sum ).toVar(), S = sumS.div( sum ).toVar(), side = sumN.div( sum ).toVar(), u = dot( side.xz, blow ).toVar(), fall = x => max( float( 1 ).sub( max( x, 0 ) ), 0 ).pow( 2 );
			y.addAssign( S.mul( amount ).mul( u.clamp( 0, 1 ).pow( 2 ).mul( R.x ).mul( 0.5 ).mul( fall( d.div( S.mul( 1.2 ) ) ) ).mul( Q.x.sub( Q.y ).clamp( 0, 1 ) ).sub( u.negate().clamp( 0, 1 ).mul( Q.w ).mul( fall( d.div( S.mul( 0.6 ) ) ) ) ) ) );
			b.assign( P.y.sub( y ).mul( nG.y ) );
			const lee = mix( Q.y, Q.x, smoothstep( - 0.6, 0.9, u ) ).mul( mix( Q.z, 1, smoothstep( - 0.4, 0.1, side.y ) ) ), ragged = noise( P, 0.3 ).w.mul( 0.7 ).add( noise( P.mul( R.w ), 0.3 ).w.mul( 0.5 ) ).add( 1 );
			const w = R.x.mul( S ).mul( lee ).mul( ragged ).mul( amount ).clamp( S.mul( 1e-4 ), S.mul( 0.25 ) ).toVar(), t = d.sub( b ).toVar(), m = between( t.div( w.mul( 4 ) ) ).toVar();
			share.assign( between( t.div( w.mul( 4 ) ).add( R.z.mul( amount ) ) ) );
			d.assign( joint( d, b, w, R.y ) ); g.assign( normalize( mix( g, nG, m ) ) ); wide.assign( normalize( mix( wide, nG, m ) ) );

		} ).Else( () => { b.assign( P.y.sub( y ).mul( nG.y ) ); d.assign( b ); g.assign( nG ); wide.assign( nG ); } );

		return mat4( vec4( g, d ), vec4( wide, share ), vec4( top, mate, first, second ), vec4( b, tone, worn, topS ) );

	} );

	/** how much of the ground's material lies on top. A small stone is covered whole or not at all */
	const cap = ( F, P, K ) => {

		const id = F.element( 2 ).x, S = F.element( 3 ).w, g = F.element( 0 ), wide = F.element( 1 ), c = rule( 2, K, G ).w, line = float( 1.02 ).sub( c.mul( 0.32 ) );
		const each = smoothstep( line.sub( 0.05 ), line.add( 0.05 ), wide.y.mul( 0.72 ).add( g.y.mul( 0.28 ) ).add( noise( P, 0.09 ).w.mul( 0.16 ) ).add( noise( P, 0.03 ).w.mul( 0.05 ) ) );
		const whole = smoothstep( 0.2, 0.34, wide.y.add( noise( P, 0.04 ).w.mul( 0.12 ) ) ).mul( select( fract( sin( id.mul( 91.7 ).add( 3.1 ) ).mul( 4375.85 ) ).lessThan( 0.6 ), 1, 0 ) );
		return mix( each, whole, smoothstep( 0.13, 0.07, S.div( unit ) ) ).mul( select( c.greaterThan( 0.01 ).and( id.greaterThan( - 0.5 ) ), 1, 0 ) );

	};

	// ---- the skins ---------------------------------------------------------------------------------------------------------------------------

	const own = uniform( - 1 ).onObjectUpdate( ( { object } ) => object.userData.softseam ?? - 1 );
	const kindAt = id => row( MAX_PLANES + 2, max( id, 0 ) ).y;

	/** out to the joined shape. What lies inside a neighbour goes deeper instead, so two skins never share one surface */
	const moved = varyingProperty( 'vec4', 'softseamMoved' ); // the skin's own slope, and how far it was moved along it
	const position = Fn( () => {

		const p0 = modelWorldMatrix.mul( vec4( positionLocal, 1 ) ).xyz.toVar(), n = normalize( modelWorldMatrix.mul( vec4( normalLocal, 0 ) ).xyz ).toVar(), p = p0.toVar(), isG = own.lessThan( - 0.5 ).toVar();
		If( isG, () => { p.y.assign( height( p.xz ) ); } ); // wherever the ground's mesh was put, it starts from its height
		const F = field( p, own, n, float( 0 ) ).toVar(), C = F.element( 2 ).toVar(), S = F.element( 3 ).w.toVar(), b = F.element( 3 ).x;
		const mate = select( abs( C.x.sub( own ) ).lessThan( 0.5 ), C.w, C.z ), other = select( isG, C.z, min( mate, b ) ).toVar();
		const t = smoothstep( S.mul( - 0.3 ), S.mul( - 0.1 ), select( isG, C.z, b ) ).mul( select( isG, 1, smoothstep( S.mul( - 0.02 ), 0, mate ) ) ).toVar(); // deep in the soft ground may still come up; inside another stone may not, or single points would stand out of the joint as spikes
		const go = () => { const g = F.element( 0 ), way = select( isG, vec3( 0, float( 1 ).div( g.y.max( 0.4 ) ), 0 ), g.xyz ); p.subAssign( way.mul( g.w.clamp( S.mul( - 0.4 ), S.mul( 0.4 ) ) ).mul( t ) ); }; // the ground only rises and sinks, so it can't fold
		go();
		F.assign( field( p, own, n, dot( p.sub( p0 ), n ) ) ); go();
		If( isG, () => { p.y.assign( min( p.y, height( p.xz ).add( S.mul( 0.45 ) ) ) ); } ); // in a crack between two steep pieces it would climb out at the top
		p.addAssign( vec3( 0, 1, 0 ).mul( select( own.greaterThan( - 0.5 ), cap( F, p, kindAt( own ) ).mul( min( S.mul( 0.07 ), unit * 0.022 ) ).mul( t ).mul( smoothstep( 0, S.mul( 0.08 ), mate ) ), 0 ) ) );
		p.subAssign( n.mul( t.oneMinus() ).mul( min( other.negate(), S.mul( 0.3 ) ).max( 0 ) ) );
		moved.assign( vec4( n, dot( p.sub( p0 ), n ) ) );
		return modelWorldMatrixInverse.mul( vec4( p, 1 ) ).xyz;

	} )();

	/** the answer turned into a surface. Rows: slope, roughness | colour, contact shade */
	const shade = Fn( ( [ P ] ) => {

		const F = field( P, own, normalize( moved.xyz ), moved.w ).toVar(), g = F.element( 0 ).xyz, wide = F.element( 1 ).xyz, id = F.element( 2 ).x.toVar(), mate = F.element( 2 ).y, first = F.element( 2 ).z, second = F.element( 2 ).w, b = F.element( 3 ).x, S = F.element( 3 ).w.toVar();
		const n = g.toVar(), color = vec3( 0 ).toVar(), rough = float( 0.9 ).toVar(), high = float( 0 ).toVar(), dim = float( 1 ).toVar(), v = float( 1 ).toVar(), damp = float( 0 ).toVar();

		If( id.greaterThan( - 0.5 ), () => {

			const A = row( MAX_PLANES, id ).toVar(), q = row( MAX_PLANES + 1, id ).toVar(), K = kindAt( id ).toVar(), R = rule( 2, K, G ).toVar(), Q = rule( 3, K, G ).toVar(), p = turn( vec4( q.xyz.negate(), q.w ), P.sub( A.xyz ) ).toVar();
			const at = { p, P, n: g, tone: F.element( 3 ).y, worn: F.element( 3 ).z, seed: fract( sin( id.mul( 12.9898 ).add( 4.1 ) ).mul( 4375.85 ) ).toVar(), noise, wind: blow, unit, on: float( 0 ) }, bump = vec3( 0 ).toVar();
			const wear = look => { color.assign( look.color ); rough.assign( look.rough ); high.assign( look.high ); bump.assign( look.bump ); };
			let chain = null; kinds.forEach( ( k, i ) => { if ( i === G ) return; const is = abs( K.sub( i ) ).lessThan( 0.5 ), put = () => wear( LOOK[ k ]( at ) ); chain = chain ? chain.ElseIf( is, put ) : If( is, put ); } );
			n.assign( normalize( n.sub( turn( q, bump ) ) ) );

			// against the second piece: a dark line, contact shade, and the ground's material caught in the crack where it faces up
			const M = rule( 2, K, kindAt( mate ) ).toVar(), fill = rule( 3, K, kindAt( mate ) ).z, T = textureLoad( touch, ivec2( int( id ), int( max( mate, 0 ) ) ) ).r.mul( select( mate.greaterThan( - 0.5 ), amount, 0 ) ).toVar();
			const close = smoothstep( S.mul( 0.09 ), S.mul( 0.03 ), second ).mul( T ).toVar(), line = smoothstep( M.z.mul( S ), M.z.mul( S ).mul( 0.25 ), abs( first.sub( second ) ).add( noise( P, 0.05 ).w.mul( 0.012 ).mul( S ) ) ).mul( close ).mul( select( M.z.greaterThan( 0 ), 1, 0 ) );
			color.mulAssign( line.mul( - 0.75 ).add( 1 ) );
			dim.mulAssign( M.x.mul( exp( max( second, 0 ).div( M.y.mul( S ).negate() ) ) ).mul( T ).oneMinus() );
			dim.mulAssign( R.x.mul( exp( max( max( first, b ), 0 ).div( R.y.mul( S ).negate() ) ) ).mul( amount ).oneMinus() );

			// how much of the ground's material is here: what banked up, what lies on top, what fell in the crack
			v.assign( max( F.element( 1 ).w, max( cap( F, P, K ), fill.mul( smoothstep( S.mul( 0.05 ), S.mul( 0.015 ), second ) ).mul( T ).mul( smoothstep( 0.35, 0.75, g.y ) ).mul( 0.8 ) ) ) );
			damp.assign( smoothstep( Q.x.mul( S ).mul( 1.6 ), 0, b.sub( rule( 0, K, G ).x.mul( S ).mul( 1.3 ) ) ).mul( Q.y ).mul( amount ) );

		} );

		const fall = LOOK[ ground.kind ]( { p: P, P, n: g, tone: float( 0.5 ), worn: float( 0 ), seed: float( 0.5 ), noise, wind: blow, unit, on: select( id.greaterThan( - 0.5 ), F.element( 1 ).w.oneMinus(), 0 ) } );
		const low = fall.high.toVar(), upper = max( high.add( v.oneMinus() ), low.add( v ) ).sub( 0.12 ).toVar(), hs = max( high.add( v.oneMinus() ).sub( upper ), 0 ), hg = max( low.add( v ).sub( upper ), 0 ).toVar(); // the higher detail wins, so cracks fill first
		const cover = mix( hg.div( hs.add( hg ).max( 1e-4 ) ).mul( smoothstep( 0.02, 0.12, v ) ), 1, smoothstep( 0.9, 1, v ) ).toVar();

		const lip = cover.mul( cover.oneMinus() ).mul( 4 ).mul( select( id.greaterThan( - 0.5 ), 1, 0 ) ), ng = normalize( mix( g, wide, cover.oneMinus().mul( 0.3 ).add( 0.25 ) ).sub( fall.bump ).add( vec3( wide.x, 0, wide.z ).mul( lip ).mul( 0.45 ) ) );
		color.mulAssign( damp.oneMinus() ); rough.assign( mix( rough, 0.45, damp ) );
		color.assign( mix( color, fall.color, cover ) ); rough.assign( mix( rough, fall.rough, cover ) ); n.assign( normalize( mix( n, ng, cover ) ) );

		const wet = smoothstep( float( 0.05 * unit ), 0, P.y.sub( waterY ).sub( noise( P, 0.12 ).w.mul( 0.03 * unit ) ) ).toVar(); // under water, and just above it
		color.mulAssign( wet.mul( - 0.5 ).add( 1 ) ); rough.assign( mix( rough, 0.22, wet ) );

		return mat4( vec4( n, rough ), vec4( color.mul( dim.mul( 0.45 ).add( 0.55 ) ), dim ), vec4( cover, wet, 0, 0 ), vec4( 0 ) );

	} );

	let skin = null;
	/** the one material every piece and the ground wear */
	function material() {

		if ( skin ) return skin;
		const s = shade( positionWorld ).toVar();
		skin = new THREE.MeshStandardNodeMaterial( { metalness: 0 } );
		skin.positionNode = position; skin.colorNode = s.element( 1 ).xyz; skin.aoNode = s.element( 1 ).w; skin.roughnessNode = s.element( 0 ).w; skin.normalNode = normalize( cameraViewMatrix.mul( vec4( s.element( 0 ).xyz, 0 ) ).xyz );
		return skin;

	}

	/** still or moving water at waterLevel, with foam where it meets anything */
	function water( { shallow = [ 0.16, 0.42, 0.42 ], deep = [ 0.012, 0.085, 0.12 ], foam = 0.05 } = {} ) {

		const s = Fn( ( [ P ] ) => {

			const F = field( P, float( - 1 ), vec3( 0, 1, 0 ), float( 0 ) ).toVar(), depth = P.y.sub( height( P.xz ) ).max( 0 ).toVar(), near = min( F.element( 2 ).z, depth.mul( 1.6 ) ).toVar();
			const a = noise( vec3( P.x, time.mul( 0.05 * unit ), P.z ), 0.16 ).toVar(), c = noise( vec3( P.x, time.mul( 0.04 * unit ), P.z ).add( vec3( time.mul( 0.02 * unit ), 0, 0 ) ), 0.05 ).toVar();
			const swell = sin( time.mul( 0.9 ).add( a.w.mul( 3 ) ) ).mul( 0.3 ).add( 0.9 ), white = smoothstep( 0.35, 0.8, float( 1 ).sub( near.div( foam * unit ).div( swell ) ).add( c.w.mul( 0.9 ) ).add( a.w.mul( 0.5 ) ) ).mul( 0.85 ).mul( amount ).toVar();
			const n = normalize( vec3( 0, 1, 0 ).sub( vec3( a.x.mul( 0.09 ).add( c.x.mul( 0.05 ) ), 0, a.z.mul( 0.09 ).add( c.z.mul( 0.05 ) ) ) ).add( vec3( c.x, 0, c.z ).mul( white ).mul( 0.2 ) ) );
			const body = exp( depth.div( - 0.16 * unit ) ).toVar();
			return mat4( vec4( n, mix( 0.07, 0.7, white ) ), vec4( mix( mix( vec3( ...deep ), vec3( ...shallow ), body ), vec3( 0.88, 0.93, 0.93 ), white ), max( white, body.oneMinus().mul( 0.86 ).add( 0.1 ) ) ), vec4( 0 ), vec4( 0 ) );

		} )( positionWorld ).toVar();

		const m = new THREE.MeshStandardNodeMaterial( { transparent: true, metalness: 0 } );
		m.colorNode = s.element( 1 ).xyz; m.opacityNode = s.element( 1 ).w; m.roughnessNode = s.element( 0 ).w; m.normalNode = normalize( cameraViewMatrix.mul( vec4( s.element( 0 ).xyz, 0 ) ).xyz );
		return m;

	}

	// ---- the pieces --------------------------------------------------------------------------------------------------------------------------

	const v3 = new THREE.Vector3(), s3 = new THREE.Vector3(), inv = new THREE.Matrix4();

	/** put a mesh in the group. kind: 'stone', 'wood', or one of your looks. A cutStone() is read from its planes, any other closed mesh is baked once */
	function add( mesh, { kind = 'stone' } = {} ) {

		if ( pieces.length === MAX ) throw new Error( `softseam: more than ${ MAX } pieces, raise max` );
		const id = pieces.length, geometry = mesh.geometry, cut = geometry.userData.cut, pos = geometry.getAttribute( 'position' ), o = id * PER * 4, D = rows.image.data; geometry.computeBoundingBox();
		const box = geometry.boundingBox.getSize( new THREE.Vector3() ), half = Math.min( box.x, box.y, box.z ) / 2, points = [], every = Math.max( 1, Math.floor( pos.count / 500 ) ); let ball = 0, brick = - 1;
		for ( let i = 0; i < pos.count; i ++ ) { v3.fromBufferAttribute( pos, i ); ball = Math.max( ball, v3.length() ); if ( i % every === 0 ) points.push( v3.clone() ); }

		if ( cut ) for ( let i = 0; i < MAX_PLANES; i ++ ) D.set( cut.planes[ i ] ?? [ 0, 0, 0, - 1 ], o + i * 4 );
		else {

			brick = bricks.findIndex( b => b.geometry === geometry );
			if ( brick < 0 ) { brick = bricks.length; bricks.push( { geometry, ...bake( geometry, RES ) } ); brickTexture = null; }
			D.set( [ ...bricks[ brick ].min, 0, ...bricks[ brick ].size, 0 ], o + ( MAX_PLANES + 3 ) * 4 );

		}

		D.set( [ half, kindOf( kind ), brick, cut ? cut.worn : 0 ], o + ( MAX_PLANES + 2 ) * 4 );
		pieces.push( { mesh, kind, cut, brick, half, ball, points, was: new THREE.Matrix4().makeScale( 0, 0, 0 ), row: o, foot: [] } );
		mesh.userData.softseam = id; mesh.material = material(); skin.needsUpdate = true;
		return mesh;

	}

	/** the ground's own mesh: flat or already shaped, its points a good deal closer together than a joint is wide */
	function floorMesh( mesh ) { mesh.userData.softseam = - 1; mesh.material = material(); return mesh; }

	const distance = ( a, p ) => { // p in the piece's own space

		if ( a.cut ) return cutField( a.cut.planes, a.cut.worn, p.x, p.y, p.z );
		const b = bricks[ a.brick ], i = [ p.x, p.y, p.z ].map( ( v, k ) => Math.floor( ( v - b.min[ k ] ) / b.size[ k ] * RES ) );
		return i.some( v => v < 0 || v >= RES ) ? 1e3 : b.data[ ( i[ 0 ] + RES * ( i[ 1 ] + RES * i[ 2 ] ) ) * 4 + 3 ];

	};
	const deep = ( a, b ) => { let d = 1e3; inv.copy( b.mesh.matrixWorld ).invert().multiply( a.mesh.matrixWorld ); for ( const p of a.points ) d = Math.min( d, distance( b, v3.copy( p ).applyMatrix4( inv ) ) ); return - d * b.scale; };
	const WAYS = Array.from( { length: 12 }, ( _, i ) => [ Math.cos( i * Math.PI / 6 ), Math.sin( i * Math.PI / 6 ) ] );

	/** once a frame. It does nothing until a piece has moved */
	function update() {

		if ( ! brickTexture && bricks.length ) {

			const n = RES ** 3 * 4, all = new Uint16Array( n * bricks.length ); bricks.forEach( ( b, k ) => b.data.forEach( ( v, i ) => { all[ k * n + i ] = THREE.DataUtils.toHalfFloat( v ); } ) );
			brickTexture = new THREE.Data3DTexture( all, RES, RES, RES * bricks.length ); brickTexture.format = THREE.RGBAFormat; brickTexture.type = THREE.HalfFloatType; brickTexture.minFilter = brickTexture.magFilter = THREE.LinearFilter; brickTexture.needsUpdate = true;
			brickNode.value.dispose(); brickNode.value = brickTexture; brickCount.value = bricks.length;

		}

		const gone = pieces.filter( a => { a.mesh.updateWorldMatrix( true, false ); return ! a.was.equals( a.mesh.matrixWorld ); } ); if ( gone.length === 0 ) return false;

		for ( const a of gone ) {

			a.was.copy( a.mesh.matrixWorld ); const at = new THREE.Vector3(), q = new THREE.Quaternion(); a.was.decompose( at, q, s3 ); a.scale = s3.x; a.at = at; a.reach = a.half * a.scale * 1.2;
			rows.image.data.set( [ at.x, at.y, at.z, a.scale, q.x, q.y, q.z, q.w ], a.row + MAX_PLANES * 4 ); rows.image.data[ a.row + ( MAX_PLANES + 5 ) * 4 ] = a.ball * a.scale;
			a.foot = WAYS.map( () => - Infinity ); for ( const p of a.points ) { v3.copy( p ).applyMatrix4( a.was ).sub( at ); WAYS.forEach( ( w, i ) => { a.foot[ i ] = Math.max( a.foot[ i ], v3.x * w[ 0 ] + v3.z * w[ 1 ] ); } ); }

		}

		pieces.forEach( ( a, i ) => pieces.forEach( ( b, j ) => { // who really presses into whom: two stones that only stand close are never joined

			if ( j <= i || ! gone.includes( a ) && ! gone.includes( b ) ) return;
			const w = ruleFor( RULE, a.kind, b.kind ).width * Math.min( a.half * a.scale, b.half * b.scale ), t = a.at.distanceTo( b.at ) > a.ball * a.scale + b.ball * b.scale ? 0 : Math.min( 1, Math.max( 0, Math.max( deep( a, b ), deep( b, a ) ) / Math.max( 0.5 * w, 1e-6 ) ) );
			touch.image.data[ i * MAX + j ] = touch.image.data[ j * MAX + i ] = t;

		} ) );

		const near = Array.from( { length: GRID * GRID }, () => [] ), step = size / GRID; let crowded = 0;
		pieces.forEach( ( a, i ) => {

			const r = a.ball * a.scale + a.reach + step, from = c => Math.max( 0, Math.floor( ( c - r + size / 2 ) / step ) ), to = c => Math.min( GRID - 1, Math.floor( ( c + r + size / 2 ) / step ) );
			for ( let z = from( a.at.z ); z <= to( a.at.z ); z ++ ) for ( let x = from( a.at.x ); x <= to( a.at.x ); x ++ ) {

				const dx = ( x + 0.5 ) * step - size / 2 - a.at.x, dz = ( z + 0.5 ) * step - size / 2 - a.at.z; let d = - Infinity; WAYS.forEach( ( w, k ) => { d = Math.max( d, dx * w[ 0 ] + dz * w[ 1 ] - a.foot[ k ] ); } );
				if ( d < a.reach + step * 0.75 ) near[ z * GRID + x ].push( [ d, i ] );

			}

		} );

		const C = cells.image.data.fill( 0 ); near.forEach( ( l, c ) => { if ( l.length > NEAR ) { crowded ++; l = l.sort( ( p, q ) => p[ 0 ] - q[ 0 ] ).slice( 0, NEAR ); } l.sort( ( p, q ) => p[ 1 ] - q[ 1 ] ).forEach( ( q, k ) => { C[ c * 8 + k ] = q[ 1 ] + 1; } ); } );
		if ( crowded && ! update.said ) { update.said = true; console.warn( `softseam: ${ crowded } spots have more than ${ NEAR } pieces near; the furthest are left out there` ); }
		rows.needsUpdate = touch.needsUpdate = cells.needsUpdate = true; return true;

	}

	return { add, floor: floorMesh, update, water, refresh, rules: RULE, amount, wind: blow, waterLevel: waterY, pieces };

}
