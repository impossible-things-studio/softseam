// A soft cover with a body: cushions of moss, a blanket of snow. One shape, two settings.
// The skin itself is pushed out, so the edge is round, the outline changes and the shade is real. It needs a mesh with a point every centimetre or so.
// Shape: cushions of some 10 cm with tufts on them, ending in loose tufts and not at a line, after artifactgen by Nikhil Verma (MIT, crates/artifactgen/src/moss.rs).
// The block of round clumps comes from our own snow edge in another project; that follows the shell texturing demo by BrouxtForce (MIT).
import * as THREE from 'three/webgpu';
import { clamp, float, mix, smoothstep, texture3D, vec3 } from 'three/tsl';

// Lengths in units of the scene's `unit`. thin, deep: how thick it is where it runs out, and in a gap. big, small: one cushion, one tuft.
// lumps: how lumpy its top is. fray: how far the clumps break up its edge. edge: how soon it is at full height.
// dust: how much of it is caught on the stone's grain before the edge. brim: what the edge does to the stone's light beside it. dry: it keeps clear of water and ice.
// For props: the colour of the dirt there, how damp it is, and how much less readily it grows on them than on rock. bridge: how far it closes the grooves between boards.
// up, lee, shelter, foot, hollow, stain, patch: what it likes (lee: the side away from the wind). less: what all of that must beat. alone: also lies on a piece that touches nothing.
export const COVERS = {
	moss: { thin: 0.007, deep: 0.036, big: 0.085, small: 0.024, lumps: 0.55, fray: 0.34, edge: 0.3, up: 0.34, shelter: 1.15, foot: 0.3, hollow: 1.3, stain: 0.6, patch: 0.6, less: 1.12, alone: false, dust: 0, brim: [ 0.5, 0.5, 0.5 ], soil: [ 0.085, 0.06, 0.038 ], wet: 1, prop: 0.45, bridge: 0 },
	snow: { thin: 0.014, deep: 0.066, big: 0.32, small: 0.06, lumps: 0.1, fray: 0.12, edge: 0.42, up: 1.5, shelter: 0.3, foot: 0, hollow: 0.6, stain: 0, patch: 0.3, less: 1.5, alone: true, dust: 1, brim: [ 0.4, 0.53, 0.8 ], dry: true, soil: [ 0.2, 0.18, 0.16 ], wet: 0.6, prop: 0, bridge: 1 },
	sand: { thin: 0.004, deep: 0.034, big: 0.4, small: 0.05, lumps: 0.05, fray: 0.1, edge: 0.5, up: 1.9, lee: 0.35, shelter: 0.5, foot: 0.2, hollow: 0.9, stain: 0, patch: 0.5, less: 1.85 + 0.75, alone: true, dust: 0.8, brim: [ 0.66, 0.54, 0.43 ], soil: [ 0.5, 0.325, 0.19 ], wet: 0, prop: 0, bridge: 0.5 },
};

const M = 7, N = 48, STEEP = 32;
/** round clumps that repeat in every direction: slope in rgb, height in alpha */
export function clumpBlock() {

	let s = 7; const rnd = () => ( s = s * 16807 % 2147483647 ) / 2147483647, c = Float32Array.from( { length: M ** 3 * 5 }, rnd ), h = new Float32Array( N ** 3 ), w = ( i, k ) => ( i % k + k ) % k;
	for ( let z = 0; z < N; z ++ ) for ( let y = 0; y < N; y ++ ) for ( let x = 0; x < N; x ++ ) {

		const px = ( x + 0.5 ) / N * M, py = ( y + 0.5 ) / N * M, pz = ( z + 0.5 ) / N * M, qx = Math.floor( px ), qy = Math.floor( py ), qz = Math.floor( pz ); let sum = 0;
		for ( let k = - 1; k < 2; k ++ ) for ( let j = - 1; j < 2; j ++ ) for ( let i = - 1; i < 2; i ++ ) {

			const a = ( w( qx + i, M ) + w( qy + j, M ) * M + w( qz + k, M ) * M * M ) * 5, r = 0.6 + 0.32 * c[ a + 3 ];
			const d = ( qx + i + 0.1 + 0.8 * c[ a ] - px ) ** 2 + ( qy + j + 0.1 + 0.8 * c[ a + 1 ] - py ) ** 2 + ( qz + k + 0.1 + 0.8 * c[ a + 2 ] - pz ) ** 2;
			sum += Math.exp( 7 * ( 0.35 + 0.65 * c[ a + 4 ] ) * Math.max( - 1, 1 - d / ( r * r ) ) );

		}
		h[ x + y * N + z * N * N ] = Math.log( sum ) / 7;

	}
	const o = Float32Array.from( h ).sort(), lo = o[ Math.floor( o.length * 0.02 ) ], hi = o[ Math.floor( o.length * 0.995 ) ], out = new Uint8Array( N ** 3 * 4 ), byte = v => Math.round( Math.min( 1, Math.max( 0, v ) ) * 255 );
	for ( let i = 0; i < h.length; i ++ ) h[ i ] = Math.min( 1, Math.max( 0, ( h[ i ] - lo ) / ( hi - lo ) ) );
	const at = ( x, y, z ) => h[ w( x, N ) + w( y, N ) * N + w( z, N ) * N * N ], slope = v => byte( v * N / 2 / STEEP + 0.5 );
	for ( let z = 0; z < N; z ++ ) for ( let y = 0; y < N; y ++ ) for ( let x = 0; x < N; x ++ ) out.set( [ slope( at( x + 1, y, z ) - at( x - 1, y, z ) ), slope( at( x, y + 1, z ) - at( x, y - 1, z ) ), slope( at( x, y, z + 1 ) - at( x, y, z - 1 ) ), byte( at( x, y, z ) ) ], ( x + y * N + z * N * N ) * 4 );
	const t = new THREE.Data3DTexture( out, N, N, N ); t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
	return t;

}

/** The cover's shape at a spot. slim: how much of its full thickness it may have. climate: how well it does there, smooth; cover from 0 up. Gives its height, how far inside its edge we are, and the slope from the clumps (add what the climate itself does) */
export function coverShape( C, unit, noise ) {

	const block = clumpBlock();
	return ( p, climate, shelter, slim = float( 1 ) ) => {

		const bend = noise( p, 0.16 ), q = p.add( bend.xyz.mul( 0.012 * unit ) ).toVar(), a = texture3D( block, q.div( C.big * M * unit ) ).level( 0 ).toVar(), b = texture3D( block, q.zxy.div( C.small * M * unit ).add( 0.31 ) ).level( 0 ).toVar();
		const ga = a.xyz.sub( 0.5 ).mul( STEEP / ( C.big * M * unit ) ).toVar(), gb = vec3( b.y, b.z, b.x ).sub( 0.5 ).mul( STEEP / ( C.small * M * unit ) ).toVar();
		const inside = climate.add( a.w.sub( 0.5 ).mul( C.fray ) ).add( b.w.sub( 0.5 ).mul( C.fray * 0.5 ) ).toVar();
		const s = clamp( inside.div( C.edge ), 0, 1 ).toVar(), dome = s.mul( float( 2 ).sub( s ) ).sqrt().toVar(), steep = s.oneMinus().div( dome.max( 0.4 ) ).div( C.edge ).mul( smoothstep( 0, 0.02, s ) ).toVar(); // a quarter circle: steep where it leaves the stone, flat on top
		const thick = mix( C.thin, C.deep, smoothstep( 0, 1, climate.add( shelter.mul( 0.5 ) ) ) ).mul( slim ).mul( unit ).toVar(), top = a.w.mul( 0.68 ).add( b.w.mul( 0.32 ) ).mul( C.lumps ).add( 1 - C.lumps ).toVar();
		const along = steep.mul( thick ).mul( top ).toVar(); // how much the height gains for one step of climate
		return { height: thick.mul( dome ).mul( top ), inside, along, slope: ga.mul( C.fray ).add( gb.mul( C.fray * 0.5 ) ).mul( along ).add( ga.mul( 0.68 ).add( gb.mul( 0.32 ) ).mul( C.lumps ).mul( thick ).mul( dome ) ), lump: a.w.mul( 0.5 ).add( b.w.mul( 0.5 ) ) };

	};

}
