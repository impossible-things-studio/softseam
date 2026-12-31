// What each kind looks like at one spot. A look is a function of position, so both sides of a joint can ask for it and get the same answer.
// at: { p: the spot in the piece's own space, P: the spot in the world, n: the slope there, tone, worn, seed, noise( p, size ), wind, on: 1 for a ground that lies up on a piece }
// Give back { color, rough, high, bump }. high: 0 in cracks, 1 on what sticks out; it decides where the snow stops. bump: a slope, in the space of `p` (for a ground: the world).
// noise( p, size ) is a vec4: its slope in xyz, its height (-1 to 1) in w. size: how big one lump is, in world units.
import { abs, clamp, dot, floor, float, fract, max, min, mix, sin, smoothstep, step, vec3 } from 'three/tsl';

const hash = p => fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ).mul( 43758.5453 ) );

/** angular painted patches: straight lines between a lattice's corners (Rock Lab's rockPaintVolume, MIT, (c) 2026 Marshall Smith) */
const patches = p => {

	const c = floor( p ).toVar(), f = fract( p ).toVar(), a = step( f.yzx, f ).mul( step( f.zxy, f ) ).toVar();
	const hi = max( f.x, max( f.y, f.z ) ).toVar(), lo = min( f.x, min( f.y, f.z ) ).toVar(), b = step( vec3( lo ).add( 1e-5 ), f ).toVar(), mid = f.x.add( f.y ).add( f.z ).sub( hi ).sub( lo );
	return hash( c ).mul( hi.oneMinus() ).add( hash( c.add( a ) ).mul( hi.sub( mid ) ) ).add( hash( c.add( b ) ).mul( mid.sub( lo ) ) ).add( hash( c.add( 1 ) ).mul( lo ) );

};

/** colour: dark, middle, light. The surface style follows Rock Lab's Alpine stone: one tone a face, worn pale edges, quiet in between */
export const stone = ( dark = [ 0.105, 0.12, 0.155 ], mid = [ 0.235, 0.25, 0.285 ], light = [ 0.47, 0.46, 0.44 ] ) => ( { p, n, tone, worn, seed, noise, unit } ) => {

	const q = p.add( seed.mul( 7.3 ) ).toVar(), broad = noise( q, 0.3 ).toVar(), fine = noise( q.mul( vec3( 1, 1.7, 1 ) ), 0.045 ).toVar(), grain = noise( q, 0.012 ).toVar();
	const paint = smoothstep( 0.4, 0.58, patches( q.div( unit ).mul( 7 ) ) ), crack = smoothstep( 0.035, 0.006, abs( broad.w.add( fine.w.mul( 0.05 ) ) ) ).mul( smoothstep( 0.12, 0.4, noise( q, 0.55 ).w ) ).toVar();
	const t = tone.sub( 0.5 ).mul( 0.5 ).add( seed.sub( 0.5 ).mul( 0.4 ) ).add( broad.w.mul( 0.22 ) ).add( paint.sub( 0.5 ).mul( 0.34 ) ).add( fine.w.mul( 0.12 ) ).add( grain.w.mul( 0.1 ) ).add( 0.5 ).clamp( 0, 1 );
	const base = mix( vec3( ...dark ), vec3( ...mid ), t ).toVar();

	return {
		color: mix( base, vec3( ...light ), worn.mul( broad.w.mul( 1.3 ).add( 0.62 ).clamp( 0, 1 ) ).mul( 0.62 ).add( smoothstep( 0.2, 1, n.y ).mul( 0.13 ) ) ).mul( crack.mul( - 0.45 ).add( 1 ) ),
		rough: fine.w.mul( 0.08 ).add( 0.86 ).sub( worn.mul( 0.1 ) ),
		high: fine.w.mul( 0.3 ).add( broad.w.mul( 0.25 ) ).add( grain.w.mul( 0.08 ) ).add( worn.mul( 0.3 ) ).add( 0.45 ).sub( crack.mul( 0.6 ) ).clamp( 0, 1 ),
		bump: fine.xyz.mul( 0.055 ).add( grain.xyz.mul( 0.075 ) ).add( broad.xyz.mul( 0.04 ) ),
	};

};

/** grey, weathered wood; the grain runs along the piece's own y */
export const wood = ( dark = [ 0.075, 0.05, 0.035 ], light = [ 0.36, 0.27, 0.19 ] ) => ( { p, seed, noise } ) => {

	const q = p.add( seed.mul( 5.1 ) ).toVar(), wave = noise( q.mul( vec3( 1, 0.3, 1 ) ), 0.16 ).toVar(), grain = noise( q.mul( vec3( 1, 0.09, 1 ) ), 0.02 ).toVar(), hair = noise( q.mul( vec3( 1, 0.12, 1 ) ), 0.008 ).toVar();
	const split = smoothstep( 0.12, 0.02, abs( grain.w.add( wave.w.mul( 0.4 ) ) ) ).mul( smoothstep( - 0.05, 0.3, wave.w ) ).toVar();
	const h = grain.w.mul( 0.5 ).add( hair.w.mul( 0.25 ) ).add( 0.5 ).sub( split.mul( 0.5 ) ).clamp( 0, 1 ).toVar();
	return { color: mix( vec3( ...dark ), vec3( ...light ), h.mul( 0.75 ).add( wave.w.mul( 0.3 ) ).add( 0.1 ).clamp( 0, 1 ) ), rough: float( 0.88 ), high: h, bump: grain.xyz.mul( 0.4 ).add( hair.xyz.mul( 0.2 ) ).mul( vec3( 1, 0.15, 1 ) ) };

};

export const snow = ( color = [ 0.83, 0.875, 0.94 ] ) => ( { P, noise } ) => {

	const soft = noise( P, 0.22 ).toVar(), mid = noise( P, 0.05 ).toVar(), grain = noise( P, 0.011 ).toVar();
	return { color: vec3( ...color ).mul( soft.w.mul( 0.025 ).add( mid.w.mul( 0.02 ) ).add( 1 ) ), rough: float( 0.82 ), high: mid.w.mul( 0.34 ).add( grain.w.mul( 0.07 ) ).add( soft.w.mul( 0.3 ) ).add( 0.5 ).clamp( 0, 1 ), bump: soft.xyz.mul( 0.06 ).add( mid.xyz.mul( 0.055 ) ).add( grain.xyz.mul( 0.07 ) ) };

};

/** ripples stand across the wind */
export const sand = ( dark = [ 0.4, 0.285, 0.17 ], light = [ 0.72, 0.56, 0.36 ] ) => ( { P, n, noise, wind, unit } ) => {

	const soft = noise( P, 0.4 ).toVar(), mid = noise( P, 0.07 ).toVar(), grain = noise( P, 0.008 ).toVar(), k = 74;
	const along = dot( P.xz, wind ).div( unit ).mul( k ).add( soft.w.mul( 5 ) ).add( mid.w.mul( 1.2 ) ).toVar(), flat = smoothstep( 0.93, 0.995, n.y ).mul( soft.w.mul( 0.9 ).add( 0.6 ).clamp( 0, 1 ) ).toVar();
	const wave = sin( along ).toVar(), slope = sin( along.add( 1.2 ) ).mul( flat ).mul( 0.16 );
	return { color: mix( vec3( ...dark ), vec3( ...light ), wave.mul( flat ).mul( 0.1 ).add( soft.w.mul( 0.22 ) ).add( mid.w.mul( 0.12 ) ).add( grain.w.mul( 0.3 ) ).add( 0.6 ).clamp( 0, 1 ) ), rough: float( 0.93 ), high: mid.w.mul( 0.4 ).add( grain.w.mul( 0.3 ) ).add( 0.5 ).clamp( 0, 1 ), bump: vec3( wind.x, 0, wind.y ).mul( slope ).add( grain.xyz.mul( 0.13 ) ).add( mid.xyz.mul( 0.05 ) ) };

};

/** cushions of moss with dark earth between them */
export const moss = ( deep = [ 0.022, 0.045, 0.014 ], tip = [ 0.15, 0.225, 0.06 ], earth = [ 0.05, 0.036, 0.026 ] ) => ( { P, n, noise, on } ) => {

	const soft = noise( P, 0.3 ).toVar(), pad = noise( P, 0.07 ).toVar(), leaf = noise( P, 0.014 ).toVar(), tuft = noise( P, 0.0065 ).toVar();
	const bare = smoothstep( 0.34, 0.5, soft.w.negate().add( pad.w.mul( - 0.35 ) ).add( leaf.w.mul( 0.12 ) ) ).mul( smoothstep( 0.75, 0.95, n.y ) ).mul( on.oneMinus() ).toVar();
	const h = pad.w.mul( 0.55 ).add( leaf.w.mul( 0.35 ) ).add( tuft.w.mul( 0.2 ) ).add( 0.5 ).clamp( 0, 1 ).toVar();
	const green = mix( vec3( ...deep ), vec3( ...tip ), h.mul( h ).mul( 1.25 ).clamp( 0, 1 ) ).mul( mix( vec3( 1 ), vec3( 1.22, 1.04, 0.75 ), soft.w.mul( 0.8 ).add( 0.4 ).clamp( 0, 1 ) ) );
	return { color: mix( green, vec3( ...earth ).mul( leaf.w.mul( 0.7 ).add( 1 ) ), bare ), rough: float( 0.95 ), high: h.sub( bare.mul( 0.4 ) ).clamp( 0, 1 ), bump: pad.xyz.mul( 0.4 ).add( leaf.xyz.mul( 0.42 ) ).add( tuft.xyz.mul( 0.25 ) ).mul( bare.mul( - 0.5 ).add( 1 ) ) };

};

export const soil = ( dark = [ 0.05, 0.032, 0.02 ], light = [ 0.19, 0.13, 0.085 ] ) => ( { P, noise } ) => {

	const soft = noise( P, 0.3 ).toVar(), clod = noise( P, 0.05 ).toVar(), grain = noise( P, 0.01 ).toVar();
	const h = clod.w.mul( 0.5 ).add( grain.w.mul( 0.4 ) ).add( 0.5 ).clamp( 0, 1 ).toVar();
	return { color: mix( vec3( ...dark ), vec3( ...light ), h.mul( 0.8 ).add( soft.w.mul( 0.2 ) ).clamp( 0, 1 ) ), rough: float( 0.95 ), high: h, bump: clod.xyz.mul( 0.3 ).add( grain.xyz.mul( 0.3 ) ) };

};

export const LOOKS = { stone: stone(), wood: wood(), snow: snow(), sand: sand(), moss: moss(), soil: soil() };
