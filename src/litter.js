// Dead leaves, twigs and small plants that get caught at the foot of whatever stands there. They are laid again when something moves; the things themselves are never touched.
// The method is that of GroundsJS by Max Liebscher (Apache-2.0, src/litter: curl an outline along an arc so the blade keeps its length, let pieces travel until something stops them,
// keep more in the shelter and in patches). Written anew for this: no code taken. Ours: the thing's own distance field stops them, so it works for any shape and needs no list of corners.
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, abs, cos, cross, dot, float, fract, instanceIndex, instancedArray, mix, normalLocal, normalize, positionLocal, sin, smoothstep, uv, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { random } from './cut.js';

const wide = ( kind, t ) => 0.3 * Math.sin( Math.PI * t ** 0.85 ) ** 0.75 * ( kind === 'oak' ? 1 - 0.45 * ( 0.5 + 0.5 * Math.cos( t * 28 ) ) ** 1.5 : 1 );

/** one leaf, 1 long, lying on y = 0: curl 0 flat, 1 rolled up. into: lists to add to, tip: where the stem starts, which way and how steep it stands */
export function leaf( kind, curl, into = { at: [], uv: [], index: [] }, { turn = 0, rise = 0, size = 1 } = {} ) {

	const base = into.at.length / 3, rows = kind === 'oak' ? 18 : 10, c = Math.cos( turn ), s = Math.sin( turn );
	const put = ( x, y, z, u, v ) => { const along = x * Math.cos( rise * ( 1 - 0.5 * x ) ), up = y + x * Math.sin( rise * ( 1 - 0.5 * x ) ); into.at.push( ( along * c - z * s ) * size, up * size, ( along * s + z * c ) * size ); into.uv.push( u, v ); };
	for ( let i = 0; i <= rows; i ++ ) for ( let j = - 2; j <= 2; j ++ ) {

		const t = i / rows, side = j / 2, w = Math.max( wide( kind, t ), 0.004 ), roll = ( 0.35 + curl * ( j < 0 ? 2 : 1.1 ) ) * Math.abs( side ) + 1e-4;
		put( t, 0.02 + 0.16 * curl * t * t + w * Math.abs( side ) * ( 1 - Math.cos( roll ) ) / roll + 0.012 * Math.sin( t * 19 + j ), w * side * Math.sin( roll ) / roll + 0.03 * curl * Math.sin( t * 5 ), t, side * w );
		if ( i && j > - 2 ) { const k = base + i * 5 + j + 2; into.index.push( k - 6, k - 5, k, k - 6, k, k - 1 ); }

	}
	const stem = into.at.length / 3; for ( const [ x, z ] of [ [ 0.02, 0.012 ], [ 0.02, - 0.012 ], [ - 0.24, 0.01 ], [ - 0.24, - 0.01 ] ] ) put( x, 0.02, z, 0, 0 );
	into.index.push( stem, stem + 1, stem + 2, stem + 2, stem + 1, stem + 3 );
	return into;

}

function twig( seed ) {

	const into = { at: [], uv: [], index: [] }, r = random( seed );
	const stick = ( from, turn, length, thick ) => {

		const p = [ ...from ], N = 5; let way = turn;
		for ( let i = 0; i <= N; i ++ ) {

			const base = into.at.length / 3, w = thick * ( 1 - 0.65 * i / N );
			for ( let k = 0; k < 5; k ++ ) { const a = k * Math.PI * 0.4, o = Math.cos( a ) * w; into.at.push( p[ 0 ] - Math.sin( way ) * o, p[ 1 ] + w + Math.sin( a ) * w, p[ 2 ] + Math.cos( way ) * o ); into.uv.push( i / N, k / 5 ); if ( i ) { const n = ( k + 1 ) % 5; into.index.push( base - 5 + k, base + k, base - 5 + n, base - 5 + n, base + k, base + n ); } }
			if ( i === 2 && length > 0.6 ) stick( p, way + ( r() < 0.5 ? 0.7 : - 0.7 ), 0.4, thick * 0.6 );
			way += r( - 0.3, 0.3 ); p[ 0 ] += Math.cos( way ) * length / N; p[ 2 ] += Math.sin( way ) * length / N; p[ 1 ] += r( - 0.01, 0.02 );

		}

	};
	stick( [ - 0.5, 0, 0 ], 0, 1, 0.03 ); return into;

}

const plant = () => { const into = { at: [], uv: [], index: [] }; for ( let i = 0; i < 7; i ++ ) leaf( 'beech', 0.25, into, { turn: i * 2.4, rise: 0.5 + i * 0.12, size: 1 - i * 0.07 } ); return into; };

const DEAD = [ [ 0.2, 0.092, 0.034 ], [ 0.3, 0.155, 0.058 ], [ 0.125, 0.062, 0.03 ], [ 0.35, 0.225, 0.105 ], [ 0.22, 0.15, 0.085 ] ];

export function makeLitter( { renderer, count = 1400, size = [ 0.034, 0.066 ], reach = 0.3, twigs = 0.16, plants = 0.1, seed = 11, colors = DEAD, wood = [ 0.2, 0.145, 0.095 ], green = [ 0.085, 0.17, 0.026 ] } = {}, { pieces, sample, noise, unit, wind } ) {

	if ( ! renderer ) throw new Error( 'softseam: litter needs { renderer }' );
	const rnd = random( seed ), dice = new Float32Array( count * 4 ).map( () => rnd() ), from = new Float32Array( count * 4 );
	const chance = instancedArray( dice, 'vec4' ), start = instancedArray( from, 'vec4' ), lie = instancedArray( count * 2, 'vec4' );

	// from well outside towards a low point of the thing, until it is as near as this one comes
	const lay = Fn( () => {

		const d = chance.element( instanceIndex ).toVar(), s = start.element( instanceIndex ).toVar(), way = normalize( s.zw.sub( s.xy ) ).toVar(), at = s.xy.toVar(), gap = float( 1 ).toVar();
		const stop = d.x.pow( 2.6 ).mul( reach ).add( 0.012 ).mul( unit ).toVar();
		Loop( 20, () => { gap.assign( sample( at ).distance.sub( stop ) ); at.addAssign( way.mul( gap.clamp( - 0.05 * unit, 0.15 * unit ) ) ); } );
		const end = sample( at ), P = end.P.toVar(), n = end.n.toVar(), lee = dot( way.negate(), wind ), patch = noise( vec3( at.x, 0, at.y ), 0.2 ).w;
		const keep = smoothstep( - 0.9, 0.9, lee ).mul( 0.45 ).add( 0.5 ).add( patch.mul( 0.9 ) );
		const there = abs( gap ).lessThan( 0.015 * unit ).and( fract( d.y.mul( 7.31 ) ).lessThan( keep ) ).and( n.y.greaterThan( 0.45 ) );
		const tilt = vec3( d.z.sub( 0.5 ), 0, d.w.sub( 0.5 ) ).mul( 0.7 ), close = smoothstep( 0.07 * unit, 0, stop ).toVar();
		n.addAssign( vec3( way.x, 0, way.y ).mul( close.mul( d.z.add( 0.3 ) ).mul( - 1.1 ) ) ); P.y.addAssign( close.mul( d.z ).mul( 0.05 * unit ) ); // the nearest lean against it
		lie.element( instanceIndex.mul( 2 ) ).assign( vec4( P, there.select( 1, 0 ) ) );
		lie.element( instanceIndex.mul( 2 ).add( 1 ) ).assign( vec4( normalize( n.add( tilt ) ), smoothstep( 0.1 * unit, 0, stop ) ) );

	} )().compute( count );

	const mesh = new THREE.Group(), many = [ Math.round( count * twigs ), Math.round( count * plants * 0.5 ) ], left = Math.floor( ( count - many[ 0 ] - many[ 1 ] ) / 4 );
	const kinds = [ [ leaf( 'oak', 0.15 ), left, 1 ], [ leaf( 'oak', 0.8 ), left, 1 ], [ leaf( 'beech', 0.35 ), left, 0.8 ], [ leaf( 'beech', 1 ), left, 0.8 ], [ twig( 3 ), many[ 0 ], 2.6, 'twig' ], [ plant(), many[ 1 ], 1.1, 'plant' ] ]; let first = 0;
	for ( const [ shape, n, big, what ] of kinds ) {

		const geometry = new THREE.InstancedBufferGeometry(); geometry.setAttribute( 'position', new THREE.Float32BufferAttribute( shape.at, 3 ) ); geometry.setAttribute( 'uv', new THREE.Float32BufferAttribute( shape.uv, 2 ) ); geometry.setIndex( shape.index ); geometry.computeVertexNormals(); geometry.instanceCount = n;
		const material = new THREE.MeshStandardNodeMaterial( { side: THREE.DoubleSide, roughness: what === 'plant' ? 0.6 : 0.82 } ), tint = varyingProperty( 'vec3', 'litterColor' ), base = first; first += n;
		material.positionNode = Fn( () => {

			const i = instanceIndex.add( base ), d = chance.element( i ).toVar(), a = lie.element( i.mul( 2 ) ).toVar(), b = lie.element( i.mul( 2 ).add( 1 ) ).toVar(), turn = d.y.mul( 6.2832 );
			const up = what === 'plant' ? normalize( mix( vec3( 0, 1, 0 ), b.xyz, 0.3 ) ).toVar() : b.xyz, side = normalize( cross( vec3( cos( turn ), 0, sin( turn ) ), up ) ).toVar(), ahead = cross( up, side ).toVar();
			const long = mix( size[ 0 ], size[ 1 ], d.w ).mul( big * unit ).mul( a.w ), spin = v => ahead.mul( v.x ).add( up.mul( v.y ) ).add( side.mul( v.z ) );
			const pick = colors.reduce( ( c, v, k ) => mix( c, vec3( ...v ), fract( d.z.mul( 5.7 ) ).greaterThan( k / colors.length ).select( 1, 0 ) ), vec3( ...colors[ 0 ] ) );
			tint.assign( ( what === 'twig' ? vec3( ...wood ) : what === 'plant' ? vec3( ...green ) : pick ).mul( d.w.mul( 0.5 ).add( 0.7 ) ) );
			normalLocal.assign( spin( normalLocal ) );
			return a.xyz.add( spin( positionLocal ).mul( long ) ).add( up.mul( what ? 0 : b.w.mul( d.z ).mul( 0.022 * unit ).add( 0.002 * unit ) ) ); // the last ones to come lie on the others

		} )();
		const at = uv(), rib = smoothstep( 0.014, 0.004, abs( at.y ) ).max( smoothstep( 0.14, 0.04, abs( fract( at.x.sub( abs( at.y ).mul( 0.8 ) ).mul( 7 ) ).sub( 0.5 ) ) ).mul( 0.5 ) );
		material.colorNode = what === 'twig' ? tint.mul( sin( at.x.mul( 60 ).add( at.y.mul( 20 ) ) ).mul( 0.12 ).add( 1 ) ) : tint.mul( rib.mul( 0.45 ).add( 0.85 ) ).mul( smoothstep( 0.32, 0.1, abs( at.y ) ).mul( 0.25 ).add( 0.8 ) );
		const m = new THREE.Mesh( geometry, material ); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; mesh.add( m );

	}

	const p = new THREE.Vector3(), lows = new Map();
	/** lay them round the things as they stand now */
	function settle() {

		const all = pieces.filter( a => a.at ); if ( ! all.length ) return;
		const r = random( seed + 1 ), girth = all.map( a => a.ball * a.scale ), sum = girth.reduce( ( a, b ) => a + b, 0 ); lows.clear();
		for ( let i = 0; i < count; i ++ ) {

			let pick = r() * sum, k = 0; while ( k < all.length - 1 && ( pick -= girth[ k ] ) > 0 ) k ++;
			const a = all[ k ]; if ( ! lows.has( a ) ) { const w = a.points.map( v => p.copy( v ).multiplyScalar( a.scale ).applyQuaternion( a.q ).add( a.at ).toArray() ).sort( ( u, v ) => u[ 1 ] - v[ 1 ] ); lows.set( a, w.slice( 0, Math.max( 1, Math.ceil( w.length * 0.3 ) ) ) ); }
			const low = lows.get( a ), to = low[ Math.floor( r() * low.length ) ], t = r() * Math.PI * 2, far = girth[ k ] + ( reach + 0.1 ) * unit;
			from.set( [ to[ 0 ] + Math.cos( t ) * far, to[ 2 ] + Math.sin( t ) * far, to[ 0 ], to[ 2 ] ], i * 4 );

		}
		start.value.array.set( from ); start.value.needsUpdate = true; renderer.compute( lay );

	}
	return { mesh, settle };

}
