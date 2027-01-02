// Snow and ice that join what stands in them.
// Ice: what you see depends on how much ice the light goes through. The order (snow, frosted and matt, blue, near black; rough .75 to .12) is icefall's
// (github.com/metavert-io/icefall, MIT, web/src/render/glacier.js). Here "how much" is measured along the bent ray, live, against the stones and the ground themselves.
// The cracks inside are our own, from another project. Sparkles: Fox at First Light (github.com/poteto/grok-5-aaa-experiments, MIT; after Deliot and Belcour 2023).
import * as THREE from 'three/webgpu';
import {
	abs, Break, cameraPosition, cameraViewMatrix, cross, dFdx, dFdy, dot, exp, float, Fn, fract, If, int, Loop, mat4, max, min, mix, modelWorldMatrix, modelWorldMatrixInverse, normalize,
	positionLocal, positionWorld, refract, select, smoothstep, uniform, varyingProperty, vec2, vec3, vec4, wgslFn
} from 'three/tsl';

const hash = wgslFn( `fn softseamHash(x: u32) -> u32 { let s = x * 747796405u + 2891336453u; let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }` );
const glint = wgslFn( `fn softseamGlint(p: vec2f, cell: f32, toPx: mat2x2f, hv: vec3f, prob: f32, nfl: f32, s: u32) -> f32 {
  let g = p / cell; let c = vec2i(floor(g)); let dir = vec2i(floor(hv.xz * 40.0 + hv.y * 17.0));
  let h0 = softseamHash((u32(c.x) * 0x8da6b343u) ^ softseamHash((u32(c.y) * 0xd8163841u) ^ s));
  if (f32(softseamHash(h0 ^ (u32(dir.x) * 7919u) ^ (u32(dir.y) * 104729u))) / 4294967296.0 > 1.0 - pow(1.0 - prob, nfl)) { return 0.0; }
  let hh = softseamHash(h0 + 17u); let off = vec2f(f32(hh & 255u), f32((hh >> 8u) & 255u)) / 255.0 * 0.7 + 0.15;
  let d = toPx * ((g - vec2f(c) - off) * cell);
  return exp(-dot(d, d) * 1.1) * (0.12 + 1.9 * pow(f32((hh >> 16u) & 255u) / 255.0, 6.0)) * (1.0 + nfl * prob);
}`, [ hash ] );
const glints = wgslFn( `fn softseamGlints(p: vec2f, dx: vec2f, dy: vec2f, hv: vec3f, n: vec3f) -> f32 {
  let det = dx.x * dy.y - dy.x * dx.y; let id = select(0.0, 1.0 / det, abs(det) > 1e-14);
  let toPx = mat2x2f(dy.y * id, -dx.y * id, -dy.x * id, dx.x * id);
  let a = length(dx); let b = length(dy); let fp = max(max(max(a, b) * 0.5, sqrt(a * b) * 1.2), 1e-4);
  let nh = max(dot(n, hv), 0.0); let q = nh * nh * (0.041 - 1.0) + 1.0; let prob = 0.02 * (0.15 + 2.0 * 0.041 / (3.14159 * q * q));
  let lv = clamp(log2(fp * 6.0 / 0.002), 0.0, 7.0); let l0 = floor(lv); let lf = lv - l0; let cell = 0.002 * exp2(l0);
  let n0 = 1.0 - smoothstep(1.0, 4.5, lv) * 0.75;
  return softseamGlint(p, cell, toPx, hv, prob, n0 * (1.0 - lf), u32(l0) * 13u + 1u) + softseamGlint(p, cell * 2.0, toPx, hv, prob, n0 * lf * 1.2, u32(l0 + 1.0) * 13u + 1u);
}`, [ glint ] );

/** What snow does with the sun: it sparkles, and the edge of a shadow goes blue, since light that went through snow has lost its red. For material.receivedShadowNode; snowy: how much of this spot is snow */
export const snowSun = ( sun, snowy, normal, unit, { spark: bright = [ 0.22, 0.22, 0.22 ], edge = [ 0.08, 0.16, 0.3 ] } = {} ) => {

	const L = uniform( new THREE.Vector3( 0, 1, 0 ) ).onRenderUpdate( ( _, self ) => self.value.copy( sun.position ).sub( sun.target.position ).normalize() );
	return Fn( ( [ shadow ] ) => {

		const p = positionWorld.xz.div( unit ).mul( 1.6 ), s = vec3( shadow ).toVar(), V = normalize( cameraPosition.sub( positionWorld ) );
		const spark = glints( { p, dx: dFdx( p ), dy: dFdy( p ), hv: normalize( V.add( L ) ), n: normal } ).mul( 14 ).min( 12 ).mul( smoothstep( 0.03, 0.15, dot( normal, L ) ) );
		return s.mul( vec3( ...bright ).mul( spark.mul( snowy ) ).add( 1 ) ).add( vec3( ...edge ).mul( s.x.mul( s.x.oneMinus() ).mul( 4 ) ).mul( snowy ) );

	} );

};

/** A frozen surface at `level`, for a flat mesh with a point every centimetre or two. Stones go on down into it, snow lies on it with the same round edge as on the stones */
export function makeIce( { cover = 0, sun = null } = {}, { look, level, unit, noise, stoneAt, height, shapeOf, amount } ) {

	const snowed = uniform( cover ), climate = varyingProperty( 'vec2', 'softseamIce' ), LIFT = 0.55; // drifts on open ice are thinner than on a ledge
	const m = new THREE.MeshStandardNodeMaterial( { transparent: true, metalness: 0 } );
	m.positionNode = Fn( () => {

		const p = modelWorldMatrix.mul( vec4( positionLocal, 1 ) ).xyz.toVar(); p.y.assign( level );
		const stone = stoneAt( p ).toVar(), shore = height( p.xz ).sub( level ).div( unit ).toVar(); // it gathers against stones and along the bank, and lies in patches between
		const c = noise( p, 0.62 ).w.mul( 0.75 ).add( noise( p, 0.2 ).w.mul( 0.35 ) ).add( exp( stone.max( 0 ).div( - 0.09 * unit ) ).mul( noise( p, 0.36 ).w.mul( 0.9 ).add( 0.12 ) ) ).add( smoothstep( - 0.06, 0.0, shore ).mul( 0.8 ) ).add( snowed ).sub( 0.34 ).toVar();
		climate.assign( vec2( c, stone ) );
		p.y.addAssign( shapeOf( p, c, float( 0 ) ).height.mul( LIFT ).mul( amount ) );
		return modelWorldMatrixInverse.mul( vec4( p, 1 ) ).xyz;

	} )();

	const s = Fn( () => {

		const top = positionWorld.toVar(), P = vec3( top.x, level, top.z ).toVar(), c = climate.x.toVar(), stone = climate.y.div( unit ).toVar(), rx = dFdx( P ).toVar(), ry = dFdy( P ).toVar(), cx = dFdx( c ).toVar(), cy = dFdy( c ).toVar(), up = vec3( 0, 1, 0 );
		const body = shapeOf( P, c, float( 0 ) ), fleck = noise( P, 0.007 ).toVar(), grain = noise( P, 0.016 ).w.mul( 0.6 ).add( fleck.w.mul( 0.5 ) ).toVar();
		const snowy = smoothstep( 0, 0.05, body.inside.add( fleck.w.mul( 0.05 ) ) ).mul( amount ).toVar();

		// the ice itself: a slightly uneven top, and the bent ray under it
		const swell = noise( P, 0.34 ).xyz.mul( 0.016 ).add( noise( P, 0.07 ).xyz.mul( 0.008 ) ), n = normalize( up.sub( vec3( swell.x, 0, swell.z ) ) ).toVar();
		const V = normalize( cameraPosition.sub( top ) ).toVar(), ray = refract( V.negate(), n, 1 / 1.31 ).toVar(), into = d => P.add( ray.mul( float( d ).mul( unit ) ) );
		const t = float( 0.004 * unit ).toVar();
		Loop( { start: int( 0 ), end: int( 7 ), type: 'int', condition: '<' }, () => { const q = P.add( ray.mul( t ) ).toVar(), d = min( stoneAt( q ), q.y.sub( height( q.xz ) ) ).toVar(); If( d.lessThan( 0.002 * unit ), () => { Break(); } ); t.addAssign( d ); } );
		const through = t.div( unit ).toVar(), far = exp( through.div( - 0.25 ) ).oneMinus().toVar();
		const color = mix( vec3( 0.3, 0.45, 0.5 ), vec3( 0.045, 0.115, 0.15 ), smoothstep( 0, 0.7, far ) ).toVar(), alpha = far.mul( 0.9 ).add( 0.06 ).toVar();

		// inside: pale clouds full of air, bubbles, and cracks that stand in the ice as sheets, so they slide against its surface as you move
		const cloud = smoothstep( 0.05, 0.6, noise( into( 0.03 ), 0.3 ).w.add( noise( into( 0.02 ), 0.08 ).w.mul( 0.35 ) ) ).mul( smoothstep( 0.02, 0.1, through ) ).toVar();
		const bubble = smoothstep( 0.5, 0.64, noise( into( 0.018 ), 0.013 ).w ).mul( smoothstep( 0.0, 0.4, noise( P, 0.16 ).w ) ).mul( smoothstep( 0.015, 0.03, through ) ).toVar();
		const sheet = float( 0 ).toVar(), px = max( rx.length(), ry.length() ).toVar(), bend = noise( P, 0.5 ).w.mul( 0.07 ).add( noise( P, 0.07 ).w.mul( 0.012 ) ).toVar();
		for ( const [ x, y, z, gap, seed ] of [ [ 0.84, 0.42, 0.5, 0.37, 0.2 ], [ - 0.4, - 0.5, 0.88, 0.45, 0.62 ], [ 0.98, - 0.6, - 0.2, 0.62, 0.35 ] ] ) { // where the bent ray goes through each one

			const way = vec3( x, y, z ), off = fract( dot( P, way ).div( unit ).add( bend ).div( gap ).add( seed ) ).sub( 0.5 ).mul( gap ).toVar(), lean = dot( ray, way ).toVar(), d = off.negate().div( select( abs( lean ).lessThan( 1e-3 ), 1e-3, lean ) ).toVar(), q = into( d ).toVar();
			const some = smoothstep( - 0.35, 0.1, noise( P.add( seed * 7 ), 0.6 ).w ).toVar(), deep = noise( P.add( seed * 3 ), 0.3 ).w.mul( 0.05 ).add( 0.06 ).max( 0.015 );
			const veil = smoothstep( 0, 0.002, d ).mul( smoothstep( deep, 0, d ) ).mul( smoothstep( through, through.mul( 0.8 ), d ) ).mul( noise( q.mul( vec3( 1, 2.5, 1 ) ), 0.04 ).w.mul( 0.5 ).add( 0.45 ).clamp( 0.1, 1 ) );
			sheet.addAssign( max( veil.mul( 0.3 ), smoothstep( px.div( unit ).mul( 1.3 ).max( 0.0022 ), 0, abs( off ) ).mul( 0.6 ) ).mul( some ) );

		}
		color.assign( mix( color, vec3( 0.42, 0.57, 0.64 ), cloud.mul( 0.45 ) ) ); alpha.assign( max( alpha, cloud.mul( 0.5 ) ) );
		const white = max( sheet.min( 1 ), bubble.mul( 0.55 ) ).toVar(); color.assign( mix( color, vec3( 0.66, 0.79, 0.85 ), white.mul( 0.75 ) ) ); alpha.assign( max( alpha, white.mul( 0.85 ) ) );

		// where it meets stone or snow it is frosted, in broken grains
		const near = max( smoothstep( 0.04, 0.0, stone ), smoothstep( - 0.3, 0.02, body.inside ).mul( 0.85 ) ).mul( amount ).toVar(), region = max( near, smoothstep( 0.25, 0.7, noise( P, 0.24 ).w.add( 0.1 ) ).mul( 0.5 ) ).toVar();
		const frost = smoothstep( 0.35, 0.85, region.add( grain.mul( 0.42 ) ) ).mul( smoothstep( 0, 0.25, region ) ).toVar();
		color.assign( mix( color, vec3( 0.66, 0.77, 0.86 ), frost.mul( 0.8 ) ) ); alpha.assign( max( alpha, frost.mul( 0.9 ) ) );
		const rough = mix( 0.28, 0.8, frost ).add( white.mul( 0.15 ) ).toVar(); n.assign( normalize( n.sub( vec3( fleck.x, 0, fleck.z ).mul( frost ).mul( 0.04 ) ) ) );

		// the snow's edge takes light from the ice beside it; then the snow
		color.mulAssign( mix( vec3( 1 ), vec3( 0.42, 0.56, 0.82 ), smoothstep( - 0.13, 0, body.inside ).mul( snowy.oneMinus() ).mul( 0.75 ) ) );
		const r1 = cross( ry, up ), r2 = cross( up, rx ), det = dot( rx, r1 ).toVar(), runs = r1.mul( cx ).add( r2.mul( cy ) ).div( select( abs( det ).lessThan( 1e-12 ), 1e-12, det ) );
		const rise = body.slope.add( runs.mul( body.along ) ).mul( LIFT ), f = look( { P: top, noise, unit, pressed: null } ), face = normalize( up.sub( vec3( rise.x, 0, rise.z ) ).sub( f.bump ) );
		return mat4( vec4( normalize( mix( n, face, snowy ) ), mix( rough, f.rough, snowy ) ), vec4( mix( color, f.color, snowy ), max( alpha, snowy ) ), vec4( snowy ), vec4( 0 ) );

	} )().toVar();
	m.colorNode = s.element( 1 ).xyz; m.opacityNode = s.element( 1 ).w; m.roughnessNode = s.element( 0 ).w; m.normalNode = normalize( cameraViewMatrix.mul( vec4( s.element( 0 ).xyz, 0 ) ).xyz );
	if ( sun ) m.receivedShadowNode = snowSun( sun, s.element( 2 ).x, s.element( 0 ).xyz, unit );
	m.envMapIntensity = 2;
	return Object.assign( m, { cover: snowed } );

}
