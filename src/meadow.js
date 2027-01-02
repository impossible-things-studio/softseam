import * as THREE from 'three/webgpu';
import { random } from './cut.js';
import {
	abs, cameraViewMatrix, cos, float, Fn, fract, If, instanceIndex, ivec2, mix, normalize, positionLocal, sin, smoothstep,
	texture, textureLoad, textureStore, time, uint, uniform, uvec2, varyingProperty, vec2, vec3, vec4
} from 'three/tsl';

// Both the grass blades and the colour of the ground depend on this function.
// Soil collects along the rock. Its raised outer edge is a sheltered seed bed.
function habitat( { P, n, noise, pressed, distance, unit }, growth ) {

	const patch = noise( P, 0.33 ).w, clump = noise( P, 0.074 ).w;
	const shelter = smoothstep( 0, 0.085 * unit, distance ).mul( smoothstep( 0.1 * unit, 0.36 * unit, distance ).oneMinus() );
	const vigour = patch.mul( 0.52 ).add( clump.mul( 0.21 ) ).add( shelter.mul( 0.23 ) ).add( growth ).sub( 0.24 );
	return smoothstep( 0.04, 0.57, vigour ).mul( smoothstep( 0, 0.23, growth ) ).mul( smoothstep( 0.24, 0.64, n.y ) ).mul( pressed.oneMinus() );

}

function project( map, point, normal ) {

	const a = abs( normal ).pow( 4 ).toVar(), w = a.div( a.x.add( a.y ).add( a.z ).max( 1e-6 ) ).toVar();
	return map.sample( point.zy ).mul( w.x ).add( map.sample( point.xz ).mul( w.y ) ).add( map.sample( point.xy ).mul( w.z ) );

}

/** A ground look with optional repeating sRGB textures and a shared density function. */
export function meadow( { grassMap, soilMap, tile = 0.65, soilGain = 1, growth = uniform( 0.64 ) } = {} ) {

	const scale = uniform( tile );
	const grass = grassMap && texture( grassMap ), soil = soilMap && texture( soilMap );
	const density = at => habitat( at, growth );
	const look = at => {

		const { P, n, unit, noise } = at, pressed = at.pressed ?? float( 0 );
		const d = density( { ...at, pressed } ).toVar(), point = P.div( scale.mul( unit ) ).toVar();
		const clump = noise( P, 0.046 ).toVar(), grain = noise( P, 0.008 ).toVar(), cloud = noise( P, 0.27 ).toVar();
		const tuft = smoothstep( 0.29, 0.59, d.add( grain.w.mul( 0.35 ) ).add( clump.w.mul( 0.16 ) ) ).toVar();
		const hue = cloud.w.mul( 0.52 ).add( clump.w.mul( 0.25 ) ).add( 0.44 ).clamp( 0, 1 );
		const layer = ( map, base ) => {

			if ( ! map ) return base;
			const t = project( map, point, n ).toVar();
			return mix( base, t.rgb, t.a );

		};
		const leaf = layer( grass, mix( vec3( 0.034, 0.069, 0.015 ), vec3( 0.21, 0.29, 0.061 ), hue ) );
		const dirt = layer( soil, mix( vec3( 0.055, 0.027, 0.015 ), vec3( 0.27, 0.16, 0.072 ), hue ) ).mul( soilGain );
		const surface = mix( dirt, leaf, tuft ).mul( grain.w.mul( 0.47 ).add( clump.w.mul( 0.22 ) ).add( 1 ) );
		return {
			color: surface.mul( pressed.mul( - 0.34 ).add( 1 ) ),
			rough: tuft.mul( 0.09 ).add( 0.84 ).sub( pressed.mul( 0.26 ) ),
			high: tuft.mul( 0.25 ).add( grain.w.mul( 0.24 ) ).add( clump.w.mul( 0.32 ) ).add( 0.4 ).clamp( 0, 1 ),
			bump: grain.xyz.mul( tuft.mul( 0.15 ).add( 0.26 ) ).add( clump.xyz.mul( 0.21 ) ).mul( pressed.mul( - 0.6 ).add( 1 ) ),
		};

	};
	return Object.assign( look, { density, growth, grass, soil, scale } );

}

// Fixed samples in mesh space. Stochastic rounding gives large and tiny
// triangles the same expected number of seeds per square metre.
function ledgeSeeds( pieces, N, size ) {

	const rnd = random( 825 ), seeds = [], a = new THREE.Vector3(), b = a.clone(), c = a.clone(), n = a.clone();
	// Bound the extra GPU work even for meshes much larger than the patch.
	const areas = [];
	let total = 0;
	for ( const piece of pieces ) {

		const g = piece.mesh.geometry, pos = g.attributes.position, count = g.index?.count ?? pos.count;
		const read = ( p, i ) => p.fromBufferAttribute( pos, g.index ? g.index.getX( i ) : i );
		const tri = new Float32Array( count / 3 );
		for ( let i = 0; i < count; i += 3 ) {

			read( a, i ); read( b, i + 1 ).sub( a ); read( c, i + 2 ).sub( a );
			tri[ i / 3 ] = n.crossVectors( b, c ).length() * 0.5 * piece.mesh.scale.x ** 2;
			total += tri[ i / 3 ];

		}
		areas.push( tri );

	}
	const density = Math.min( ( N / size ) ** 2 * 0.73, N * N / Math.max( total, 1e-6 ) );
	for ( const piece of pieces ) {

		const g = piece.mesh.geometry, pos = g.attributes.position, count = g.index?.count ?? pos.count;
		const read = ( p, i ) => p.fromBufferAttribute( pos, g.index ? g.index.getX( i ) : i );
		for ( let i = 0; i < count; i += 3 ) {

			read( a, i ); read( b, i + 1 ).sub( a ); read( c, i + 2 ).sub( a );
			n.crossVectors( b, c );
			const samples = Math.floor( areas[ piece.id ][ i / 3 ] * density + rnd() );
			if ( ! samples ) continue;
			n.normalize();
			for ( let j = 0; j < samples; j ++ ) {

				const u = Math.sqrt( rnd() ), v = rnd();
				const p = a.clone().addScaledVector( b, u * v ).addScaledVector( c, u * ( 1 - v ) );
				seeds.push( p.x, p.y, p.z, piece.id, n.x, n.y, n.z, 0 );

			}

		}

	}
	const rows = Math.max( 1, Math.ceil( seeds.length / ( N * 8 ) ) );
	const data = new Float32Array( rows * N * 8 ); data.set( seeds );
	const map = new THREE.DataTexture( data, N * 2, rows, THREE.RGBAFormat, THREE.FloatType );
	map.needsUpdate = true;
	return { map, count: seeds.length / 8, rows };

}

/** A jittered grid of root samples, one invocation per tuft. No CPU raycasts.
 * The live vertex shader only reads one texel and bends the blades. */
export function makeGrass( { renderer, resolution: N = 224, ledges = true }, { size, unit, look, wind, sample, rockSample, pieces } ) {

	if ( ! look.density ) throw new Error( 'softseam: grass needs a meadow ground look' );
	if ( ! Number.isInteger( N ) || N < 8 || N > 1024 ) throw new RangeError( 'softseam: invalid grass resolution' );
	const seeds = ledgeSeeds( ledges ? pieces : [], N, size ), count = N * N + seeds.count;
	const roots = new THREE.StorageTexture( N, N + seeds.rows );
	roots.type = THREE.HalfFloatType;
	const pixel = () => uvec2( instanceIndex.mod( uint( N ) ), instanceIndex.div( uint( N ) ) );
	const random = x => fract( sin( x ).mul( 13713.75 ) );
	const floor = () => {

		const jitter = vec2( random( float( instanceIndex ).mul( 13.751 ) ), random( float( instanceIndex ).mul( 3.179 ).add( 2 ) ) );
		const xz = vec2( pixel() ).add( jitter ).mul( size / N ).sub( size / 2 ).toVar();
		const at = sample( xz );
		const margin = smoothstep( 0, unit * 0.036, at.distance );
		const edge = smoothstep( size * 0.39, size * 0.5, abs( xz.x ).max( abs( xz.y ) ) ).oneMinus();
		const density = look.density( at ).mul( margin ).mul( edge );
		textureStore( roots, pixel(), vec4( xz.x, at.P.y, xz.y, density ) );

	};

	const plant = Fn( () => {

		If( instanceIndex.lessThan( uint( N * N ) ), floor ).Else( () => {

			const coord = ivec2( pixel() ).sub( ivec2( 0, N ) ).mul( ivec2( 2, 1 ) );
			const seed = textureLoad( seeds.map, coord ).toVar(), normal = textureLoad( seeds.map, coord.add( ivec2( 1, 0 ) ) ).xyz;
			const at = rockSample( seed.w, seed.xyz, normal );
			const d = look.density( at ).mul( at.cover ).mul( 0.71 );
			textureStore( roots, pixel(), vec4( at.P, d ) );

		} );

	} )().compute( count );

	const geo = new THREE.InstancedBufferGeometry(), positions = [], indices = [];
	for ( let i = 0; i < 5; i ++ ) {

		const j = positions.length / 3;
		positions.push( - 1, 0, i, 1, 0, i, - 0.62, 0.57, i, 0.62, 0.57, i, 0, 1, i );
		indices.push( j, j + 1, j + 2, j + 2, j + 1, j + 3, j + 2, j + 3, j + 4 );

	}
	geo.setAttribute( 'position', new THREE.Float32BufferAttribute( positions, 3 ) );
	geo.setIndex( indices ); geo.instanceCount = count;
	const material = new THREE.MeshStandardNodeMaterial( { side: THREE.DoubleSide, roughness: 0.89 } );
	const tint = varyingProperty( 'vec3', 'bladeColor' );
	material.positionNode = Fn( () => {

		const root = textureLoad( roots, pixel() ).toVar(), d = root.w, t = positionLocal.y;
		const seed = random( float( instanceIndex ).mul( 5.247 ) ).toVar(), i = positionLocal.z;
		const angle = seed.mul( 6.28 ).add( i.mul( 2.4 ) ).toVar(), dir = vec2( sin( angle ), cos( angle ) ).toVar();
		const height = random( angle.mul( 32.7 ) ).mul( 0.047 ).add( 0.039 ).mul( d ).mul( unit ).toVar();
		const gust = sin( root.x.mul( 6 / unit ).add( root.z.mul( 3 / unit ) ).sub( time.mul( 1.9 ) ) );
		const bend = dir.mul( 0.42 ).add( wind.mul( gust.mul( 0.17 ).add( 0.16 ) ) ).mul( t.mul( t ) ).mul( height );
		const cross = vec2( dir.y, dir.x.negate() ).mul( positionLocal.x ).mul( 0.0034 * unit ).mul( d );
		const offset = cross.add( bend ).add( dir.mul( 0.005 * unit ).mul( d ) );
		const gold = smoothstep( 0.81, 0.99, seed );
		let leaf = vec3( 0.26, 0.44, 0.066 );
		if ( look.grass ) {

			const t = look.grass.sample( root.xz.div( look.scale.mul( unit ) ) ).level( 2 ).toVar();
			leaf = mix( leaf, t.rgb.mul( 2.1 ).add( vec3( 0.045, 0.07, 0.006 ) ), t.a );

		}
		const tip = mix( leaf, vec3( 0.84, 0.63, 0.16 ), gold );
		tint.assign( mix( vec3( 0.023, 0.052, 0.006 ), tip, t.mul( t ).mul( 0.85 ).add( t.mul( 0.15 ) ) ).mul( seed.mul( 0.53 ).add( 0.72 ) ) );
		return root.xyz.add( vec3( offset.x, height.mul( t ).sub( 0.006 * unit ), offset.y ) );

	} )();
	material.colorNode = tint;
	material.normalNode = normalize( cameraViewMatrix.mul( vec4( 0, 1, 0, 0 ) ).xyz );
	const mesh = new THREE.Mesh( geo, material );
	mesh.frustumCulled = false; mesh.receiveShadow = true;
	return { mesh, roots, growth: look.growth, update: () => renderer.compute( plant ),
		dispose() { geo.dispose(); material.dispose(); roots.dispose(); seeds.map.dispose(); plant.dispose(); } };

}
