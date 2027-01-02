import * as THREE from 'three/webgpu';
import { cameraPosition, dot, mix, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { random, randomStone } from '../src/cut.js';

// Two cairns framing the route through the pass. The left stack deliberately
// puts more than eight pieces above the same patch of ground.
export function cairns( put ) {

	const rand = random( 911 );
	put( randomStone( 70, [ 0.23, 0.21, 0.22 ] ), 'stone', [ 0.12, 0.122, - 1.28 ] );
	const tower = ( x, z, scale, count ) => {

		let y = - 0.12;
		for ( let i = 0; i < count; i ++ ) {

			const r = scale * ( 1 - i / ( count + 1.9 ) ), h = r * rand( 0.26, 0.4 );
			const stone = randomStone( 40 + i, [ r, h, r * rand( 0.7, 0.95 ) ] );
			stone.computeBoundingBox();
			const box = stone.boundingBox;
			y -= box.min.y;
			put( stone, 'stone', [ x + rand( - 0.09, 0.09 ) * r, y, z ], [ 0, rand( - 1.2, 1.2 ), rand( - 0.06, 0.06 ) ] );
			y += box.max.y - 0.32 * h;

		}

	};
	tower( - 0.79, - 0.14, 0.44, 10 );
	tower( 0.96, - 0.62, 0.4, 6 );
	const stones = [
		[ - 1.45, 0.21, - 0.62, 0.57 ], [ - 1.32, 0.06, 0.17, 0.32 ], [ - 0.66, 0.046, 0.36, 0.19 ],
		[ 1.48, 0.11, - 0.47, 0.48 ], [ 1.19, 0.08, - 0.02, 0.28 ], [ 0.67, 0.03, - 0.35, 0.17 ],
	];
	stones.forEach( ( [ x, y, z, r ], i ) => put( randomStone( 81 + i, [ r, r * 0.86, r * 0.77 ] ), 'stone', [ x, y, z ] ) );
	const chips = [ 21, 22, 23, 24 ].map( seed => randomStone( seed, [ 0.09, 0.075, 0.08 ], 16 ) );
	for ( let i = 0; i < 23; i ++ ) {

		const side = i % 2 ? 1 : - 1;
		put( chips[ i % 4 ], 'stone', [ side * rand( 0.62, 1.47 ), 0.034, rand( - 0.31, 0.86 ) ], [ 0, i, 0 ], rand( 0.6, 1.4 ) );

	}

}

export function dawn( sky ) {

	const dir = positionWorld.sub( cameraPosition ).normalize(), alignment = dot( dir, vec3( 0.251, 0.084, - 0.963 ).normalize() ).max( 0 );
	const gradient = mix( vec3( 1.33, 0.81, 0.56 ), vec3( 0.17, 0.34, 0.62 ), smoothstep( 0.005, 0.21, dir.y ) );
	sky.material.colorNode = gradient.add( vec3( 1, 0.64, 0.27 ).mul( alignment.pow( 18 ).mul( 0.8 ).add( alignment.pow( 380 ).mul( 1.3 ) ).add( smoothstep( 0.99977, 0.99984, alignment ).mul( 9 ) ) ) );

}

// Fractured ridgelines, with snow catching the first light on the summit facets.
function ridge( scene, radius, seed, shade ) {

	const rand = random( seed ), segments = 512, rows = 14;
	const g = new THREE.PlaneGeometry( 1, 1, segments, rows ), p = g.attributes.position;
	const profile = a => 0.15 + 0.071 * Math.cos( 6 * a + seed ) + 0.034 * Math.sin( 17 * a )
		+ 0.021 * Math.cos( 33 * a + seed ) + 0.015 * Math.sin( 67 * a );
	for ( let j = 0; j <= rows; j ++ ) for ( let i = 0; i <= segments; i ++ ) {

		const t = j / rows, a = i / segments * Math.PI * 2;
		const dip = Math.exp( - 22 * ( Math.sin( a ) - 0.29 ) ** 2 );
		const h = profile( a ) * ( 1 - dip * 0.87 ) * ( radius / 26 ) + rand( - 0.009, 0.009 );
		const d = radius * ( 1 - t * 0.29 + rand( - 0.024, 0.024 ) + 0.025 * Math.sin( 39 * a ) );
		p.setXYZ( j * ( segments + 1 ) + i, Math.sin( a ) * d, radius * ( h * ( 1 - t ) - 0.08 * t ), - Math.cos( a ) * d );

	}

	const lit = new THREE.Color( 0xffdaba ), mist = new THREE.Color( 0xf6d4c9 );
	const flat = g.toNonIndexed(), colors = [], color = new THREE.Color(), n = new THREE.Vector3();
	flat.computeVertexNormals();
	for ( let i = 0; i < flat.attributes.position.count; i += 3 ) {

		n.fromBufferAttribute( flat.attributes.normal, i );
		const y = flat.attributes.position.getY( i ) / radius;
		color.setHex( shade ).lerp( lit, THREE.MathUtils.clamp( y * 4 + Math.abs( n.y ) * 0.7 + n.x * 0.24 - 0.38, 0, 1 ) );
		color.lerp( mist, 0.22 + 0.7 * ( 1 - THREE.MathUtils.smoothstep( y, 0.025, 0.21 ) ) );
		for ( let k = 0; k < 3; k ++ ) colors.push( color.r, color.g, color.b );

	}
	flat.setAttribute( 'color', new THREE.Float32BufferAttribute( colors, 3 ) );
	scene.add( new THREE.Mesh( flat, new THREE.MeshBasicMaterial( { vertexColors: true, side: THREE.DoubleSide, fog: false } ) ) );

}

function spruce( rand ) {

	const vertices = [], colors = [];
	const triangle = ( a, b, c, tint, v ) => {

		vertices.push( ...a, ...b, ...c );
		const col = new THREE.Color( tint ).multiplyScalar( v );
		for ( let i = 0; i < 3; i ++ ) colors.push( col.r, col.g, col.b );

	};
	for ( let j = 0; j < 15; j ++ ) {

		const y = 0.12 + 0.058 * j, r = ( 1.12 - y ) * 0.155;
		const tip = [ 0, y + r + 0.065, 0 ], rim = [];
		for ( let k = 0; k < 26; k ++ ) {

			const a = j * 0.35 + k * Math.PI / 13, d = r * ( k % 2 ? rand( 0.72, 1.24 ) : rand( 0.42, 0.8 ) );
			rim.push( [ d * Math.cos( a ), y + rand( - 0.023, 0.026 ) - d * 0.22, d * Math.sin( a ) ] );

		}
		rim.forEach( ( p, i ) => {

			const b = rim[ ( i + 1 ) % rim.length ];
			triangle( p, b, tip, 0x193644, rand( 0.68, 1.25 ) );
			triangle( p, b, [ 0, y - 0.04, 0 ], 0x102437, 0.85 );
			const snowy = v => [ v[ 0 ] * 0.78, v[ 1 ] + r * 0.61 + 0.021, v[ 2 ] * 0.78 ];
			if ( rand() > 0.24 ) triangle( snowy( p ), snowy( b ), tip, 0xa5bdd5, rand( 0.55, 1.02 ) );

		} );

	}
	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( vertices, 3 ) );
	g.setAttribute( 'color', new THREE.Float32BufferAttribute( colors, 3 ) );
	g.computeVertexNormals();
	return g;

}

export function valley( scene ) {

	ridge( scene, 21, 6, 0xa494aa );
	ridge( scene, 13, 2, 0x737996 );
	const rand = random( 501 ), trees = new THREE.InstancedMesh( spruce( rand ), new THREE.MeshStandardMaterial( { vertexColors: true, side: THREE.DoubleSide } ), 330 );
	const tree = new THREE.Object3D();
	for ( let i = 0; i < trees.count; i ++ ) {

		const a = rand( 0, 2 * Math.PI ), r = rand( 3.4, 8.1 ), x = r * Math.sin( a ), z = - r * Math.cos( a );
		const height = rand( 0.55, 1.9 ) * ( 1 - 0.71 * Math.exp( - 2 * ( x - 1.6 ) ** 2 ) );
		tree.position.set( x, - 0.13, z );
		tree.scale.setScalar( height );
		tree.rotation.y = a;
		tree.updateMatrix();
		trees.setMatrixAt( i, tree.matrix );

	}
	scene.add( trees );

}
