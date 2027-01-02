// Small stones that lie where two pieces meet, and where a piece meets the ground. They are placed again when something moves.
import * as THREE from 'three/webgpu';
import { attribute, cameraWorldMatrix, mix, normalView, positionLocal, positionWorld, smoothstep, vec3, vec4 } from 'three/tsl';
import { cutStone, random } from './cut.js';

/** distance and slope in a baked grid, smooth between its cells, in the piece's own units */
function reader( { data, min, size }, n ) {

	const at = ( i, j, k ) => data[ ( i + n * ( j + n * k ) ) * 4 + 3 ];
	const d = ( x, y, z ) => {

		const u = [ x, y, z ].map( ( v, i ) => ( v - min[ i ] ) / size[ i ] * n - 0.5 ); if ( u.some( v => v < 0 || v >= n - 1 ) ) return 1e3;
		const [ i, j, k ] = u.map( Math.floor ), [ a, b, c ] = u.map( ( v, q ) => v - [ i, j, k ][ q ] ), l = ( p, q, t ) => p + ( q - p ) * t;
		return l( l( l( at( i, j, k ), at( i + 1, j, k ), a ), l( at( i, j + 1, k ), at( i + 1, j + 1, k ), a ), b ), l( l( at( i, j, k + 1 ), at( i + 1, j, k + 1 ), a ), l( at( i, j + 1, k + 1 ), at( i + 1, j + 1, k + 1 ), a ), b ), c );

	};
	return ( p, g ) => { const e = size[ 0 ] / n * 0.7, v = d( p.x, p.y, p.z ); g.set( d( p.x + e, p.y, p.z ) - d( p.x - e, p.y, p.z ), d( p.x, p.y + e, p.z ) - d( p.x, p.y - e, p.z ), d( p.x, p.y, p.z + e ) - d( p.x, p.y, p.z - e ) ).normalize(); return v; };

}

export function makePebbles( { count = 260, size = [ 0.006, 0.027 ], seed = 5, top = [ 0.1, 0.13, 0.03 ], color = null } = {}, { pieces, bricks, cells, unit, height, noise } ) {

	const rnd = random( seed ), planes = []; for ( let i = 0; i < 14; i ++ ) { const y = 1 - ( i + 0.5 ) / 7, r = Math.sqrt( 1 - y * y ), t = i * 2.39996, v = new THREE.Vector3( r * Math.cos( t ) + rnd( - 0.2, 0.2 ), y + rnd( - 0.2, 0.2 ), r * Math.sin( t ) + rnd( - 0.2, 0.2 ) ).normalize(); planes.push( [ v.x, v.y, v.z, rnd( 0.74, 0.98 ) ] ); } // spread all round, or it ends in points
	const geometry = cutStone( planes, 0.07, 5 ), look = new THREE.InstancedBufferAttribute( new Float32Array( count * 4 ), 4 ); geometry.setAttribute( 'pebble', look );
	const material = new THREE.MeshStandardNodeMaterial( { metalness: 0, roughness: 0.9 } ), mesh = new THREE.InstancedMesh( geometry, material, count ), own = attribute( 'pebble', 'vec4' );
	// w: 1 on the ground, whose height only the card knows
	material.positionNode = positionLocal.add( vec3( 0, height( positionLocal.xz ).mul( own.w ), 0 ) );
	const grain = noise( positionWorld, 0.02 ).w.mul( 0.22 ).add( noise( positionWorld, 0.006 ).w.mul( 0.2 ) ), up = cameraWorldMatrix.mul( vec4( normalView, 0 ) ).y;
	material.colorNode = mix( own.xyz.mul( grain.add( 1 ) ), vec3( ...top ), smoothstep( 0.6, 1.3, up.add( noise( positionWorld, 0.05 ).w.mul( 0.7 ) ) ).mul( 0.5 ) );
	mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0;

	const p = new THREE.Vector3(), a3 = p.clone(), ga = p.clone(), gb = p.clone(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = p.clone(), e3 = new THREE.Euler(), inv = new THREE.Quaternion();
	const reads = new Map(), read = ( piece, at, g ) => { // in the world

		const b = bricks[ piece.brick ]; if ( ! b ) return 1e3;
		if ( ! reads.has( b ) ) reads.set( b, reader( b, cells ) );
		inv.copy( piece.q ).invert(); const d = reads.get( b )( a3.copy( at ).sub( piece.at ).applyQuaternion( inv ).divideScalar( piece.scale ), g ); g.applyQuaternion( piece.q ); return d * piece.scale;

	};

	/** put them in the joints as they are now */
	function settle() {

		const r = random( seed ); let n = 0; const all = pieces.filter( a => a.brick >= 0 && a.tone && a.at );
		const put = ( x, y, z, radius, tone, ground ) => {

			const k = r( 0.55, 1.25 ), c = color ? color.map( v => v * k ) : tone.map( v => Math.exp( v ) * k ); look.setXYZW( n, c[ 0 ], c[ 1 ], c[ 2 ], ground );
			mesh.setMatrixAt( n ++, m.compose( p.set( x, y, z ), q.setFromEuler( e3.set( r( 0, 6 ), r( 0, 6 ), r( 0, 6 ) ) ), s3.set( radius * r( 0.9, 1.35 ), radius * r( 0.65, 1 ), radius * r( 0.8, 1.2 ) ) ) );

		};
		const radius = () => ( size[ 0 ] + ( size[ 1 ] - size[ 0 ] ) * r() ** 2.6 ) * unit, x = new THREE.Vector3();
		for ( const a of all ) for ( const b of [ ...a.links ].filter( v => v.id > a.id && v.tone ) ) { // two rocks: down into the crease

			const start = a.points.map( v => v.clone().multiplyScalar( a.scale ).applyQuaternion( a.q ).add( a.at ) ).filter( v => Math.abs( read( b, v, gb ) ) < 0.07 * unit && v.y > 0 );
			for ( let i = 0; i < 90 && start.length && n < count * 0.6; i ++ ) {

				const R = radius(), deep = R * 0.45; x.copy( start[ Math.floor( r() * start.length ) ] ).add( s3.set( r( - 1, 1 ), r( - 1, 1 ), r( - 1, 1 ) ).multiplyScalar( 0.04 * unit ) ); let da = 1, db = 1;
				for ( let k = 0; k < 14; k ++ ) { da = read( a, x, ga ) - deep; db = read( b, x, gb ) - deep; if ( da > 1 || db > 1 ) break; x.addScaledVector( ga, - 0.6 * da ).addScaledVector( gb, - 0.6 * db ); }
				if ( Math.abs( da ) + Math.abs( db ) > R * 0.5 || ga.y + gb.y < 0.35 ) continue; // it would fall out of a gap that faces down
				if ( all.some( c => c !== a && c !== b && read( c, x, s3 ) < deep * 0.5 ) ) continue;
				put( x.x, x.y, x.z, R, ( r() < 0.5 ? a : b ).tone, 0 );

			}

		}
		for ( const a of all ) for ( let i = 0; i < 130 && n < count; i ++ ) { // a rock and the ground: most of them right at its foot

			const R = radius(), off = R * 0.4 + 0.11 * unit * r() ** 4, t = r( 0, Math.PI * 2 ); x.set( Math.cos( t ), 0, Math.sin( t ) ).multiplyScalar( a.ball * a.scale * 0.8 ).add( s3.set( a.at.x, 0.01 * unit, a.at.z ) ); let d = 1;
			for ( let k = 0; k < 24; k ++ ) { d = read( a, x, ga ); if ( d > 1 ) { x.lerp( s3.set( a.at.x, x.y, a.at.z ), 0.12 ); continue; } const flat = Math.hypot( ga.x, ga.z ); if ( flat < 0.1 ) break; x.x -= ga.x / flat * ( d - off ) * 0.8; x.z -= ga.z / flat * ( d - off ) * 0.8; }
			if ( Math.abs( d - off ) > R || all.some( c => c !== a && read( c, x, s3 ) < R * 0.3 ) || noiseAt( x.x, x.z ) < r() ) continue;
			put( x.x, R * 0.22, x.z, R, a.tone, 1 );

		}
		mesh.count = n; mesh.instanceMatrix.needsUpdate = look.needsUpdate = true;

	}
	const noiseAt = ( x, z ) => 0.5 + 0.5 * Math.sin( x * 9 / unit + 1.7 * Math.sin( z * 7 / unit ) ) * Math.cos( z * 11 / unit + 0.6 ); // they lie in drifts
	return { mesh, settle };

}
