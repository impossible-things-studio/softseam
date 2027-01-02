export { meadow } from './meadow.js';
export { tiles } from './scan.js';
// What each kind looks like at one spot. A look is a function of position, so both sides of a joint can ask for it and get the same answer.
// at: { p: the spot in the piece's own space, P: the spot in the world, n: the slope there, tone, worn, seed, noise( p, size ), wind, on: 1 for a ground that lies up on a piece }
// Give back { color, rough, high, bump }. high: 0 in cracks, 1 on what sticks out; it decides where the snow stops. bump: a slope, in the space of `p` (for a ground: the world).
// noise( p, size ) is a vec4: its slope in xyz, its height (-1 to 1) in w. size: how big one lump is, in world units.
import { abs, cameraPosition, clamp, cos, dot, floor, float, fract, max, min, mix, sin, smoothstep, step, texture, vec2, vec3 } from 'three/tsl';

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

// Compressed ground loses some of its fine relief. Each surface chooses
// what comes through where it was pressed, before it blends with the rock.
function compact( surface, pressed, color, roughness ) {

	if ( ! pressed ) return surface;
	surface.color = mix( surface.color, color, pressed );
	surface.rough = mix( surface.rough, roughness, pressed );
	surface.bump = surface.bump.mul( pressed.mul( - 0.65 ).add( 1 ) );
	return surface;

}

export const snow = ( color = [ 0.83, 0.875, 0.94 ] ) => ( { pressed, P, noise } ) => {

	const soft = noise( P, 0.22 ).toVar(), mid = noise( P, 0.05 ).toVar(), grain = noise( P, 0.011 ).toVar();
	const surface = { color: vec3( ...color ).mul( soft.w.mul( 0.025 ).add( mid.w.mul( 0.02 ) ).add( 1 ) ), rough: float( 0.82 ), high: mid.w.mul( 0.34 ).add( grain.w.mul( 0.07 ) ).add( soft.w.mul( 0.3 ) ).add( 0.5 ).clamp( 0, 1 ), bump: soft.xyz.mul( 0.06 ).add( mid.xyz.mul( 0.055 ) ).add( grain.xyz.mul( 0.07 ) ) };

	return compact( surface, pressed, surface.color.mul( vec3( 0.54, 0.67, 0.8 ) ), 0.48 );

};

/** ripples stand across the wind */
export const sand = ( dark = [ 0.4, 0.285, 0.17 ], light = [ 0.72, 0.56, 0.36 ] ) => ( { pressed, P, n, noise, wind, unit } ) => {

	const soft = noise( P, 0.4 ).toVar(), mid = noise( P, 0.07 ).toVar(), grain = noise( P, 0.008 ).toVar(), k = 74;
	const along = dot( P.xz, wind ).div( unit ).mul( k ).add( soft.w.mul( 5 ) ).add( mid.w.mul( 1.2 ) ).toVar(), flat = smoothstep( 0.93, 0.995, n.y ).mul( soft.w.mul( 0.9 ).add( 0.6 ).clamp( 0, 1 ) ).toVar();
	const wave = sin( along ).toVar(), slope = sin( along.add( 1.2 ) ).mul( flat ).mul( 0.16 );
	const surface = { color: mix( vec3( ...dark ), vec3( ...light ), wave.mul( flat ).mul( 0.1 ).add( soft.w.mul( 0.22 ) ).add( mid.w.mul( 0.12 ) ).add( grain.w.mul( 0.3 ) ).add( 0.6 ).clamp( 0, 1 ) ), rough: float( 0.93 ), high: mid.w.mul( 0.4 ).add( grain.w.mul( 0.3 ) ).add( 0.5 ).clamp( 0, 1 ), bump: vec3( wind.x, 0, wind.y ).mul( slope ).add( grain.xyz.mul( 0.13 ) ).add( mid.xyz.mul( 0.05 ) ) };

	return compact( surface, pressed, surface.color.mul( vec3( 0.57, 0.49, 0.41 ) ), 0.56 );

};

/** Wind-blown sand: ripples that fork and wander, grains in clumps of 3 and 9 mm. Both after directed-desert by Directed Games (MIT, three/dunes-three.js); its clumps are mrdoob's (Codevember 2026, MIT) */
export const dunes = ( { color = [ 0.58, 0.372, 0.226 ], dark = [ 0.31, 0.17, 0.092 ], wave = 0.085, ripples = 1 } = {} ) => ( { pressed, P, n, noise, wind, unit, distance = null } ) => {

	const K = 2 * Math.PI / wave, q = P.xz.div( unit ).toVar(), across = dot( q, wind ).toVar(), along = dot( q, vec2( wind.y.negate(), wind.x ) ).toVar(), seen = cameraPosition.sub( P ).toVar(), far = seen.length().toVar();
	const px = far.mul( 0.0008 / unit ).div( dot( seen.div( far ), n ).abs().max( 0.15 ) ).toVar(), shown = s => smoothstep( s * 1.5, s * 0.5, px ); // about one pixel: what is finer than that only flickers
	const broad = noise( P, 1.1 ).toVar(), soft = noise( P, 0.3 ).toVar(), nine = noise( P, 0.009 ).toVar(), three = noise( P, 0.0035 ).toVar(), one = noise( P, 0.0014 ).toVar(), flat = vec3( q.x, 0.37, q.y ).mul( unit );
	const wander = broad.w.mul( 7 ).add( soft.w.mul( 2.6 ) ).add( noise( flat, 2.2 ).w.mul( 40 ) ), fork = noise( vec3( across.mul( K * 0.06 ), 0.3, along.mul( K * 0.008 ) ).mul( unit ), 1 ).w.mul( 9 );
	const hug = distance ? smoothstep( 0.22 * unit, 0, distance ).mul( 5 ) : float( 0 ); // they bend round what stands in the way
	const phase = across.mul( K ).add( wander ).add( fork ).add( hug ).toVar(), wide = across.mul( K / 4.7 ).add( broad.w.mul( 9 ) ).add( fork.mul( 0.5 ) ).toVar();
	const lies = smoothstep( 0.5, 0.18, n.xz.length().div( n.y.max( 0.05 ) ) ).mul( soft.w.mul( 0.5 ).add( broad.w.mul( 0.8 ) ).add( 0.85 ).clamp( 0.15, 1.2 ) ).mul( ripples ).toVar(), sharp = smoothstep( 1.5 / K, 0.3 / K, px ).mul( lies ).toVar();
	const slope = cos( phase.add( sin( phase ).mul( 0.85 ) ) ).mul( 0.2 ).mul( sharp ).add( cos( wide ).mul( 0.045 ).mul( lies ) ), crest = sin( phase ).mul( 0.5 ).mul( sharp ).add( 0.5 ).toVar();
	const grains = nine.w.mul( shown( 0.009 ) ).add( three.w.mul( shown( 0.0035 ) ) ).add( one.w.mul( shown( 0.0014 ) ).mul( 0.8 ) ).toVar(), hue = broad.w.add( soft.w.mul( 0.5 ) );
	const heavy = smoothstep( 0.5, 0.1, crest ).mul( smoothstep( - 0.05, 0.3, soft.w.add( three.w.mul( 0.4 ) ) ) ).mul( 0.3 ); // dark, heavy grains stay behind in the troughs
	const surface = { color: mix( vec3( ...color ), vec3( ...dark ), heavy ).mul( vec3( hue.mul( 0.07 ).add( 1 ), 1, hue.mul( - 0.13 ).add( 1 ) ) ).mul( grains.mul( 0.3 ).add( crest.mul( 0.12 ) ).add( broad.w.mul( 0.1 ) ).add( 0.94 ) ), rough: float( 0.93 ),
		high: grains.mul( 0.4 ).add( crest.mul( 0.2 ) ).add( 0.4 ).clamp( 0, 1 ), bump: vec3( wind.x, 0, wind.y ).mul( slope ).add( soft.xyz.mul( 0.035 ) ).add( nine.xyz.mul( shown( 0.009 ) ).mul( 0.13 ) ).add( three.xyz.mul( shown( 0.0035 ) ).mul( 0.13 ) ).add( one.xyz.mul( shown( 0.0014 ) ).mul( 0.13 ) ) };

	return compact( surface, pressed, surface.color.mul( 0.72 ), 0.56 );

};

/** cushions of moss with dark earth between them */
export const moss = ( deep = [ 0.022, 0.045, 0.014 ], tip = [ 0.15, 0.225, 0.06 ], earth = [ 0.05, 0.036, 0.026 ] ) => ( { pressed, P, n, noise, on } ) => {

	const soft = noise( P, 0.3 ).toVar(), pad = noise( P, 0.07 ).toVar(), leaf = noise( P, 0.014 ).toVar(), tuft = noise( P, 0.0065 ).toVar();
	const bare = smoothstep( 0.34, 0.5, soft.w.negate().add( pad.w.mul( - 0.35 ) ).add( leaf.w.mul( 0.12 ) ) ).mul( smoothstep( 0.75, 0.95, n.y ) ).mul( on.oneMinus() ).toVar();
	const h = pad.w.mul( 0.55 ).add( leaf.w.mul( 0.35 ) ).add( tuft.w.mul( 0.2 ) ).add( 0.5 ).clamp( 0, 1 ).toVar();
	const green = mix( vec3( ...deep ), vec3( ...tip ), h.mul( h ).mul( 1.25 ).clamp( 0, 1 ) ).mul( mix( vec3( 1 ), vec3( 1.22, 1.04, 0.75 ), soft.w.mul( 0.8 ).add( 0.4 ).clamp( 0, 1 ) ) );
	const surface = { color: mix( green, vec3( ...earth ).mul( leaf.w.mul( 0.7 ).add( 1 ) ), bare ), rough: float( 0.95 ), high: h.sub( bare.mul( 0.4 ) ).clamp( 0, 1 ), bump: pad.xyz.mul( 0.4 ).add( leaf.xyz.mul( 0.42 ) ).add( tuft.xyz.mul( 0.25 ) ).mul( bare.mul( - 0.5 ).add( 1 ) ) };

	return compact( surface, pressed, vec3( ...earth ).mul( leaf.w.mul( 0.85 ).add( 0.84 ) ), 0.77 );

};

export const soil = ( dark = [ 0.05, 0.032, 0.02 ], light = [ 0.19, 0.13, 0.085 ] ) => ( { pressed, P, noise } ) => {

	const soft = noise( P, 0.3 ).toVar(), clod = noise( P, 0.05 ).toVar(), grain = noise( P, 0.01 ).toVar();
	const h = clod.w.mul( 0.5 ).add( grain.w.mul( 0.4 ) ).add( 0.5 ).clamp( 0, 1 ).toVar();
	const surface = { color: mix( vec3( ...dark ), vec3( ...light ), h.mul( 0.8 ).add( soft.w.mul( 0.2 ) ).clamp( 0, 1 ) ), rough: float( 0.95 ), high: h, bump: clod.xyz.mul( 0.3 ).add( grain.xyz.mul( 0.3 ) ) };

	return compact( surface, pressed, surface.color.mul( 0.6 ), 0.64 );

};

/** Three projections in the formation's coordinates. The textures belong to
 * the caller. Set repeat wrapping on both axes and sRGB on the colour map. */
export function triplanar( { map, roughnessMap, heightMap, size = 1, roughness = 0.84 } ) {

	if ( ! map?.isTexture || ! Number.isFinite( size ) || size <= 0 ) throw new TypeError( 'softseam: triplanar needs a colour map and positive size' );
	const look = at => {

		const frame = at.formation ?? at;
		const p = frame.p.div( size ).toVar(), dx = frame.dx.div( size ).toVar(), dy = frame.dy.div( size ).toVar();
		const a = abs( at.formation ? frame.n : at.localNormal ).pow( 4 ).toVar();
		const w = a.div( a.x.add( a.y ).add( a.z ).max( 1e-6 ) ).toVar();
		const sample = tex => {

			const plane = axes => texture( tex, p[ axes ] ).grad( dx[ axes ], dy[ axes ] );
			return plane( 'zy' ).mul( w.x ).add( plane( 'xz' ).mul( w.y ) ).add( plane( 'xy' ).mul( w.z ) );

		};
		return {
			color: sample( map ).rgb, rough: roughnessMap ? sample( roughnessMap ).g : float( roughness ),
			high: heightMap ? sample( heightMap ).r : float( 0.5 ), bump: vec3( 0 ),
		};

	};
	look.usesGradients = true;
	return look;

}

/** Sedimentary rock. A single warped coordinate cuts through the entire
 * outcrop. A second, near-vertical family of fractures interrupts the beds.
 * The slope of the relief is projected onto the surface before lighting. */
export const sandstone = ( { spacing = 0.135, dip = 0.14, weather = 1 } = {} ) => {

	const axis = vec3( dip, 1, - 0.088 ).normalize();
	function layers( point, noise, unit ) {

		const cloud = noise( point, 0.48 ).toVar(), mineral = noise( point, 0.12 ).toVar();
		const bed = dot( point, axis ).div( unit ).add( cloud.w.mul( 0.09 ) ).add( mineral.w.mul( 0.014 ) ).div( spacing ).toVar();
		const deposits = noise( vec3( bed.mul( unit ), 0, 0 ), 1.18 ).toVar();
		return { bed, deposits, cloud, mineral };

	}

	const look = ( { formation, p, n, noise, unit, worn, tone } ) => {

		const point = formation ? formation.p.toVar() : p, normal = formation ? formation.n.toVar() : n;
		const { bed, deposits, cloud, mineral } = layers( point, noise, unit );
		const grit = noise( point, 0.015 ).toVar(), pore = noise( point, 0.004 ).toVar();
		const lamina = noise( vec3( bed.mul( unit ), 0, 0 ), 0.12 ).toVar();
		const iron = smoothstep( - 0.26, 0.37, deposits.w.add( cloud.w.mul( 0.26 ) ) ).toVar();
		const ledge = smoothstep( 0.025, 0.16, abs( deposits.w.sub( 0.04 ) ) ).oneMinus().toVar();
		const bedding = smoothstep( 0.2, 0.56, lamina.w.add( grit.w.mul( 0.14 ) ) ).toVar();
		const jointAxis = vec3( 0.85, - 0.16, 0.5 ).normalize();
		const fault = dot( point, jointAxis ).div( unit ).add( mineral.w.mul( 0.052 ) ).add( grit.w.mul( 0.005 ) ).mul( 2.6 ).toVar();
		const split = fract( fault ).sub( 0.5 ).toVar();
		const crack = smoothstep( 0.002, 0.023, abs( split ) ).oneMinus().mul( smoothstep( - 0.18, 0.28, cloud.w.add( deposits.w.mul( 0.5 ) ) ) ).toVar();

		const rock = mix( vec3( 0.21, 0.095, 0.057 ), vec3( 0.55, 0.304, 0.17 ), iron ).toVar();
		const bleached = smoothstep( 0.34, 0.95, n.y ).mul( 0.25 ).add( worn.mul( 0.14 ) ).add( ledge.mul( 0.36 ) );
		const color = mix( rock, vec3( 0.85, 0.64, 0.42 ), bleached )
			.mul( grit.w.mul( 0.16 ).add( pore.w.mul( 0.14 ) ).add( mineral.w.mul( 0.23 ) ).add( tone.mul( 0.16 ) ).add( 0.92 ) )
			.mul( bedding.mul( - 0.32 ).add( 1 ) ).mul( crack.mul( - 0.74 ).add( 1 ) );
		const relief = axis.mul( deposits.x.mul( 0.49 ).add( lamina.x.mul( 0.18 ) ) )
			.add( jointAxis.mul( split.mul( 45 ).mul( crack ) ) ).add( grit.xyz.mul( 0.16 ) ).add( pore.xyz.mul( 0.15 ) ).mul( weather ).toVar();
		const tangent = relief.sub( normal.mul( dot( normal, relief ) ) );
		return {
			color, rough: iron.mul( - 0.16 ).add( grit.w.mul( 0.07 ) ).add( 0.92 ),
			high: iron.mul( 0.29 ).add( ledge.mul( 0.21 ) ).add( grit.w.mul( 0.18 ) ).add( 0.31 ).sub( crack.mul( 0.4 ) ).clamp( 0, 1 ),
			bump: formation ? formation.toLocal( tangent ) : tangent,
		};

	};

	// Signed relief, sampled by the vertex and fragment distance queries.
	// Recess the softer beds on steep slopes, leaving the harder ones proud.
	look.relief = ( { p, n, noise, unit } ) => {

		const { deposits, mineral } = layers( p, noise, unit );
		const hard = smoothstep( - 0.27, 0.2, deposits.w.add( mineral.w.mul( 0.16 ) ) );
		return hard.sub( 0.63 ).mul( 0.026 * unit ).mul( n.y.abs().oneMinus() ).mul( weather );

	};
	return look;

};

export const LOOKS = { stone: stone(), sandstone: sandstone(), wood: wood(), snow: snow(), sand: sand(), dunes: dunes(), moss: moss(), soil: soil() };

/** one ground above a level, another below it: a snowy bank and the bed of a pool */
export const shore = ( { above, below, level, unit = 1 } ) => at => {

	const a = above( at ), b = below( at ), t = smoothstep( - 0.004 * unit, 0.006 * unit, at.P.y.sub( level ).add( at.noise( at.P, 0.012 ).w.mul( 0.005 * unit ) ) ).toVar();
	return Object.fromEntries( [ 'color', 'rough', 'high', 'bump' ].map( k => [ k, mix( b[ k ], a[ k ], t ) ] ) );

};
