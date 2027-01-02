// Man-made things: a crate, a barrel, a broken pillar. They stay hard and keep their own shape; the ground comes up to them, and the place leaves its marks.
// The order of the layers follows weathered-shaders by TonyFyled (MIT, src/glsl.js): damp climbs from the floor in uneven runs, dirt packs into the edges, dust settles on what faces up, iron rusts where it is damp.
// Soil in the crevices at the foot, and a film of dust that thins out up the wall: after the description of Ground Blend for Unreal.
import {
	cameraWorldMatrix, exp, faceDirection, float, materialAO, materialClearcoat, materialEmissive, materialIridescence, materialOpacity, materialSheen, materialTransmission, mix, normalMap,
	smoothstep, texture, vec2, vec3, vec4, vertexColor
} from 'three/tsl';
import { BufferAttribute, DoubleSide } from 'three/webgpu';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';

/** A cover needs a point every few centimetres to stand up from. A copy with its long edges split, the shape stays the same.
 * shortcut: one size for the whole mesh, at most about 120,000 triangles; split by distance if big buildings need snow with a body */
export function fine( geometry, scale, unit ) {

	const g = geometry.index ? geometry.toNonIndexed() : geometry, p = g.attributes.position, v = i => [ p.getX( i ), p.getY( i ), p.getZ( i ) ]; let area = 0;
	for ( let i = 0; i < p.count; i += 3 ) { const [ a, b, c ] = [ v( i ), v( i + 1 ), v( i + 2 ) ], u = b.map( ( x, k ) => x - a[ k ] ), w = c.map( ( x, k ) => x - a[ k ] ); area += Math.hypot( u[ 1 ] * w[ 2 ] - u[ 2 ] * w[ 1 ], u[ 2 ] * w[ 0 ] - u[ 0 ] * w[ 2 ], u[ 0 ] * w[ 1 ] - u[ 1 ] * w[ 0 ] ) / 2; }
	g.computeBoundingBox(); const s = g.boundingBox.max.clone().sub( g.boundingBox.min ), step = Math.min( 0.028, Math.max( 0.007, Math.min( s.x, s.y, s.z ) * scale / unit * 0.06 ) ); // small things closer together
	const made = new TessellateModifier( Math.max( step * unit / scale, Math.sqrt( area / 40000 ) ), 14 ).modify( g ), at = made.attributes.position, n = made.attributes.normal, way = new Float32Array( at.count * 3 ), sums = new Map();
	const key = i => [ at.getX( i ), at.getY( i ), at.getZ( i ) ].map( x => Math.round( x * scale / unit * 1e4 ) ).join(), keys = Array.from( { length: at.count }, ( _, i ) => key( i ) );
	keys.forEach( ( k, i ) => { const s = sums.get( k ) ?? [ 0, 0, 0 ]; s[ 0 ] += n.getX( i ); s[ 1 ] += n.getY( i ); s[ 2 ] += n.getZ( i ); sums.set( k, s ); } );
	keys.forEach( ( k, i ) => { const s = sums.get( k ), l = Math.hypot( ...s ); way.set( l > 1e-6 ? s.map( x => x / l ) : [ n.getX( i ), n.getY( i ), n.getZ( i ) ], i * 3 ); } );
	return made.setAttribute( 'way', new BufferAttribute( way, 3 ) );

}

/** an ordinary three.js material as nodes */
export const surfaceOf = m => () => {

	const rough = m.roughnessMap && texture( m.roughnessMap ).toVar(), bare = m.metalness === 1 && m.roughness === 1 && ! m.map && ! m.metalnessMap && ! m.roughnessMap && m.color.getHex() === 0xffffff, metal = m.metalnessMap && ( m.metalnessMap === m.roughnessMap ? rough : texture( m.metalnessMap ).toVar() ), tint = vec3( m.color.r, m.color.g, m.color.b );
	const map = m.map && texture( m.map ).toVar(), paint = m.vertexColors ? tint.mul( vertexColor().rgb ) : tint;
	return { scan: true, prop: true, source: m, alpha: map ? map.a : float( 1 ), shade: m.aoMap && m.aoMap === m.roughnessMap ? rough.r.sub( 1 ).mul( m.aoMapIntensity ).add( 1 ) : null, color: map ? map.rgb.mul( paint ) : paint, rough: rough ? rough.g.mul( m.roughness ) : float( m.roughness ), metal: metal ? metal.b.mul( m.metalness ) : float( bare ? 0 : m.metalness ), // bare: what glTF fills in when a file has no material, and not meant as iron
		normal: m.normalMap ? cameraWorldMatrix.mul( vec4( normalMap( texture( m.normalMap ), vec2( m.normalScale.x, m.normalScale.y ) ), 0 ) ).xyz.toVar() : null };

};

// Everything else a maker can put into a material. three.js shades it, as it would without softseam (MeshPhysicalNodeMaterial, MIT); here it only goes under what lies on top
const KEPT = [ 'side', 'shadowSide', 'transparent', 'opacity', 'alphaTest', 'depthWrite', 'envMap', 'envMapIntensity', 'emissive', 'emissiveIntensity', 'aoMapIntensity' ];
const RICH = [ 'ior', 'specularIntensity', 'specularColor', 'clearcoat', 'clearcoatRoughness', 'clearcoatNormalScale', 'sheen', 'sheenColor', 'sheenRoughness', 'iridescence', 'iridescenceIOR', 'iridescenceThicknessMinimum', 'iridescenceThicknessMaximum',
	'anisotropy', 'anisotropyRotation', 'transmission', 'thickness', 'attenuationDistance', 'attenuationColor', 'dispersion' ];
const MAPS = [ 'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'transmissionMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap',
	'specularIntensityMap', 'specularColorMap', 'anisotropyMap', 'iridescenceMap', 'iridescenceThicknessMap', 'thicknessMap' ]; // the ones you would miss most come first

/** The maps there is room for: a shader may read 16 textures, and all of softseam together needs 11. */
export function mapsOf( m, room = 5 ) {

	const own = new Set(), left = []; if ( m.transmission > 0 ) room --; // what shines through is a texture as well
	for ( const key of MAPS ) if ( m[ key ] ) ( own.has( m[ key ] ) || own.size < room ? own.add( m[ key ] ) : left.push( key ) );
	return { kept: MAPS.filter( key => m[ key ] && ! left.includes( key ) ), left };

}

/** Gives the skin the rest of the prop's own material: glow, shade, varnish, cloth, glass. Live: change your material and it shows. bare: 1 where the prop itself is in sight, 0 under soil, moss or snow */
export function keep( skin, { source: m, alpha, shade }, bare ) {

	const { kept, left } = mapsOf( m ); if ( left.length ) console.warn( `softseam: ${ m.name || 'a prop' } has more textures than fit in a shader, left out: ${ left.join( ', ' ) }` );
	const mirror = key => Object.defineProperty( skin, key, { get: () => m[ key ], set: v => { m[ key ] = v; }, enumerable: true, configurable: true } );
	KEPT.forEach( mirror ); if ( m.isMeshPhysicalMaterial ) RICH.forEach( mirror );
	kept.filter( key => ! [ 'map', 'normalMap', 'roughnessMap', 'metalnessMap' ].includes( key ) ).forEach( mirror ); // those four are in the colours already
	skin.emissiveNode = materialEmissive.mul( bare );
	if ( kept.includes( 'aoMap' ) ) skin.aoNode = skin.aoNode.mul( mix( 1, shade ?? materialAO, bare ) );
	if ( m.transparent || m.alphaTest > 0 ) skin.opacityNode = mix( 1, materialOpacity.mul( alpha ), m.alphaTest > 0 ? 1 : bare ); // a hole stays a hole, but soil on glass is soil
	if ( m.side === DoubleSide ) skin.normalNode = skin.normalNode.mul( faceDirection );
	if ( m.clearcoat > 0 ) skin.clearcoatNode = materialClearcoat.mul( bare );
	if ( m.sheen > 0 ) skin.sheenNode = materialSheen.mul( bare );
	if ( m.iridescence > 0 ) skin.iridescenceNode = materialIridescence.mul( bare );
	if ( m.transmission > 0 ) skin.transmissionNode = materialTransmission.mul( bare );

}

/** What the place does to a prop, before anything lies on it. h: how high above the ground, in units; cavity: 1 in a groove; up: 1 on top; age: 0 new, 1 old; soil: the colour of the dirt here; wet: how damp the place is; clear: glass, where a film of dust is see-through */
export function weather( { color, rough, metal, P, h, cavity, up, age, soil, wet, clear, noise, unit } ) {

	const q = P.div( unit ), run = noise( vec3( q.x.mul( 6 ), q.y.mul( 0.7 ), q.z.mul( 6 ) ).mul( unit ), 0.3 ).w.toVar(), blot = noise( P, 0.14 ).w.toVar(), crumb = noise( P, 0.02 ).w.mul( 0.6 ).add( noise( P, 0.006 ).w.mul( 0.4 ) ).toVar(), old = age.mul( 1.6 ).add( 0.2 ).toVar();
	// damp: dark and a little glossy, in runs
	const damp = smoothstep( 0.46, 0.06, h.sub( run.mul( 0.13 ) ).sub( blot.mul( 0.06 ) ) ).mul( wet ).mul( old ).clamp( 0, 1 ).toVar();
	// iron: rust grows where it is damp or hollow
	const rust = metal.mul( smoothstep( 0.1, 0.75, damp.mul( 0.7 ).add( cavity.mul( 0.3 ) ).add( crumb.mul( 0.45 ) ).add( blot.mul( 0.4 ) ).add( age.sub( 0.5 ).mul( 0.5 ) ) ) ).toVar();
	color.assign( mix( color, mix( vec3( 0.19, 0.066, 0.024 ), vec3( 0.075, 0.03, 0.018 ), crumb.add( 0.5 ).clamp( 0, 1 ) ), rust.mul( 0.9 ) ) ); rough.assign( mix( rough, 0.92, rust ) );
	color.mulAssign( mix( vec3( 1 ), vec3( 0.46, 0.42, 0.34 ), damp.mul( 0.85 ) ) ); rough.subAssign( damp.mul( rust.oneMinus() ).mul( 0.22 ) );
	// old runs of rain on what stands upright
	color.mulAssign( smoothstep( 0.1, 0.6, run ).mul( up.abs().oneMinus() ).mul( age ).mul( wet ).mul( - 0.35 ).add( 1 ) );
	// dirt: thick at the foot and in grooves, a film above that, dust on top
	const packed = smoothstep( 0.42, 0.8, exp( h.div( - 0.085 ) ).mul( 0.95 ).add( cavity.mul( exp( h.div( - 0.35 ) ).mul( 0.5 ).add( 0.28 ) ) ).add( crumb.mul( 0.5 ) ).add( blot.mul( 0.25 ) ).add( age.sub( 0.5 ).mul( 0.3 ) ) ).toVar();
	const film = exp( h.div( - 0.2 ) ).mul( 0.7 ).add( up.max( 0 ).mul( 0.22 ) ).add( 0.03 ).mul( crumb.mul( 0.7 ).add( blot.mul( 0.5 ) ).add( 1 ) ).mul( old ).mul( clear ? 0.2 : 1 ).clamp( 0, 0.8 ).toVar(), dirt = packed.mul( 0.92 ).max( film ).toVar();
	color.assign( mix( color, soil.mul( crumb.mul( 0.5 ).add( 1 ) ).mul( damp.mul( - 0.35 ).add( 1 ) ), dirt ) ); rough.assign( mix( rough, 0.95, dirt.mul( damp.mul( - 0.3 ).add( 1 ) ) ) );
	return { dirt, metal: metal.mul( rust.oneMinus() ).mul( dirt.oneMinus() ) };

}
