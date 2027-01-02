// softseam: separate pieces that grow together where they touch, worked out live, for three.js WebGPU.
//
// Every surface asks ONE question at its own spot in the world: what is the joined shape here, and who made it?
// Two pieces that meet ask it at the same spot, so they get the same slope, the same colour and the same shade. There is no seam to hide.
//
// The joint itself is Inigo Quilez's quadratic smooth minimum with a material share (iquilezles.org/articles/smin).
import * as THREE from 'three/webgpu';
import {
	abs, cameraProjectionMatrix, cameraViewMatrix, cameraWorldMatrix, cross, dFdx, dFdy, dot, exp, float, Fn, fract, If, int, ivec2, Loop, Break, log, mat4, max, min, mix, modelWorldMatrix, modelWorldMatrixInverse,
	normalLocal, normalize, normalMap, positionLocal, positionWorld, select, sin, smoothstep, storage, texture, texture3D, textureLoad, time, uniform, varyingProperty, vec2, vec3, vec4, attribute,
} from 'three/tsl';
import { formations } from './formations.js';
import { WAY, WHO } from './fade.js';
import { makeGrass } from './meadow.js';
import { makeTracks } from './tracks.js';
import { neighbours } from './neighbours.js';
import { bake } from './bake.js';
import { cutStone, field as cutField, MAX_PLANES, randomStone } from './cut.js';
import { LOOKS } from './looks.js';
import { noiseTexture } from './noise.js';
import { ORDER, ruleFor, RULES } from './rules.js';
import { broadColour, greenness } from './scan.js';
import { makeBlanket } from './blanket.js';
import { coverShape, COVERS } from './cover.js';
import { makePebbles } from './pebbles.js';
import { makeLitter } from './litter.js';
import { makeDrift } from './drift.js';
import { makeMeet } from './meet.js';
import { fitOf, placeOf, read, retone, toneOf } from './tone.js';
import { fine, keep, surfaceOf, weather } from './props.js';
import { makeIce, snowSun } from './winter.js';

export { bake, COVERS, cutStone, LOOKS, randomStone, RULES };
export * as looks from './looks.js';

const list = ( count, width, type ) => { const value = new THREE.StorageBufferAttribute( count, width ); return { value, node: storage( value, type, count ).toReadOnly() }; }; // a table that doesn't use up one of a shader's 16 textures
const table = ( w, h, format, type, A ) => { const t = new THREE.DataTexture( new A( w * h * ( format === THREE.RedFormat ? 1 : 4 ) ), w, h, format, type ); t.needsUpdate = true; return t; };
const turn = ( q, v ) => v.add( cross( q.xyz, cross( q.xyz, v ).add( v.mul( q.w ) ) ).mul( 2 ) );

/**
 * ground: { kind, height: xz => TSL height }    what the pieces stand in
 * size: how much ground the pieces may use, centred on 0, 0      unit: the size of a typical piece's texture; leave at 1 for stones about half a unit wide
 * blend: optional { width } for continuous mesh-to-mesh joins within a group
 * blend.fill: optional { soil, moss }, two looks. Then a joint is never rounded in rock: what lies in the gap is soil and moss, and the rocks meet in a dark crease
 * cells: how fine each mesh's own grid is, a side
 * blend.cover: 'moss', 'snow' or 'sand', what lies on scans. Snow and sand also fill the gaps, unless blend.fill says otherwise
 * blend.contact: 0 to 1, how much settles where a prop stands against something else. Live: seam.contact.value
 * blend.fade: how far the line between two such things fades to each side, 0.06 by default, 0 is off. Off in snow: that lies too thick for it, and has a real edge. Live: seam.fade.value. Only seen with fade( scenePass ) from fade.js
 * drift: optional { renderer, long, high, dig }. Sand or snow on the ground then gathers behind whatever stands in the wind, and is dug away in front
 * meet: optional { renderer, reach }. Where a piece hovers just above the ground, the ground comes up to meet it. Pieces added with { hangs: true } are left alone
 * fit: optional { renderer, strength }. Props from different makers are brought to one tone, with each other, with the scans and with the soil. Your textures stay as they are. Live: seam.fit.value, 0 to 1
 * sun: optional, your directional light. Snow then sparkles in it, and its shadows get a blue edge
 * tracks: optional { renderer, resolution, depth } for persistent impressions on the ground
 * wind: [ x, z ] where it blows to     max: how many pieces      rules, looks: your own, laid over the built-in ones
 */
export function softseam( { ground, size = 4, unit = 1, wind = [ 0.8, 0.6 ], max: MAX = 64, cells: RES = 32, blend = null, tracks = null, drift = null, meet = null, fit = null, sun = null, rules = {}, looks = {} } ) {

	if ( blend && ( ! Number.isFinite( blend.embed ?? 0.025 ) || blend.embed < 0 ) ) throw new RangeError( 'softseam: blend.embed must be finite and nonnegative' );
	const PER = MAX_PLANES + ( blend ? 11 : 6 ), snowed = blend?.cover === 'snow', sandy = blend?.cover === 'sand', lies = snowed ? LOOKS.snow : sandy && ( looks.dunes ?? LOOKS.dunes ), fillLooks = ( blend?.fill || blend?.cover ) && { soil: lies || LOOKS.soil, moss: lies || LOOKS.moss, ...blend.fill }, COVER = fillLooks && { ...COVERS[ blend.cover ?? 'moss' ], ...blend.coverShape };
	let groups = [];
	const RULE = Object.fromEntries( Object.entries( { ...RULES, ...rules } ).map( ( [ k, v ] ) => [ k, { ...v } ] ) ), LOOK = { ...LOOKS, ...looks };
	const pieces = [], bricks = [], kinds = [], loose = [], caught = []; let brickTexture = null;
	// Negative entries in the contact table mark pairs that blend as one surface.
	const blendWidth = uniform( blend?.width ?? 0.12 ), showBlend = uniform( 0 ), erosion = uniform( 1 );
	// Only for scans: how far the rocks' own tones move to the group's, how wide a neighbour's tone reaches, how much moss, and how strong the shared beds and cracks are.
	const unity = uniform( 0.6 ), reachOf = uniform( blend?.reach ?? 0.3 ), moss = uniform( 0.75 ), geology = uniform( 1 ), fitting = uniform( fit?.strength ?? 0.7 ), contact = uniform( blend?.contact ?? 1 ), fading = uniform( blend?.fade ?? ( snowed ? 0 : 0.06 ) );
	const amount = uniform( 1 ), waterY = uniform( - 1e4 ), blow = uniform( new THREE.Vector2( ...wind ).normalize() );

	const rows = table( PER, MAX, THREE.RGBAFormat, THREE.FloatType, Float32Array ), touch = list( MAX * MAX, 1, 'float' );
	const grid = neighbours( size, MAX ), KINDS = 8, law = list( 4 * KINDS * KINDS, 4, 'vec4' ), touching = ( a, b ) => touch.node.element( int( b ).mul( MAX ).add( int( a ) ) );
	const noise3 = noiseTexture(), kindOf = k => { if ( ! LOOK[ k ] ) throw new Error( `softseam: no look for "${ k }"` ); if ( ! kinds.includes( k ) ) { if ( kinds.length === KINDS ) throw new Error( 'softseam: at most 8 kinds' ); kinds.push( k ); refresh(); } return kinds.indexOf( k ); };
	const noise = ( p, s ) => texture3D( noise3, p.div( unit * 8 * s ) ).level( 0 ).mul( 2 ).sub( 1 );

	/** call after changing seam.rules */
	function refresh() { kinds.forEach( ( a, i ) => kinds.forEach( ( b, j ) => ORDER.forEach( ( key, k ) => { law.value.array[ ( j * KINDS + i ) * 16 + k ] = ruleFor( RULE, a, b )[ key ]; } ) ) ); law.value.needsUpdate = true; }

	const G = kindOf( ground.kind );

	// ---- the question ------------------------------------------------------------------------------------------------------------------------

	const row = ( x, id ) => textureLoad( rows, ivec2( int( x ), int( id ) ) );
	const rule = ( x, a, b ) => law.node.element( int( b ).mul( KINDS ).add( int( a ) ).mul( 4 ).add( int( x ) ) );
	const apart = id => { const T = touching( own, max( id, 0 ) ).toVar(); return T.greaterThanEqual( 0 ).and( T.lessThan( 1.5 ) ); }; // neither grown together nor parts of one object
	const empty = new THREE.Data3DTexture( new Uint8Array( 4 ), 1, 1, 1 ); empty.needsUpdate = true;
	const brickNode = texture3D( empty ), brickCount = uniform( 1 ), toneFrom = uniform( 0 ); // the colour grids lie behind the shape grids: a shader may only read 16 textures
	const base = xz => float( ground.height( xz ) );

	/** a piece's own distance at p (in its own space): slope and distance, whole-shape slope and worn edge, tone */
	const shape = ( id, p, B, distanceOnly = false ) => {

		const g = vec3( 0, 1, 0 ).toVar(), d = float( 0 ).toVar(), wide = vec3( 0, 1, 0 ).toVar(), worn = float( 0 ).toVar(), tone = float( 0.5 ).toVar();

		If( B.z.lessThan( - 0.5 ), () => { // cut by planes

			const k = B.w.mul( sin( p.x.mul( 9 / unit ).add( 1.3 ) ).mul( sin( p.y.mul( 7 / unit ).add( p.z.mul( 10 / unit ) ).add( 0.7 ) ) ).mul( 0.6 ).add( 1 ) ).toVar(), k2 = B.x.mul( 0.3 ).toVar();
			const top = float( - 1e3 ).toVar(), e = float( 0 ).toVar(), n = vec3( 0 ).toVar(), m = vec3( 0 ).toVar(), t = float( 0 ).toVar();

			Loop( { start: int( 0 ), end: int( MAX_PLANES ), type: 'int', condition: '<', name: 'j' }, ( { j } ) => {

				const q = row( j, id ).toVar(); If( q.w.lessThan( 0 ), () => { Break(); } );
				const x = dot( p, q.xyz ).sub( q.w ).toVar(), up = max( top, x ).toVar(), old = exp( top.sub( up ).div( k ) ).toVar(), now = exp( x.sub( up ).div( k ) ).toVar(); // a running sum, kept in range
				e.assign( e.mul( old ).add( now ) );
				if ( distanceOnly ) { top.assign( up ); return; }
				n.assign( n.mul( old ).add( q.xyz.mul( now ) ) ); t.assign( t.mul( old ).add( fract( sin( float( j ).mul( 12.9898 ).add( id.mul( 78.233 ) ) ).mul( 43758.5453 ) ).mul( now ) ) );
				m.assign( m.mul( exp( top.sub( up ).div( k2 ) ) ).add( q.xyz.mul( exp( x.sub( up ).div( k2 ) ) ) ) ); top.assign( up );

			} );

			d.assign( top.add( log( e ).mul( k ) ) );
			if ( distanceOnly ) return;
			g.assign( normalize( n ) ); wide.assign( normalize( m ) ); worn.assign( smoothstep( 1.05, 1.9, e ) ); tone.assign( t.div( e ) );

		} ).Else( () => { // any mesh, from its own small grid

			const lo = row( MAX_PLANES + 3, id ).toVar(), box = row( MAX_PLANES + 4, id ).xyz.toVar(), u = p.sub( lo.xyz ).div( box ).toVar(), c = u.clamp( 0.5 / RES, 1 - 0.5 / RES ).toVar();
			const s = brickNode.sample( vec3( c.xy, c.z.add( B.z ).div( brickCount ) ) ).level( 0 ).toVar(), out = u.sub( c ).mul( box ).toVar();
			d.assign( s.w.add( dot( out, out ).sqrt() ) );
			if ( distanceOnly ) return;
			wide.assign( normalize( s.xyz.add( out.mul( 8 ) ).add( vec3( 0, 1e-4, 0 ) ) ) ); g.assign( wide );

		} );

		return { g, d, wide, worn, tone };

	};

	/** a scan's broad colour at p (in its own space), linear light, and how mossy it is there */
	const broad4 = ( id, p, B ) => {

		const c = p.sub( row( MAX_PLANES + 3, id ).xyz ).div( row( MAX_PLANES + 4, id ).xyz ).clamp( 0.5 / RES, 1 - 0.5 / RES ).toVar();
		return brickNode.sample( vec3( c.xy, c.z.add( B.z ).add( toneFrom ).div( brickCount ) ) ).level( 0 );

	};
	const broad = ( id, p, B ) => broad4( id, p, B ).rgb.pow( 2.2 ).max( 0.003 );
	// How full of soil a joint is at P: packed in one place, open in the next, emptier where the gap faces sideways
	const packed = ( P, up ) => noise( P, 0.15 ).w.mul( 1.5 ).add( noise( P, 0.05 ).w.mul( 0.5 ) ).add( 0.8 ).clamp( 0.3, 1.5 ).mul( smoothstep( - 0.35, 0.65, up ).mul( 0.6 ).add( 0.4 ) );

	const memory = tracks && makeTracks( tracks, {
		size, unit, capacity: MAX, base, pose: ( id, k ) => row( MAX_PLANES + k, id ),
		distance: ( id, r, scale, q, B ) => shape( id, turn( vec4( q.xyz.negate(), q.w ), r ).div( scale ).toVar(), B, true ).d.mul( scale )
	} );
	const formationAt = ( id, P, normal ) => {

		const origin = row( MAX_PLANES + 6, id ), rotation = row( MAX_PLANES + 7, id );
		const back = vec4( rotation.xyz.negate(), rotation.w );
		return { p: turn( back, P.sub( origin.xyz ) ).div( origin.w ), n: turn( back, normal ), rotation, scale: origin.w };

	};
	const many = uniform( 0, 'int' ), met = meet && makeMeet( meet, { size, unit, noise, top: xz => max( base( xz ), waterY ), near: Fn( ( [ P ] ) => { // what floats in water is not met

		const d = float( 10 * unit ).toVar(), ball = float( 0 ).toVar();
		Loop( { start: int( 0 ), end: many, type: 'int', condition: '<', name: 'body' }, ( { body } ) => {

			const a = row( MAX_PLANES, body ).toVar(), r = P.sub( a.xyz ).toVar(), more = row( MAX_PLANES + 5, body ).toVar();
			If( r.length().sub( more.x ).lessThan( d ).and( more.y.lessThan( 0.5 ) ), () => { const q = row( MAX_PLANES + 1, body ), own = shape( float( body ), turn( vec4( q.xyz.negate(), q.w ), r ).div( a.w ).toVar(), row( MAX_PLANES + 2, body ).toVar(), true ).d.mul( a.w ).toVar(); If( own.lessThan( d ), () => { d.assign( own ); ball.assign( more.x ); } ); } );

		} );
		return vec2( d, ball );

	} ) } );
	const banked = drift && makeDrift( drift, { size, unit, base, noise, wind: blow, distance: Fn( ( [ P ] ) => { // to the nearest piece, however far

		const d = float( 10 * unit ).toVar();
		Loop( { start: int( 0 ), end: many, type: 'int', condition: '<', name: 'piece' }, ( { piece } ) => {

			const a = row( MAX_PLANES, piece ).toVar(), r = P.sub( a.xyz ).toVar();
			If( r.length().sub( row( MAX_PLANES + 5, piece ).x ).lessThan( d ), () => { const q = row( MAX_PLANES + 1, piece ); d.assign( min( d, shape( float( piece ), turn( vec4( q.xyz.negate(), q.w ), r ).div( a.w ).toVar(), row( MAX_PLANES + 2, piece ).toVar(), true ).d.mul( a.w ).add( select( row( MAX_PLANES + 3, piece ).w.greaterThan( 1.5 ), float( 0.1 * unit ).sub( row( MAX_PLANES + 2, piece ).x.mul( a.w ) ).clamp( 0, 0.045 * unit ), 0 ) ) ) ); } ); // a small prop holds back less sand, or it would be buried

		} );
		return d;

	} ) } );
	const lifts = [ banked, met ].filter( Boolean ), still = lifts.length ? xz => base( xz ).add( lifts.map( l => l.height( xz ) ).reduce( ( a, b ) => a.add( b ) ).mul( amount ) ) : base, height = memory ? xz => still( xz ).add( memory.height( xz ) ) : still;

	/** the edge of a contact: where between two distances we are (0: all a, 1: all b), softly, over 4 widths each way */
	const between = t => { const x = t.clamp( - 1, 1 ).toVar(); return select( x.lessThan( 0 ), x.add( 1 ).pow( 2 ).mul( 0.5 ), float( 1 ).sub( x.oneMinus().pow( 2 ).mul( 0.5 ) ) ); };
	const joint = ( a, b, w, round ) => { const h = max( w.mul( 4 ).sub( abs( a.sub( b ) ) ), 0 ).div( w.mul( 4 ) ), low = min( a, b ).toVar(); return mix( min( low, a.add( b ).sub( w ).mul( 0.7071 ) ), low.sub( h.mul( h ).mul( w ) ), round ); };

	/** everything at P, asked by the piece `own` (-1: the ground). Rows: slope, distance | whole-shape slope, the ground's share | piece, second piece, their distances | distance to the ground, tone, worn, size */
	const field = Fn( ( [ P, own, ownN, ownD ] ) => {

		const d = float( 1e3 ).toVar(), g = vec3( 0, 1, 0 ).toVar(), wide = vec3( 0, 1, 0 ).toVar(), top = float( - 1 ).toVar(), topK = float( 0 ).toVar(), topS = float( unit * 0.3 ).toVar(), tone = float( 0.5 ).toVar(), worn = float( 0 ).toVar();
		const first = float( 1e3 ).toVar(), second = float( 1e3 ).toVar(), mate = float( - 1 ).toVar(), sum = float( 0 ).toVar(), sumS = float( 0 ).toVar(), sumN = vec3( 0 ).toVar(), sum0 = vec4( 0 ).toVar(), sum1 = vec4( 0 ).toVar(), wob = noise( P, 0.11 ).w.toVar();
		grid.each( P, id => {

			const A = row( MAX_PLANES, id ).toVar(), B = row( MAX_PLANES + 2, id ).toVar(), more = row( MAX_PLANES + 5, id ).toVar(), r = P.sub( A.xyz ).toVar(), S = B.x.mul( A.w ).toVar(), reach = more.x.add( S.mul( 1.2 ) );

			If( dot( r, r ).lessThan( reach.mul( reach ) ), () => {

				const q = row( MAX_PLANES + 1, id ).toVar(), back = vec4( q.xyz.negate(), q.w ), mine = abs( own.sub( id ) ).lessThan( 0.5 ).and( B.z.greaterThan( - 0.5 ) );
				const s = shape( id, turn( back, r ).div( A.w ).toVar(), B ), e = select( mine, ownD, s.d.mul( A.w ) ).toVar(), n = select( mine, ownN, turn( q, s.g ) ).toVar(), nw = turn( q, s.wide ).toVar();
				if ( blend ) kinds.forEach( ( key, i ) => {

					const relief = LOOK[ key ].relief;
					if ( ! relief || i === G ) return;
					If( B.y.equal( float( i ) ), () => {

						const frame = formationAt( id, P, n ), limit = S.mul( 0.09 );
						const offset = relief( { ...frame, unit, noise } ).mul( frame.scale ).clamp( limit.negate(), limit );
						e.subAssign( offset.mul( amount ).mul( erosion ) );

					} );

				} );
				const k = max( e, 0 ).add( 0.03 * unit ).pow( - 2 ).toVar(); // what the ground feels is shared out by nearness, or it would jump where the nearest piece changes
				sum.addAssign( k ); sumS.addAssign( S.mul( k ) ); sumN.addAssign( nw.mul( k ) ); sum0.addAssign( rule( 0, B.y, G ).mul( k ) ); sum1.addAssign( rule( 1, B.y, G ).mul( k ) );

				If( top.lessThan( - 0.5 ), () => { d.assign( e ); g.assign( n ); wide.assign( nw ); top.assign( id ); topK.assign( B.y ); topS.assign( S ); tone.assign( s.tone ); worn.assign( s.worn ); first.assign( e ); } ).Else( () => {

					const R = rule( 0, topK, B.y ).toVar(), small = min( S, topS ).toVar(), T = touching( id, top );
					const fused = blend ? T.lessThan( 0 ) : null;
					const regular = R.x.mul( wob.mul( 0.9 ).add( 1 ) ).mul( dot( g, n ).clamp( 0, 1 ).pow( 4 ).mul( 1.5 ).add( 1 ) );
					const fillet = blendWidth.mul( smoothstep( - 0.89, 0.05, dot( g, n ) ) ), width = blend ? select( fused, fillLooks ? fillet.mul( packed( P, g.y.add( n.y ).mul( 0.5 ) ) ) : fillet, regular ) : regular;
					const w = width.mul( small ).mul( abs( T ).min( 1 ) ).mul( amount ).clamp( small.mul( 1e-4 ), small.mul( 0.25 ) ).toVar();
					const delta = d.sub( e ).div( w.mul( 4 ) ).toVar();
					// For a rounded union, the derivative with respect to the second distance is linear in the band.
					const m = ( blend ? select( fused, delta.mul( 0.5 ).add( 0.5 ).clamp( 0, 1 ), between( delta ) ) : between( delta ) ).toVar();
					const nearer = e.lessThan( first ).toVar();
					d.assign( joint( d, e, w, blend ? select( fused, 1, R.y ) : R.y ) ); g.assign( normalize( mix( g, n, m ).add( vec3( 0, 1e-6, 0 ) ) ) ); wide.assign( normalize( mix( wide, nw, m ).add( vec3( 0, 1e-4, 0 ) ) ) ); tone.assign( mix( tone, s.tone, m ) ); worn.assign( mix( worn, s.worn, m ) );
					mate.assign( select( nearer, top, select( e.lessThan( second ), id, mate ) ) ); second.assign( select( nearer, first, min( second, e ) ) ); first.assign( min( first, e ) );
					If( nearer, () => { top.assign( id ); topK.assign( B.y ); topS.assign( S ); } );

				} );

			} );

		} );

		// the ground, last. It lies deep on the sheltered side, thin under an overhang, and the wind digs in front of a piece
		const eps = unit * 0.01, y0 = height( P.xz ).toVar(), nG = normalize( vec3( y0.sub( height( P.xz.add( vec2( eps, 0 ) ) ) ), eps, y0.sub( height( P.xz.add( vec2( 0, eps ) ) ) ) ) ).toVar(), y = y0.toVar(), b = float( 0 ).toVar(), share = float( 1 ).toVar();

		If( top.greaterThan( - 0.5 ), () => {

			const R = sum0.div( sum ).toVar(), Q = sum1.div( sum ).toVar(), S = sumS.div( sum ).toVar(), side = sumN.div( sum ).toVar(), u = dot( side.xz, blow ).toVar(), fall = x => max( float( 1 ).sub( max( x, 0 ) ), 0 ).pow( 2 );
			if ( ! banked ) y.addAssign( S.mul( amount ).mul( u.clamp( 0, 1 ).pow( 2 ).mul( R.x ).mul( 0.5 ).mul( fall( d.div( S.mul( 1.2 ) ) ) ).mul( Q.x.sub( Q.y ).clamp( 0, 1 ) ).sub( u.negate().clamp( 0, 1 ).mul( Q.w ).mul( fall( d.div( S.mul( 0.6 ) ) ) ) ) ) );
			b.assign( P.y.sub( y ).mul( nG.y ) );
			const lee = ( banked ? float( 1 ) : mix( Q.y, Q.x, smoothstep( - 0.6, 0.9, u ) ) ).mul( mix( Q.z, 1, smoothstep( - 0.4, 0.1, side.y ) ) ), ragged = noise( P, 0.3 ).w.mul( 0.7 ).add( noise( P.mul( R.w ), 0.3 ).w.mul( 0.5 ) ).add( 1 );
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
		const deposited = mix( each, whole, smoothstep( 0.13, 0.07, S.div( unit ) ) ).mul( select( c.greaterThan( 0.01 ).and( id.greaterThan( - 0.5 ) ), 1, 0 ) );

		return LOOK[ ground.kind ].density ? deposited.mul( amount ) : deposited;

	};

	// ---- the skins ---------------------------------------------------------------------------------------------------------------------------

	const own = uniform( - 1 ).onObjectUpdate( ( { object } ) => object.userData.softseam ?? - 1 );
	const kindAt = id => row( MAX_PLANES + 2, max( id, 0 ) ).y;

	/** out to the joined shape. What lies inside a neighbour goes deeper instead, so two skins never share one surface */
	const moved = varyingProperty( 'vec4', 'softseamMoved' ); // the skin's own slope, and how far it was moved along it
	const rest = varyingProperty( 'vec3', 'softseamRest' ), climate = varyingProperty( 'vec4', 'softseamClimate' ), gain = varyingProperty( 'vec4', 'softseamGain' ); // where it was before the cover pushed it out | how well the cover does there, shelter, foot | which way it does better, how thick it may get
	const sheeted = uniform( 0 ); // 1 once props have a sheet of snow of their own: then their skin stays where it is
	const frozen = uniform( 0 ); // 1 once there is ice at waterLevel
	const shapeOf = COVER && coverShape( COVER, unit, noise );

	/** the nearest joined scan: its distance and how firmly it is joined */
	const nearest = Fn( ( [ P, id0 ] ) => {

		const out = vec2( 1e3, 0 ).toVar();
		grid.each( P, id => If( abs( id.sub( id0 ) ).greaterThan( 0.5 ), () => {

			const T = touching( id, id0 ).negate().toVar();
			If( T.greaterThan( 0 ), () => {

				const a = row( MAX_PLANES, id ).toVar(), r = row( MAX_PLANES + 1, id ), d = shape( id, turn( vec4( r.xyz.negate(), r.w ), P.sub( a.xyz ) ).div( a.w ).toVar(), row( MAX_PLANES + 2, id ).toVar(), true ).d.mul( a.w ).toVar();
				If( d.lessThan( out.x ), () => { out.assign( vec2( d, T ) ); } );

			} );

		} ) );
		return out;

	} );

	/** Cracks of the rock they were all part of: one family of bent planes in the group's frame, so a crack runs on from one rock into the next. Depth 0 to 1, and which way its walls lean */
	const cracks = fp => {

		const J = vec3( 0.83, 0.16, 0.53 ).normalize(), soft = noise( fp, 0.42 ).toVar(), mid = noise( fp, 0.11 ).w, fine = noise( fp, 0.03 ).w, gap = 0.52 * unit;
		const t = fract( dot( fp, J ).add( soft.w.mul( 0.13 * unit ) ).add( mid.mul( 0.035 * unit ) ).add( fine.mul( 0.009 * unit ) ).div( gap ).add( 0.16 ) ).sub( 0.5 ).mul( gap ).toVar();
		const wide = noise( fp.add( 1.7 ), 0.34 ).w.mul( 0.9 ).add( 0.85 ).clamp( 0.45, 1.3 ).mul( 0.019 * unit ).toVar(), deep = abs( t ).div( wide ).oneMinus().clamp( 0, 1 ).toVar();
		return { deep, lean: J.mul( t.sign() ).mul( smoothstep( 0, 0.25, deep ) ) };

	};
	const CRACK = 0.032 * unit;
	const stand = way => Fn( () => { // way: a prop's own outward direction, the same for both faces at a hard edge

		const p0 = modelWorldMatrix.mul( vec4( positionLocal, 1 ) ).xyz.toVar(), n = normalize( modelWorldMatrix.mul( vec4( normalLocal, 0 ) ).xyz ).toVar(), p = p0.toVar(), isG = own.lessThan( - 0.5 ).toVar();
		If( isG, () => { p.y.assign( height( p.xz ) ); } ); // wherever the ground's mesh was put, it starts from its height
		const F = field( p, own, n, float( 0 ) ).toVar(), C = F.element( 2 ).toVar(), S = F.element( 3 ).w.toVar(), b = F.element( 3 ).x;
		const mate = select( abs( C.x.sub( own ) ).lessThan( 0.5 ), C.w, C.z ), other = select( isG, C.z, min( mate, b ) ).toVar();
		const t = smoothstep( S.mul( - 0.3 ), S.mul( - 0.1 ), select( isG, C.z, b ) ).mul( select( isG, 1, smoothstep( S.mul( - 0.02 ), 0, mate ) ) ).toVar(); // deep in the soft ground may still come up; inside another stone may not, or single points would stand out of the joint as spikes
		const hard = own.greaterThan( - 0.5 ).and( row( MAX_PLANES + 3, own ).w.greaterThan( 1.5 ) ).toVar(), bends = select( hard, 0, 1 ).toVar();
		const go = () => { const g = F.element( 0 ), way = select( isG, vec3( 0, float( 1 ).div( g.y.max( 0.4 ) ), 0 ), g.xyz ); p.subAssign( way.mul( g.w.clamp( S.mul( - 0.4 ), S.mul( 0.4 ) ) ).mul( t ).mul( bends ) ); }; // the ground only rises and sinks, so it can't fold
		go();
		F.assign( field( p, own, n, dot( p.sub( p0 ), n ) ) ); go();
		If( isG, () => { const bare = height( p.xz ).toVar(); p.y.assign( min( p.y, bare.add( S.mul( 0.45 ) ) ) ); p.y.assign( min( p.y, mix( p.y, bare.add( 0.004 * unit ), smoothstep( 0, 0.03 * unit, waterY.sub( bare ) ).mul( frozen ) ) ) ); } ); // in a crack between two steep pieces it would climb out at the top
		p.addAssign( vec3( 0, 1, 0 ).mul( select( own.greaterThan( - 0.5 ), cap( F, p, kindAt( own ) ).mul( min( S.mul( 0.07 ), unit * 0.022 ) ).mul( t ).mul( bends ).mul( smoothstep( 0, S.mul( 0.08 ), mate ) ), 0 ) ) );
		p.subAssign( n.mul( t.oneMinus() ).mul( bends ).mul( min( other.negate(), S.mul( 0.3 ) ).max( 0 ) ) );
		if ( fillLooks ) { // two skins over one filled gap: each keeps to its own half, the other slips under

			const mine = dot( p.sub( p0 ), n ).max( 0 ), share = F.element( 1 ).w;
			const under = select( isG, smoothstep( 0.55, 0.4, share ).mul( select( C.x.greaterThan( - 0.5 ), 0.012 * unit, 0 ) ), smoothstep( 0, 0.006 * unit, mine.sub( mate ) ).mul( 0.003 * unit ).add( smoothstep( 0.45, 0.7, share ).mul( 0.006 * unit ) ) );
			p.subAssign( select( isG, vec3( 0, 1, 0 ), F.element( 0 ).xyz ).mul( under ).mul( amount ).mul( bends ) );

		}
		moved.assign( vec4( n, dot( p.sub( p0 ), n ) ) );
		if ( COVER ) {

			rest.assign( p ); climate.assign( vec4( - 1, 0, 0, 0 ) ); gain.assign( vec4( 0, 0, 0, 1 ) );
			const bond = row( MAX_PLANES + 8, own ).w.mul( amount ).toVar(), on = ( COVER.alone ? amount : select( hard, amount, bond ) ).toVar();
			If( own.greaterThan( - 0.5 ).and( on.greaterThan( 0 ) ).and( row( MAX_PLANES + 3, own ).w.greaterThan( 0.5 ) ), () => {

				const A = row( MAX_PLANES, own ).toVar(), q = row( MAX_PLANES + 1, own ).toVar(), B = row( MAX_PLANES + 2, own ).toVar(), local = v => turn( vec4( q.xyz.negate(), q.w ), v.sub( A.xyz ) ).div( A.w ).toVar();
				const at = local( p ), ns = turn( q, shape( own, at, B ).wide ).toVar(), near = nearest( p, own ).toVar(), frame = formationAt( own, p, ns ), fp = frame.p.toVar();
				const shelter = exp( near.x.max( 0 ).div( - 0.05 * unit ) ).mul( near.y ).mul( bond ).toVar(), foot = exp( b.max( 0 ).div( - 0.1 * unit ) ).toVar(), step = 0.045 * unit;
				const suits = ( l, lifted, f, up ) => up.y.mul( COVER.up ).add( COVER.lee ? dot( up.xz, blow ).mul( COVER.lee ) : 0 ).add( float( 1 ).sub( shape( own, lifted, B, true ).d.mul( A.w ).div( step ) ).clamp( - 0.3, 0.6 ).mul( COVER.hollow ) ).add( COVER.stain ? broad4( own, l, B ).a.mul( COVER.stain ).mul( bends ) : 0 )
					.add( noise( f, 0.42 ).w.mul( 0.7 ).add( noise( f, 0.13 ).w.mul( 0.3 ) ).mul( COVER.patch ) );
				const c0 = suits( at, local( p.add( ns.mul( step ) ) ), fp, ns ).toVar(), E = 0.014 * unit;
				const slim = float( 1 ).toVar(); // how stout a prop is right here: a thin branch or a glove carries less than a crate
				If( hard, () => { const inner = x => shape( own, local( p.sub( ns.mul( x * unit ) ) ), B, true ).d.mul( A.w ).negate(); slim.assign( max( inner( 0.015 ), max( inner( 0.045 ), inner( 0.1 ) ) ).div( 0.1 * unit ).clamp( 0.1, 1 ) ); } );
				gain.assign( vec4( vec3( ...[ [ 1, 0, 0 ], [ 0, 1, 0 ], [ 0, 0, 1 ] ].map( e => { const P = p.add( vec3( ...e ).mul( E ) ).toVar(), l = local( P ), up = turn( q, shape( own, l, B ).wide ).toVar(); return suits( l, local( P.add( ns.mul( step ) ) ), formationAt( own, P, ns ).p.toVar(), up ).sub( c0 ).div( E ); } ) ), slim ) );
				const crack = cracks( fp ).deep.mul( geology ).mul( bond ).toVar();
				const c = c0.add( shelter.mul( COVER.shelter ) ).add( foot.mul( COVER.foot ) ).add( crack.mul( 0.3 ) ).add( moss ).sub( COVER.less ).add( select( hard, row( MAX_PLANES + 3, own ).w.sub( 2.5 ).mul( 1.2 ).add( foot.mul( 0.35 ) ).sub( COVER.prop ).add( exp( mate.max( 0 ).div( - 0.045 * unit ) ).mul( COVER.shelter ).mul( 0.6 ).mul( select( apart( select( abs( C.x.sub( own ) ).lessThan( 0.5 ), C.y, C.x ) ), contact, 0 ) ) ), 0 ) ).toVar();
				if ( COVER.dry ) c.subAssign( smoothstep( 0.035 * unit, - 0.005 * unit, p.y.sub( waterY ) ).mul( 2.5 ) );
				climate.assign( vec4( c, shelter, foot, select( hard, smoothstep( 0.002 * unit, 0.02 * unit, shape( own, at, B, true ).d.mul( A.w ).negate() ), 0 ) ) ); // last: how deep in a groove of its own
				p.subAssign( ns.mul( crack.mul( CRACK ).mul( smoothstep( 0, 0.02 * unit, near.x ) ) ) );
				const body = shapeOf( fp, c, shelter, slim ).height.mul( select( hard, sheeted.oneMinus(), 1 ) ).toVar();
				if ( COVER.bridge && way ) { // over the gaps between boards, not down into each

					const out = normalize( modelWorldMatrix.mul( vec4( way, 0 ) ).xyz ).toVar();
					const over = smoothstep( 0, 0.4 * COVER.deep * unit, body ).mul( on ).mul( COVER.bridge ).mul( bends.oneMinus() ).toVar();
					p.addAssign( ns.mul( shape( own, at, B, true ).d.mul( A.w ).negate().clamp( 0, 0.03 * unit ).mul( over ) ).add( out.sub( ns.mul( dot( out, ns ) ) ).mul( over ).mul( 0.008 * unit ) ) );

				}
				p.addAssign( ns.mul( body.mul( on ).mul( t ).mul( smoothstep( - 0.05 * unit, - 0.01 * unit, near.x ) ).mul( COVER.dry ? smoothstep( 0, 0.07 * unit, b ) : 1 ) ) ); // what lies inside a neighbour stays there

			} );

		}
		return modelWorldMatrixInverse.mul( vec4( p, 1 ) ).xyz;

	} )();
	const position = stand( null );

	/** the answer turned into a surface. Rows: slope, roughness | colour, contact shade */
	const shade = native => Fn( ( [ P ] ) => {

		// Evaluate UV samples before branching so mip selection and tangent
		// derivatives remain valid on the source triangles.
		const baseColor = native?.color.toVar();
		const keepNormal = float( 0 ).toVar();
		const F = field( P, own, normalize( moved.xyz ), moved.w ).toVar(), g = F.element( 0 ).xyz, wide = F.element( 1 ).xyz, id = F.element( 2 ).x.toVar(), mate = F.element( 2 ).y, first = F.element( 2 ).z, second = F.element( 2 ).w, b = F.element( 3 ).x, S = F.element( 3 ).w.toVar();
		// Explicit derivatives must be taken before any fragment-dependent branches.
		const maps = kinds.some( k => LOOK[ k ].usesGradients );
		const dx = maps && dFdx( P ).toVar(), dy = maps && dFdy( P ).toVar();
		const n = g.toVar(), color = vec3( 0 ).toVar(), rough = float( 0.9 ).toVar(), high = float( 0 ).toVar(), dim = float( 1 ).toVar(), v = float( 1 ).toVar(), damp = float( 0 ).toVar();

		If( fillLooks ? id.greaterThan( - 0.5 ).and( own.greaterThan( - 0.5 ) ) : id.greaterThan( - 0.5 ), () => {

			const K = kindAt( id ).toVar(), R = rule( 2, K, G ).toVar(), Q = rule( 3, K, G ).toVar();
			const contact = touching( id, max( mate, 0 ) ).mul( select( mate.greaterThan( - 0.5 ), amount, 0 ) ).toVar();
			const transfer = float( 0 ).toVar();
			const T = max( contact, 0 ).toVar(), bump = vec3( 0 ).toVar();

			// Evaluate each look in its own frame. Rotate the relief to world space
			// before mixing, so grain follows its owner even as the mesh turns.
			const paint = ( piece, kind, weight ) => {

				const A = row( MAX_PLANES, piece ).toVar(), q = row( MAX_PLANES + 1, piece ).toVar();
				const p = turn( vec4( q.xyz.negate(), q.w ), P.sub( A.xyz ) ).toVar();
				const at = { id: piece, local: p.div( A.w ), p, P, n: g, tone: F.element( 3 ).y, worn: F.element( 3 ).z, seed: fract( sin( piece.mul( 12.9898 ).add( 4.1 ) ).mul( 4375.85 ) ).toVar(), noise, wind: blow, unit, on: float( 0 ) };
				if ( maps ) {

					const inverse = vec4( q.xyz.negate(), q.w );
					at.localNormal = turn( inverse, g );
					at.dx = turn( inverse, dx ); at.dy = turn( inverse, dy );

				}
				if ( blend ) {

					const frame = formationAt( piece, P, g ), active = amount.greaterThan( 0 );
					at.formation = {
						p: select( active, frame.p, p ),
						n: select( active, frame.n, turn( vec4( q.xyz.negate(), q.w ), g ) ),
						toLocal: v => select( active, turn( vec4( q.xyz.negate(), q.w ), turn( frame.rotation, v ) ), v )
					};

					if ( maps ) {

						const inverse = vec4( frame.rotation.xyz.negate(), frame.rotation.w );
						at.formation.dx = select( active, turn( inverse, dx ).div( frame.scale ), at.dx );
						at.formation.dy = select( active, turn( inverse, dy ).div( frame.scale ), at.dy );

					}

				}
				const apply = ( target, value ) => target.assign( weight ? mix( target, value, weight ) : value );
				let chain = null;
				kinds.forEach( ( key, i ) => {

					if ( i === G ) return;
					const is = abs( kind.sub( i ) ).lessThan( 0.5 );
					const put = () => {

						const look = LOOK[ key ]( at );
						apply( color, look.color ); apply( rough, look.rough ); apply( high, look.high ); apply( bump, turn( q, look.bump ) );

					};
					chain = chain ? chain.ElseIf( is, put ) : If( is, put );

				} );

			};
			paint( id, K, null );
			if ( blend ) If( contact.lessThan( 0 ), () => {

				const otherSize = row( MAX_PLANES + 2, mate ).x.mul( row( MAX_PLANES, mate ).w );
				const radius = min( S, otherSize ).mul( blendWidth.mul( contact.negate() ).clamp( 0, 0.25 ) ).mul( 4 ).max( 1e-6 );
				const gap = second.sub( first ).toVar();
				If( gap.lessThan( radius ), () => {

					const share = smoothstep( 0, radius, gap ).oneMinus().toVar();
					paint( mate, kindAt( mate ).toVar(), share.mul( 0.5 ) );
					transfer.assign( share );

				} );

			} );
			n.assign( normalize( n.sub( bump ) ) );
			if ( native ) {

				// Let mineral relief interrupt the edge, keeping full coverage at equal distances.
				const band = smoothstep( 0.08, 0.98, transfer.add( high.sub( 0.5 ).mul( transfer ).mul( transfer.oneMinus() ).mul( 1.5 ) ) ).toVar();
				color.assign( mix( baseColor, color, band ) );
				rough.assign( mix( native.rough, rough, band ) );
				if ( native.normal ) keepNormal.assign( band.oneMinus() );

			}
			if ( blend ) color.assign( mix( color, vec3( 0.03, 1.0, 0.55 ), transfer.mul( showBlend ) ) );

			// Unrelated pieces keep the original crack, contact shade and fill.
			const M = rule( 2, K, kindAt( mate ) ).toVar(), fill = rule( 3, K, kindAt( mate ) ).z;
			const close = smoothstep( S.mul( 0.09 ), S.mul( 0.03 ), second ).mul( T ).toVar(), line = smoothstep( M.z.mul( S ), M.z.mul( S ).mul( 0.25 ), abs( first.sub( second ) ).add( noise( P, 0.05 ).w.mul( 0.012 ).mul( S ) ) ).mul( close ).mul( select( M.z.greaterThan( 0 ), 1, 0 ) );
			color.mulAssign( line.mul( - 0.75 ).add( 1 ) );
			dim.mulAssign( M.x.mul( exp( max( second, 0 ).div( M.y.mul( S ).negate() ) ) ).mul( T ).oneMinus() );
			dim.mulAssign( R.x.mul( exp( max( max( first, b ), 0 ).div( R.y.mul( S ).negate() ) ) ).mul( amount ).oneMinus() );

			// how much of the ground's material is here: what banked up, what lies on top, what fell in the crack
			v.assign( max( F.element( 1 ).w, max( cap( F, P, K ), fill.mul( smoothstep( S.mul( 0.05 ), S.mul( 0.015 ), second ) ).mul( T ).mul( smoothstep( 0.35, 0.75, g.y ) ).mul( 0.8 ) ) ) );
			damp.assign( smoothstep( Q.x.mul( S ).mul( 1.6 ), 0, b.sub( rule( 0, K, G ).x.mul( S ).mul( 1.3 ) ) ).mul( Q.y ).mul( amount ) );

		} );

		const pressed = memory ? memory.compression( P.xz ).mul( smoothstep( 0, 0.08 * unit, abs( b ) ).oneMinus() ).toVar() : null;
		const fall = LOOK[ ground.kind ]( { pressed, distance: first, p: P, P, n: g, tone: float( 0.5 ), worn: float( 0 ), seed: float( 0.5 ), noise, wind: blow, unit, on: select( id.greaterThan( - 0.5 ), F.element( 1 ).w.oneMinus(), 0 ) } );
		const low = fall.high.toVar(), upper = max( high.add( v.oneMinus() ), low.add( v ) ).sub( 0.12 ).toVar(), hs = max( high.add( v.oneMinus() ).sub( upper ), 0 ), hg = max( low.add( v ).sub( upper ), 0 ).toVar(); // the higher detail wins, so cracks fill first
		const cover = mix( hg.div( hs.add( hg ).max( 1e-4 ) ).mul( smoothstep( 0.02, 0.12, v ) ), 1, smoothstep( 0.9, 1, v ) ).toVar();

		const lip = cover.mul( cover.oneMinus() ).mul( 4 ).mul( select( id.greaterThan( - 0.5 ), 1, 0 ) ), ng = normalize( mix( g, wide, cover.oneMinus().mul( 0.3 ).add( 0.25 ) ).sub( fall.bump ).add( vec3( wide.x, 0, wide.z ).mul( lip ).mul( 0.45 ) ) );
		color.mulAssign( damp.oneMinus() ); rough.assign( mix( rough, 0.45, damp ) );
		color.assign( mix( color, fall.color, cover ) ); rough.assign( mix( rough, fall.rough, cover ) ); n.assign( normalize( mix( n, ng, cover ) ) );

		const wet = smoothstep( float( 0.05 * unit ), 0, P.y.sub( waterY ).sub( noise( P, 0.12 ).w.mul( 0.03 * unit ) ) ).toVar(); // under water, and just above it
		color.mulAssign( wet.mul( - 0.5 ).add( 1 ) ); rough.assign( mix( rough, 0.22, wet ) );

		return mat4( vec4( n, rough ), vec4( color.mul( dim.mul( 0.45 ).add( 0.55 ) ), dim ), vec4( cover, wet, keepNormal.mul( cover.oneMinus() ), cover.mul( wet.oneMinus() ) ), vec4( 0 ) );

	} );

	/** A scan in a formation. Same rows as shade(). Its own colour and normal stay; only the broad tone moves, and soil and moss lie on top. */
	const shadeScan = native => Fn( ( [ top0 ] ) => {

		const P = rest.toVar(), base = native.color.toVar(), n0 = normalize( moved.xyz ).toVar(), dx = dFdx( top0 ).toVar(), dy = dFdy( top0 ).toVar();
		const F = field( P, own, n0, moved.w ).toVar(), g = F.element( 0 ).xyz, wide = F.element( 1 ).xyz, first = F.element( 2 ).z, b = F.element( 3 ).x, S = F.element( 3 ).w.toVar();
		const extra = row( MAX_PLANES + 8, own ).toVar(), bond = extra.w.mul( amount ).toVar(), A = row( MAX_PLANES, own ).toVar(), q = row( MAX_PLANES + 1, own ).toVar(), B = row( MAX_PLANES + 2, own ).toVar(), back = vec4( q.xyz.negate(), q.w ).toVar();
		const lum = c => dot( c, vec3( 0.3, 0.59, 0.11 ) ), prop = native.prop, metal = float( native.metal ?? 0 ).toVar();

		// 1. the tone: this rock's, and every joined rock's that is near, by nearness. At a joint both sides weigh the same, so they agree
		const mine = broad( own, turn( back, P.sub( A.xyz ) ).div( A.w ), B ).toVar(), here = log( mine ).toVar(), sum = here.add( extra.xyz.mul( amount ) ).toVar(), all = float( 1 ).toVar(), o = float( 1e3 ).toVar(), joined = float( 0 ).toVar();
		const far = reachOf.mul( unit ).mul( noise( P, 0.14 ).w.mul( 0.9 ).add( 1 ) ).toVar();
		// whatever stands against it and doesn't grow into it: which one, and how far off
		const self = abs( F.element( 2 ).x.sub( own ) ).lessThan( 0.5 ), beside = select( self, F.element( 2 ).y, F.element( 2 ).x ).toVar(), gap = select( self, F.element( 2 ).w, F.element( 2 ).z ).max( 0 ).toVar();
		const meets = beside.greaterThan( - 0.5 ).and( apart( beside ) ).toVar(), by = select( meets, contact.mul( amount ), 0 ).toVar();
		WHO.assign( vec4( own.add( 1 ), 0, 0, 0 ) ); WAY.assign( vec4( 0 ) ); // for fade.js. Distances are to the bare things, and what lies on them may be a finger thick
		const wideAs = min( S, row( MAX_PLANES + 2, max( beside, 0 ) ).x.mul( row( MAX_PLANES, max( beside, 0 ) ).w ) ).mul( 0.35 ), // a small thing doesn't melt away whole
			dot1 = cameraProjectionMatrix.mul( cameraViewMatrix.mul( vec4( top0, 1 ) ) ).w.div( cameraProjectionMatrix.element( 1 ).element( 1 ) ).div( 540 ).toVar(), // one line of a 1080-line picture, in the world
			ragged = dot1.reciprocal().mul( 0.1 * unit ).sub( 2 ).div( 4 ).clamp( 0, 0.5 ), // patches of a few pixels would flicker
			// never under 10 lines, or the hard line comes back from far off (both rules: realdegrees/meshblend, MIT). Distances are only known close around a thing, so a quarter unit is the most
			fadeTo = select( fading.greaterThan( 0 ), max( min( fading.mul( unit ), wideAs ), dot1.mul( 10 ).min( 0.25 * unit ).min( wideAs.mul( 2 ) ) ), 0 ).mul( noise( P, 0.1 ).w.mul( ragged ).add( 1 ) ).toVar();
		If( meets.and( fadeTo.greaterThan( 1e-5 ) ).and( gap.lessThan( fadeTo ) ), () => {

			const a = row( MAX_PLANES, beside ).toVar(), u = row( MAX_PLANES + 1, beside ).toVar(), out = turn( u, shape( beside, turn( vec4( u.xyz.negate(), u.w ), P.sub( a.xyz ) ).div( a.w ).toVar(), row( MAX_PLANES + 2, beside ).toVar() ).wide ).toVar();
			const to = n0.mul( dot( out, n0 ) ).sub( out ).toVar(), seen = v => { const c = cameraProjectionMatrix.mul( cameraViewMatrix.mul( vec4( v, 1 ) ) ).toVar(); return c.xy.div( c.w ); }; // along its own surface, towards the other
			const across = seen( top0.add( to.normalize().mul( fadeTo ) ) ).sub( seen( top0 ) ).mul( vec2( 0.5, - 0.5 ) );
			WHO.y.assign( beside.add( 1 ) ); WAY.assign( vec4( across, smoothstep( 0.1, 0.35, to.length() ).mul( amount ).mul( native.source?.transmission > 0 ? 0 : 1 ), gap.sub( 0.022 * unit ).max( 0 ).div( to.length().max( 0.1 ) ).div( fadeTo ).min( 1 ) ) );

		} );
		if ( ! prop ) grid.each( P, id => If( abs( id.sub( own ) ).greaterThan( 0.5 ), () => {

			const T = touching( id, own ).negate().toVar();
			If( T.greaterThan( 0 ).and( row( MAX_PLANES + 3, id ).w.greaterThan( 0.5 ) ), () => {

				const a = row( MAX_PLANES, id ).toVar(), r = row( MAX_PLANES + 1, id ).toVar(), k = row( MAX_PLANES + 2, id ).toVar(), p = turn( vec4( r.xyz.negate(), r.w ), P.sub( a.xyz ) ).div( a.w ).toVar();
				const d = shape( id, p, k, true ).d.mul( a.w ).max( 0 ).toVar(), w = smoothstep( 0, far, d ).oneMinus().mul( T ).mul( amount ).toVar();
				sum.addAssign( log( broad( id, p, k ) ).add( row( MAX_PLANES + 8, id ).xyz ).mul( w ) ); all.addAssign( w );
				joined.assign( select( d.lessThan( o ), T, joined ) ); o.assign( min( o, d ) );

			} );

		} ) );

		If( meets.and( gap.lessThan( o ) ), () => { o.assign( gap ); joined.assign( 1 ); } );

		// 2. the rock they were all part of: beds and cracks in the group's own frame, so they run on from one rock into the next
		const frame = formationAt( own, P, n0 ), fp = frame.p.toVar(), strength = geology.mul( bond ).toVar(), cloud = noise( fp, 0.5 ).w.toVar(), small = noise( fp, 0.06 ).w.toVar();
		const bed = dot( fp, vec3( 0.2, 0.96, - 0.17 ) ).add( cloud.mul( 0.07 * unit ) ).add( small.mul( 0.008 * unit ) ).toVar();
		const band = noise( vec3( bed, 0.37, 0.61 ), 0.17 ).w.mul( 0.75 ).add( noise( vec3( bed, 1.1, 0.2 ), 0.05 ).w.mul( 0.35 ) );
		const split = cracks( fp ), crack = split.deep.mul( strength ).toVar(), lean = split.lean;

		const ratio = exp( sum.div( all ).sub( here ).add( vec3( 0.34, 0.28, 0.2 ).mul( band ).mul( strength ) ) ).clamp( 0.3, 3 ).toVar(), own0 = prop ? float( 1 ) : greenness( base ).toVar(), color = ( prop ? mix( retone( base, row( MAX_PLANES + 9, own ).mul( fitting ) ), base, metal ) : base.mul( mix( ratio, vec3( 1 ), own0 ) ) ).toVar(); // bare metal keeps its colour: there it is a mirror's
		// Against something else it keeps its own grain and takes on some of the other's broad colour (the rule of realdegrees/meshblend, MIT, here on the real distance instead of the picture)
		const lent = smoothstep( 0.1 * unit, 0, gap.add( noise( P, 0.07 ).w.mul( 0.025 * unit ) ) ).mul( by ).mul( metal.oneMinus() ).toVar();
		If( lent.greaterThan( 0.01 ), () => {

			const mean = id => { const m = row( MAX_PLANES + 10, id ).toVar(); return vec4( retone( m.rgb, row( MAX_PLANES + 9, id ).mul( fitting ) ), m.a ); };
			const a = row( MAX_PLANES, beside ).toVar(), u = row( MAX_PLANES + 1, beside ).toVar(), at = turn( vec4( u.xyz.negate(), u.w ), P.sub( a.xyz ) ).div( a.w ).toVar();
			const isScan = abs( row( MAX_PLANES + 3, beside ).w.sub( 1 ) ).lessThan( 0.5 ), theirs = select( isScan, vec4( broad( beside, at, row( MAX_PLANES + 2, beside ) ).mul( exp( row( MAX_PLANES + 8, beside ).xyz ) ), 1 ), mean( beside ) ).toVar(), ours = prop ? mean( own ) : vec4( mine.mul( exp( extra.xyz ) ), 1 );
			color.mulAssign( mix( vec3( 1 ), theirs.rgb.div( ours.rgb.max( 0.003 ) ).clamp( 0.35, 2.6 ), lent.mul( 0.5 ).mul( theirs.a ).mul( ours.a ) ) );

		} );
		const fine = ( prop ? lum( base ).sqrt().mul( 1.2 ) : lum( base ).div( lum( mine ) ).sub( 1 ).mul( 0.55 ).add( 0.5 ) ).clamp( 0, 1 ).toVar(), rough = float( native.rough ).toVar();
		const grain = mix( 0.5, fine, 0.3 ).toVar(); // one dark crystal must not cut a hole in the moss: edges follow the clumps, the grain only frays them

		// 3. one climate for all of it: sheltered by a neighbour, near the ground, facing up
		const shelter = exp( o.div( - 0.05 * unit ) ).mul( joined ).mul( amount ).toVar(), foot = exp( b.max( 0 ).div( - 0.1 * unit ) ).toVar(), patch = noise( fp, 0.28 ).w.mul( 0.6 ).add( noise( fp, 0.07 ).w.mul( 0.4 ) ).toVar();
		const damp = shelter.mul( 0.65 ).add( foot.mul( 0.5 ) ).mul( patch.mul( 0.8 ).add( 0.8 ) ).clamp( 0, 1 ).mul( bond ).mul( sandy ? 0 : 1 ).toVar();
		color.mulAssign( damp.mul( - 0.34 ).add( 1 ) ); rough.subAssign( damp.mul( 0.16 ) ); color.mulAssign( smoothstep( 0, 0.7, crack ).mul( - 0.8 ).add( 1 ) );

		const mark = prop && weather( { color, rough, metal, P, h: b.max( 0 ).div( row( MAX_PLANES + 2, own ).x.mul( row( MAX_PLANES, own ).w ).div( 0.15 ).clamp( 0.2 * unit, unit ) ), cavity: climate.w, up: n0.y, age: row( MAX_PLANES + 3, own ).w.sub( 2 ), soil: vec3( ...COVER.soil ), wet: COVER.wet, clear: native.source.transmission > 0, noise, unit } );
		if ( prop ) { color.assign( mix( base, color, amount ) ); rough.assign( mix( native.rough, rough, amount ) ); metal.assign( mix( metal, mark.metal, amount ) ); }

		const clump = noise( P, 0.028 ).w.mul( 0.16 ).add( noise( P, 0.012 ).w.mul( 0.08 ) ).toVar();

		const on = ( COVER.alone || prop ? amount : bond ).toVar(), body = shapeOf( fp, climate.x, climate.y, gain.w );
		const fray = noise( P, 0.007 ).w.mul( 0.05 ).add( float( 0.5 ).sub( grain ).mul( 0.1 ) ), green = smoothstep( 0, 0.05, body.inside.add( fray ) ).mul( on ).toVar();
		const packedIn = smoothstep( 0.0015 * unit, 0.006 * unit, first.add( clump.mul( 0.016 * unit ) ).add( float( 0.5 ).sub( grain ).mul( 0.005 * unit ) ) ).mul( bond ).mul( smoothstep( 0.05, 0.3, joined ) ).mul( smoothstep( 0.17 * unit, 0.07 * unit, o ) ).toVar(); // only between two rocks: what banks up at a foot is the ground's
		// and dirt (or snow, or sand) settles in the seam: a broad ragged strip on what faces up, a thin one up the wall
		const strip = mix( 0.014, 0.05, smoothstep( - 0.1, 0.7, n0.y ) ).mul( unit ).mul( noise( P, 0.11 ).w.mul( 0.9 ).add( noise( P, 0.03 ).w.mul( 0.5 ) ).add( 0.85 ).clamp( 0.15, 1.6 ) ).toVar(), settled = smoothstep( strip, strip.mul( 0.3 ), gap ).mul( by ).toVar();
		packedIn.assign( max( packedIn, settled ) );
		const mossy = green.toVar(), cover0 = max( packedIn, green ).toVar();
		const n = normalize( n0.add( turn( frame.rotation, lean.mul( strength ).mul( 0.8 ) ) ) ).toVar();

		If( cover0.greaterThan( 0.004 ), () => {

			const inverse = vec4( frame.rotation.xyz.negate(), frame.rotation.w ), face = normalize( mix( n0, g, max( packedIn, green ) ) ).toVar();
			// The cover's own slope: from its clumps, and from how the climate changes over the surface
			const rise = turn( frame.rotation, body.slope.div( frame.scale ) ).add( gain.xyz.mul( body.along ) ).mul( on ).toVar(), lift = top0.sub( P ).toVar();
			face.assign( normalize( face.sub( rise.sub( face.mul( dot( rise, face ) ) ).mul( green ) ) ) ); fp.addAssign( turn( inverse, lift ).div( frame.scale ) );
			const at = { P: top0, p: top0, n: face, noise, unit, wind: blow, seed: float( 0.5 ), tone: float( 0.5 ), worn: float( 0 ), on: float( 1 ), pressed: null,
				formation: { p: fp, n: turn( inverse, face ), dx: turn( inverse, dx ).div( frame.scale ), dy: turn( inverse, dy ).div( frame.scale ), toLocal: v => turn( frame.rotation, v ) } };
			const s = fillLooks.soil( at ), m = fillLooks.moss( at ), edge = smoothstep( 0.1, 0.9, mossy.add( m.high.sub( s.high ).mul( 0.5 ).mul( mossy.mul( mossy.oneMinus() ).mul( 4 ) ) ) ).toVar();
			const top = mix( s.high, m.high, edge ).toVar(), over = smoothstep( 0.18, 0.72, cover0.add( top.sub( 0.5 ).mul( cover0.mul( cover0.oneMinus() ).mul( 2.4 ) ) ) ).toVar();
			const low = mix( 1, body.lump.mul( 0.75 ).add( 0.42 ).mul( smoothstep( - 0.05, 0.35, body.inside ).mul( 0.35 ).add( 0.65 ) ), edge.mul( Math.min( 1, COVER.lumps * 1.8 ) ) ); // light doesn't reach down between the cushions
			color.assign( mix( color, mix( s.color, m.color, edge ).mul( top.mul( 0.4 ).add( 0.84 ) ).mul( low ), over ) ); rough.assign( mix( rough, mix( s.rough, m.rough, edge ), over ) );
			n.assign( normalize( mix( n, normalize( face.sub( mix( s.bump.mul( 0.5 ), m.bump, edge ).mul( 0.9 ) ) ), over ) ) ); cover0.assign( over );

		} );

		// The edge stands up from the stone and takes its light away
		const brim = smoothstep( - 0.16, 0, body.inside ).mul( on ).mul( cover0.oneMinus() ).toVar(); color.mulAssign( mix( vec3( 1 ), vec3( ...COVER.brim ), brim ) );
		if ( snowed && ! prop ) color.assign( mix( color, vec3( lum( color ) ), own0.mul( 0.4 ).add( 0.12 ) ) ); // moss and lichen go dull in the cold
		if ( sandy && ! prop ) { // dry: moss and lichen bleach to stone, and flying sand rubs its own colour into the foot

			color.assign( mix( color, vec3( 1.24, 0.98, 0.76 ).mul( lum( color ) ), own0.mul( 0.4 ).add( 0.55 ).mul( amount ) ) );
			color.assign( mix( color, vec3( 1.42, 0.96, 0.62 ).mul( lum( color ) ), foot.mul( 0.5 ).add( 0.1 ).mul( amount ) ) );

		}
		const white = float( 0 ).toVar(); // snow caught on the stone's grain, and frost
		if ( COVER.dust ) {

			const crumb = noise( P, 0.011 ).w.mul( 0.3 ).add( noise( P, 0.045 ).w.mul( 0.4 ) ).add( fine.sub( 0.5 ).mul( 1.1 ) ).toVar(), high = P.y.sub( waterY ).div( unit ).add( noise( P, 0.09 ).w.mul( 0.022 ) ).toVar();
			white.assign( smoothstep( 0, 0.45, crumb.add( smoothstep( - 0.6, 0, body.inside ).mul( 0.75 ) ).sub( 0.62 ) ).mul( smoothstep( - 0.25, 0.3, n0.y ) ).mul( COVER.dust ).mul( 0.85 ) );
			// stone that stands in ice: wet and dark where the ice climbs it, then a collar of frost
			if ( snowed ) { const glaze = smoothstep( 0.05, 0.012, high ).mul( amount ).toVar(), rime = smoothstep( 0.1, 0.34, crumb.add( smoothstep( 0.06, 0.004, high ).mul( 0.5 ) ).sub( 0.05 ) ).mul( smoothstep( 0.065, 0.02, high ) ).mul( amount );
			color.mulAssign( glaze.mul( - 0.42 ).add( 1 ) ); rough.assign( mix( rough, 0.24, glaze ) ); white.assign( max( white, rime.mul( 0.8 ) ).mul( cover0.oneMinus() ).mul( smoothstep( - 0.012, 0.0, high ) ).mul( on ) ); } else white.assign( max( white, smoothstep( 0.1, 0.7, foot.add( crumb.mul( 0.45 ) ).sub( 0.3 ) ).mul( 0.75 ) ).mul( cover0.oneMinus() ).mul( on ) ); // and dust that the wind throws up against the foot
			color.assign( mix( color, snowed ? vec3( 0.74, 0.8, 0.88 ) : vec3( 0.53, 0.35, 0.2 ), white ) ); rough.assign( mix( rough, 0.85, white ) );

		}

		// 4. the crease itself: dark, close, and less so where it is filled to the brim
		const dark = exp( o.div( - 0.02 * unit ) ).mul( 0.8 ).add( exp( o.div( - 0.09 * unit ) ).mul( 0.25 ) ).mul( joined ).mul( amount ).mul( cover0.mul( - 0.6 ).add( 1 ) );
		const dim = dark.clamp( 0, 0.9 ).mul( green.mul( - 0.45 ).add( 1 ) ).oneMinus().mul( foot.mul( - 0.3 ).mul( amount ).add( 1 ) ).toVar(); if ( snowed ) dim.assign( mix( dim, 1, cover0.mul( 0.6 ) ) ); // light gets through snow

		// 5. the ground at its foot, as on any other piece
		const v = smoothstep( 0, 0.5, F.element( 1 ).w ).mul( amount ).mul( prop ? smoothstep( - 0.002 * unit, - 0.012 * unit, F.element( 0 ).w.add( noise( P, 0.03 ).w.mul( 0.006 * unit ) ) ) : 1 ).mul( smoothstep( 0, 0.03 * unit, waterY.sub( height( P.xz ) ) ).mul( frozen ).oneMinus() ).mul( sandy ? smoothstep( 0.62, 0.84, g.y ) : 1 ).toVar(), pressed = memory ? memory.compression( P.xz ) : null;
		const fall = ( prop ? fillLooks.soil : LOOK[ ground.kind ] )( { dx, dy, pressed, distance: first, p: P, P, n: g, tone: float( 0.5 ), worn: float( 0 ), seed: float( 0.5 ), noise, wind: blow, unit, on: v.oneMinus() } ); // a prop brings maps of its own, and a shader may read only 16
		const low = fall.high.toVar(), upper = max( grain.add( v.oneMinus() ), low.add( v ) ).sub( 0.12 ).toVar(), hs = max( grain.add( v.oneMinus() ).sub( upper ), 0 ), hg = max( low.add( v ).sub( upper ), 0 );
		const cover = mix( hg.div( hs.add( hg ).max( 1e-4 ) ).mul( smoothstep( 0.02, 0.12, v ) ), 1, smoothstep( 0.9, 1, v ) ).toVar();
		color.assign( mix( color, fall.color, cover ) ); rough.assign( mix( rough, fall.rough, cover ) ); n.assign( normalize( mix( n, normalize( g.sub( fall.bump ) ), cover ) ) );
		if ( snowed ) dim.assign( mix( dim, 1, cover.mul( 0.85 ) ) );
		color.assign( mix( color, vec3( 0.03, 1, 0.55 ), all.sub( 1 ).clamp( 0, 1 ).mul( showBlend ).mul( 0.8 ) ) );

		return mat4( vec4( n, rough ), vec4( color.mul( dim.mul( 0.5 ).add( 0.5 ) ), dim ), vec4( cover, 0, cover.oneMinus().mul( cover0.oneMinus() ).mul( crack.mul( - 0.6 ).add( 1 ) ), lies ? max( cover, cover0 ) : 0 ), vec4( metal.mul( max( cover, cover0 ).oneMinus() ), prop ? max( cover, cover0 ).oneMinus().mul( white.oneMinus() ).mul( mark.dirt.mul( amount ).oneMinus() ) : 0, 0, 0 ) );

	} );

	const skins = new Map();
	/** Surfaces with their own UV maps share field logic but bind their own textures. */
	function material( surface ) {

		if ( skins.has( surface ) ) return skins.get( surface );
		const native = surface?.();
		const s = ( native?.scan ? shadeScan : shade )( native )( positionWorld ).toVar();
		// Keep three's tangent frame in normalNode. Reading normalMap inside
		// the colour branch can re-enter the material's shading graph.
		const world = s.element( 0 ).xyz;
		const normal = native?.normal ? mix( world, native.normal, s.element( 2 ).z ) : world;
		const skin = native?.source?.isMeshPhysicalMaterial ? new THREE.MeshPhysicalNodeMaterial() : new THREE.MeshStandardNodeMaterial( { metalness: 0 } );
		skin.positionNode = native?.prop ? stand( attribute( 'way', 'vec3' ) ) : position; skin.colorNode = s.element( 1 ).xyz; skin.aoNode = s.element( 1 ).w; skin.roughnessNode = s.element( 0 ).w; skin.normalNode = normalize( cameraViewMatrix.mul( vec4( normal, 0 ) ).xyz );
		if ( native?.prop ) { skin.metalnessNode = s.element( 3 ).x; keep( skin, native, s.element( 3 ).y ); }
		if ( sun ) skin.receivedShadowNode = snowSun( sun, s.element( 2 ).w, world, unit, sandy ? { spark: [ 0.06, 0.045, 0.03 ], edge: [ 0.05, 0.012, 0 ] } : {} ); // for a snow ground or a snow cover
		skins.set( surface, skin );
		return skin;

	}

	// Match the ground skin's two vertical projection steps at each root.
	const surfaceAt = xz => {

		const y = height( xz ).toVar(), P = vec3( xz.x, y, xz.y ).toVar();
		const query = () => field( P, float( - 1 ), vec3( 0, 1, 0 ), float( 0 ) );
		const F = query().toVar(), S = F.element( 3 ).w.toVar(), distance = F.element( 2 ).z.toVar();
		const rise = () => {

			const g = F.element( 0 );
			P.y.subAssign( g.w.clamp( S.mul( - 0.4 ), S.mul( 0.4 ) ).div( g.y.max( 0.4 ) ) );

		};
		rise(); F.assign( query() ); rise();
		P.y.assign( min( P.y, y.add( S.mul( 0.45 ) ) ) );
		return { P, n: F.element( 0 ).xyz, distance, noise, unit, pressed: memory ? memory.compression( xz ) : float( 0 ) };

	};

	function grass( options ) {

		const rockSample = ( id, local, normal ) => {

			const A = row( MAX_PLANES, id ).toVar(), q = row( MAX_PLANES + 1, id ).toVar();
			const P = turn( q, local.mul( A.w ) ).add( A.xyz ).toVar(), n = turn( q, normal ).toVar();
			const F = field( P, id, n, float( 0 ) ).toVar(), S = F.element( 3 ).w, g = F.element( 0 );
			const visible = smoothstep( - 0.008 * unit, 0.003 * unit, F.element( 2 ).w ).mul( smoothstep( 0, 0.04 * unit, F.element( 3 ).x ) );
			const filled = fillLooks && smoothstep( 0.004 * unit, 0.013 * unit, g.w.negate() ).mul( row( MAX_PLANES + 8, id ).w ); // grass takes root in a filled gap, not on bare rock
			const moss = cap( F, P, kindAt( id ) ).toVar();
			const onRock = ( fillLooks ? filled : smoothstep( 0.53, 0.95, moss ) ).mul( visible ).mul( smoothstep( 0.52, 0.88, n.y ) );
			const cover = fillLooks ? max( onRock, select( row( MAX_PLANES + 3, id ).w.greaterThan( 1.5 ), 0, 1 ).mul( smoothstep( 0.4, 0.75, F.element( 1 ).w ) ).mul( smoothstep( 0.25, 0.55, g.y ) ).mul( smoothstep( - 0.03 * unit, 0, F.element( 3 ).x ) ) ) : onRock; // and on the earth that climbs the foot
			P.subAssign( g.xyz.mul( g.w.clamp( S.mul( - 0.25 ), S.mul( 0.25 ) ) ) );
			P.y.addAssign( moss.mul( min( S.mul( 0.07 ), unit * 0.022 ) ) );
			return { P, n: g.xyz, distance: float( 0 ), noise, unit, pressed: float( 0 ), cover };

		};
		return makeGrass( options, { size, unit, look: LOOK[ ground.kind ], wind: blow, sample: surfaceAt, rockSample, pieces } );

	}

	/** small stones in the joints and at the feet. Add the mesh it gives you to the scene */
	function pebbles( options ) {

		const made = makePebbles( options, { pieces, bricks, cells: RES, unit, height, noise } ); loose.push( made ); made.settle(); return made.mesh;

	}

	/** dead leaves, twigs and small plants caught at the foot of everything. Needs { renderer }. Add what it gives you to the scene */
	function litter( options ) {

		const made = makeLitter( options, { pieces, sample: surfaceAt, noise, unit, wind: blow } ); caught.push( made ); made.settle(); return made.mesh;

	}

	/** snow that lies on props as one sheet: over the gaps between boards, round at the edge, banked up against what stands on them. Needs { renderer }. Add the mesh it gives you to the scene */
	function blanket( options ) {

		if ( ! snowed ) throw new Error( "softseam: blanket needs blend.cover 'snow'" );
		const other = Fn( ( [ P, me ] ) => { // the nearest thing that isn't part of this one

			const d = float( 0.5 * unit ).toVar();
			grid.each( P, id => If( abs( id.sub( me ) ).greaterThan( 0.5 ).and( touching( id, me ).lessThan( 1.5 ) ), () => { const a = row( MAX_PLANES, id ).toVar(), r = row( MAX_PLANES + 1, id ); d.assign( min( d, shape( id, turn( vec4( r.xyz.negate(), r.w ), P.sub( a.xyz ) ).div( a.w ).toVar(), row( MAX_PLANES + 2, id ).toVar(), true ).d.mul( a.w ) ) ); } ) );
			return d;

		} );
		sheeted.value = 1; sheet = makeBlanket( options, { pieces, capacity: MAX, unit, noise, near: other, look: LOOKS.snow, amount, dry: waterY, sun } ); return sheet.mesh;

	}
	let sheet = null;

	/** the nearest piece's distance at P, never more than a quarter: past a cell's edge a piece is not found, and a jump there would show */
	const stoneAt = Fn( ( [ P ] ) => {

		const d = float( 0.25 * unit ).toVar();
		grid.each( P, id => { const a = row( MAX_PLANES, id ).toVar(), r = row( MAX_PLANES + 1, id ); d.assign( min( d, shape( id, turn( vec4( r.xyz.negate(), r.w ), P.sub( a.xyz ) ).div( a.w ).toVar(), row( MAX_PLANES + 2, id ).toVar(), true ).d.mul( a.w ) ) ); } );
		return d;

	} );
	/** a frozen pool at waterLevel: give it to a flat mesh with a point every centimetre or two */
	const ice = options => ( frozen.value = 1 ) && makeIce( { sun, ...options }, { look: LOOKS.snow, level: waterY, unit, noise, stoneAt, height, amount, shapeOf: coverShape( COVERS.snow, unit, noise ) } );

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

	/** put a mesh in the group. kind: 'stone', 'wood', or one of your looks. A cutStone() is read from its planes, any other closed mesh is baked once.
	 * prop: true for a made thing. It stays hard and keeps its own material, and the place wears on it. age: 0 new, 1 old. shape: a simple closed mesh in its place for the distances, if yours is open or made of loose parts */
	function add( mesh, { kind: told, kind = 'stone', group = kind, /* told: what you said yourself */ surface, onBake, scan = false, prop = false, hangs = false, fit: fits = 1, age = 0.3, shape: solid = null } = {} ) {

		const source = mesh.material;
		if ( prop ) {

			if ( ! COVER ) throw new Error( 'softseam: a prop needs blend.cover or blend.fill' );
			if ( scan || onBake || surface ) throw new Error( 'softseam: a prop takes its surface from its material, without scan, surface or onBake' );
			if ( ! ( age >= 0 && age <= 1 ) ) throw new RangeError( 'softseam: age goes from 0 to 1' );
			group = null; // it never melts into anything
			surface = surfaceOf( source );

		}
		if ( scan ) {

			if ( ! fillLooks || ! source.map || ! source.normalMap ) throw new Error( 'softseam: a scan needs blend.fill, and a material with map and normalMap' );
			surface = () => ( { scan: true, color: texture( source.map ).rgb, normal: cameraWorldMatrix.mul( vec4( normalMap( texture( source.normalMap ), vec2( source.normalScale.x, source.normalScale.y ) ), 0 ) ).xyz.toVar(), rough: float( source.roughness ) } );

		}

		if ( pieces.length === MAX ) throw new Error( `softseam: more than ${ MAX } pieces, raise max` );
		const id = pieces.length, geometry = solid ?? mesh.geometry, cut = geometry.userData.cut, pos = geometry.getAttribute( 'position' ), o = id * PER * 4, D = rows.image.data; geometry.computeBoundingBox();
		const box = geometry.boundingBox.getSize( new THREE.Vector3() ), half = Math.min( box.x, box.y, box.z ) / 2, points = [], every = Math.max( 1, Math.floor( pos.count / 500 ) ); let ball = 0, brick = - 1;
		for ( let i = 0; i < pos.count; i ++ ) { v3.fromBufferAttribute( pos, i ); ball = Math.max( ball, v3.length() ); if ( i % every === 0 ) points.push( v3.clone() ); }

		if ( cut ) for ( let i = 0; i < MAX_PLANES; i ++ ) D.set( cut.planes[ i ] ?? [ 0, 0, 0, - 1 ], o + i * 4 );
		else {

			brick = bricks.findIndex( b => b.geometry === geometry && ( ! scan || b.map === source.map ) );
			if ( brick < 0 || ( ( onBake || scan ) && ! bricks[ brick ].surfaceUV ) ) {

				if ( brick < 0 ) brick = bricks.length;
				bricks[ brick ] = { geometry, ...bake( geometry, RES, { surfaceUV: !! onBake || scan } ) };
				if ( scan ) Object.assign( bricks[ brick ], { map: source.map, colour: broadColour( source.map.image, bricks[ brick ], Math.max( ...bricks[ brick ].size ) / RES ) } );
				brickTexture = null;

			}
			if ( onBake ) onBake( bricks[ brick ], id );
			D.set( [ ...bricks[ brick ].min, prop ? 2 + age : scan ? 1 : 0, ...bricks[ brick ].size, 0 ], o + ( MAX_PLANES + 3 ) * 4 ); D[ o + ( MAX_PLANES + 5 ) * 4 + 1 ] = hangs ? 1 : 0;

		}

		D.set( [ half, kindOf( kind ), brick, cut ? cut.worn : 0 ], o + ( MAX_PLANES + 2 ) * 4 );
		pieces.push( { id, mesh, kind, group, prop, glass: prop && source.transmission > 0, volume: box.x * box.y * box.z, links: new Set(), cut, brick, half, ball, points, was: new THREE.Matrix4().makeScale( 0, 0, 0 ), row: o, foot: [], tone: scan ? bricks[ brick ].colour.tone : null, fits, stony: told === 'stone', /* grey is a stone's own colour */ skin: fit && ( scan || prop ) && ! ( source.transmission > 0 ) /* glass has no paint to match */ ? { geometry: mesh.geometry, material: source, prop } : null } );
		mesh.userData.softseam = id; mesh.material = material( surface );
		if ( prop ) mesh.geometry = fine( mesh.geometry, mesh.scale.x, unit );
		for ( const skin of skins.values() ) skin.needsUpdate = true;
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
	const WAYS = grid.ways;

	// A scan that joins or leaves takes about half a second to change its tone and grow or lose its moss. Alone, it ends up exactly as it was.
	let clock = 0;
	function ease( now = false ) {

		const t = performance.now(), k = now ? 1 : 1 - Math.exp( - Math.min( t - clock, 100 ) / 160 ); let busy = false; clock = t;
		for ( const a of pieces ) if ( a.tone ) {

			const kin = ( a.formation?.members ?? [] ).filter( m => m.tone ), size = m => m.volume * m.scale ** 3, whole = kin.reduce( ( s, m ) => s + size( m ), 0 ), together = kin.length > 1;
			const goal = a.tone.map( ( v, i ) => together ? ( kin.reduce( ( s, m ) => s + m.tone[ i ] * size( m ), 0 ) / whole - v ) * unity.value : 0 ); goal.push( together ? 1 : 0 );
			a.shift ??= goal.slice();
			goal.forEach( ( v, i ) => { const gap = v - a.shift[ i ]; if ( Math.abs( gap ) < 0.003 ) a.shift[ i ] = v; else { a.shift[ i ] += gap * k; busy = true; } } );
			rows.image.data.set( a.shift, a.row + ( MAX_PLANES + 8 ) * 4 );

		}
		if ( busy ) rows.needsUpdate = true;
		return busy;

	}

	/** Once a frame. Pass { stamp: false } when teleporting pieces without a trail. */
	function update( { stamp = true, reframe = false } = {} ) {

		if ( ! brickTexture && bricks.length ) {

			const n = RES ** 3 * 4, tones = bricks.some( b => b.colour ), deep = bricks.length * ( tones ? 2 : 1 ), all = new Uint16Array( n * deep ), half = THREE.DataUtils.toHalfFloat, bytes = Uint16Array.from( { length: 256 }, ( _, v ) => half( v / 255 ) );
			bricks.forEach( ( b, k ) => { b.data.forEach( ( v, i ) => { all[ k * n + i ] = half( v ); } ); b.colour?.bytes.forEach( ( v, i ) => { all[ ( k + bricks.length ) * n + i ] = bytes[ v ]; } ); } );
			brickTexture = new THREE.Data3DTexture( all, RES, RES, RES * deep ); brickTexture.format = THREE.RGBAFormat; brickTexture.type = THREE.HalfFloatType; brickTexture.minFilter = brickTexture.magFilter = THREE.LinearFilter; brickTexture.needsUpdate = true;
			brickNode.value.dispose(); brickNode.value = brickTexture; brickCount.value = deep; toneFrom.value = bricks.length;

		}

		if ( reframe && blend ) for ( const a of pieces ) { a.formation = a.bedding = null; a.links.clear(); }
		const gone = pieces.filter( a => { a.mesh.updateWorldMatrix( true, false ); return reframe || ! a.was.equals( a.mesh.matrixWorld ); } ); if ( gone.length === 0 ) { sheet?.tick(); return ease(); }

		for ( const a of gone ) {

			if ( memory && a.at ) a.previous = { at: a.at, scale: a.scale, q: a.q };
			a.was.copy( a.mesh.matrixWorld ); const at = new THREE.Vector3(), q = new THREE.Quaternion(); a.was.decompose( at, q, s3 ); a.scale = s3.x; a.at = at; a.q = q; a.reach = a.half * a.scale * 1.2;
			rows.image.data.set( [ at.x, at.y, at.z, a.scale, q.x, q.y, q.z, q.w ], a.row + MAX_PLANES * 4 ); rows.image.data[ a.row + ( MAX_PLANES + 5 ) * 4 ] = a.ball * a.scale;
			a.foot = WAYS.map( () => - Infinity ); for ( const p of a.points ) { v3.copy( p ).applyMatrix4( a.was ).sub( at ); WAYS.forEach( ( w, i ) => { a.foot[ i ] = Math.max( a.foot[ i ], v3.x * w[ 0 ] + v3.z * w[ 1 ] ); } ); }

		}

		const changed = new Set( gone );
		for ( const a of gone ) {

			const i = a.id;
			grid.move( i, a );
			for ( const b of pieces ) {

				const j = b.id;
				if ( j === i || j < i && changed.has( b ) ) continue;
				const compatible = blend && a.group !== null && a.group === b.group;
				const small = Math.min( a.half * a.scale, b.half * b.scale );
				const apart = a.at.distanceTo( b.at ) > a.ball * a.scale + b.ball * b.scale;
				const depth = apart ? 0 : Math.max( 0, deep( a, b ), deep( b, a ) );
				// Use hysteresis at the edge of contact to keep loose rubble independent.
				const threshold = ( blend?.embed ?? 0.025 ) * small * ( a.links.has( b ) ? 0.5 : 1 );
				const fused = compatible && depth > threshold;
				const w = ( fused ? 0.1 : ruleFor( RULE, a.kind, b.kind ).width ) * small;
				const t = Math.min( 1, depth / Math.max( 0.5 * w, 1e-6 ) );
				if ( compatible ) {

					if ( fused ) { a.links.add( b ); b.links.add( a ); }
					else { a.links.delete( b ); b.links.delete( a ); }

				}
				touch.value.array[ i * MAX + j ] = touch.value.array[ j * MAX + i ] = fused ? - t : a.prop && b.prop && a.was.equals( b.was ) ? 2 : t; // 2: in exactly the same place, so two parts of one object, and nothing settles between them

			}

		}
		if ( blend ) {

			groups = formations( pieces );
			for ( const a of pieces ) {

				const { at, q, scale } = a.formation ?? a;
				rows.image.data.set( [ at.x, at.y, at.z, scale, q.x, q.y, q.z, q.w ], a.row + ( MAX_PLANES + 6 ) * 4 );

			}

		}
		for ( const l of loose ) l.settle();
		ease( reframe || ! stamp );
		rows.needsUpdate = touch.value.needsUpdate = true;
		if ( memory && stamp && ! reframe ) memory.record( gone );
		if ( fit && known !== pieces.length ) matchTones();
		if ( lifts.length ) { many.value = pieces.length; met?.settle(); banked?.settle(); }
		sheet?.settle( gone );
		for ( const l of caught ) l.settle(); // after the ground has found its height
		return true;

	}

	let known = 0;
	async function matchTones() { // again whenever something was added

		const now = known = pieces.length, mine = pieces.filter( a => a.skin );
		for ( const a of mine ) a.skin.tone ??= read( fit.renderer, a.skin ).then( c => ( { ...toneOf( c ), mean: [ 0, 1, 2 ].map( k => c.reduce( ( x, v ) => x + v[ k ], 0 ) / c.length ) } ) );
		const tones = await Promise.all( mine.map( a => a.skin.tone ) ); if ( known !== now || ! tones.length ) return;
		const place = placeOf( [ ...new Map( mine.map( ( a, i ) => [ a.skin.material, tones[ i ] ] ) ).values() ], COVER.soil );
		mine.forEach( ( a, i ) => { rows.image.data.set( [ ...tones[ i ].mean, 1 ], a.row + ( MAX_PLANES + 10 ) * 4 ); if ( a.skin.prop ) rows.image.data.set( a.change = fitOf( tones[ i ], place ).map( ( v, k ) => v * a.fits * ( a.stony && k > 1 ? 0.2 : 1 ) ), a.row + ( MAX_PLANES + 9 ) * 4 ); } ); rows.needsUpdate = true;

	}

	return { get formations() { return groups; }, fit: fitting, contact, fade: fading, add, grass, pebbles, litter, blanket, blendWidth, showBlend, erosion, unity, reach: reachOf, moss, geology, height, tracks: memory?.controls, floor: floorMesh, update, water, refresh, ice, rules: RULE, amount, wind: blow, waterLevel: waterY, pieces };

}
