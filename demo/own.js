// A visitor's own .glb. The file is read in the page and never leaves the computer.
// The loaders are set up the way three-gltf-viewer by Don McCurdy does it (MIT).
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const LIBS = 'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/', SIDE = 0.7, PARTS = 12, TRIANGLES = 500000;
let loader = null;

/** what went wrong, in words for the visitor */
export class Refused extends Error { refused = true; }

/** plain numbers in the object's own space, in the pose the file opens with */
function flat( mesh ) {

	const from = mesh.geometry, g = new THREE.BufferGeometry(), v = new THREE.Vector3(), count = from.getAttribute( 'position' ).count, at = new Float32Array( count * 3 );
	for ( let i = 0; i < count; i ++ ) mesh.getVertexPosition( i, v ).toArray( at, i * 3 );
	g.setAttribute( 'position', new THREE.BufferAttribute( at, 3 ) );
	for ( const key of [ 'normal', 'uv', 'uv1', 'color' ] ) {

		const a = from.getAttribute( key ); if ( ! a || key === 'normal' && mesh.isSkinnedMesh ) continue;
		const out = new Float32Array( count * a.itemSize ); for ( let i = 0; i < count; i ++ ) for ( let c = 0; c < a.itemSize; c ++ ) out[ i * a.itemSize + c ] = a.getComponent( i, c );
		g.setAttribute( key, new THREE.BufferAttribute( out, a.itemSize ) );

	}
	const index = from.index ? Array.from( from.index.array ) : Array.from( { length: count }, ( _, i ) => i );
	if ( mesh.matrixWorld.determinant() < 0 ) for ( let i = 0; i < index.length; i += 3 ) [ index[ i ], index[ i + 1 ] ] = [ index[ i + 1 ], index[ i ] ]; // mirrored: turn the faces back out
	g.setIndex( index );
	if ( ! g.getAttribute( 'normal' ) ) g.computeVertexNormals();
	return g.applyMatrix4( mesh.matrixWorld );

}

/** file -> { parts: [ { geometry, material } ], scale, low }, centred. low: how far its foot is under its middle, once scaled */
export async function load( file, renderer ) {

	if ( ! /\.glb$/i.test( file.name ) ) throw new Refused( 'That is not a .glb file. In Blender: File, Export, glTF 2.0, format glTF Binary.' );
	if ( ! loader ) {

		const ktx = new KTX2Loader().setTranscoderPath( LIBS + 'basis/' ); await ktx.detectSupport( renderer );
		loader = new GLTFLoader().setDRACOLoader( new DRACOLoader().setDecoderPath( LIBS + 'draco/gltf/' ) ).setKTX2Loader( ktx ).setMeshoptDecoder( MeshoptDecoder );

	}
	let scene; try { ( { scene } = await loader.parseAsync( await file.arrayBuffer(), '' ) ); } catch ( e ) { console.error( e ); throw new Refused( 'This file could not be read. Try exporting it again as .glb with the textures inside.' ); }
	scene.updateMatrixWorld( true );

	const alike = new Map(); let triangles = 0;
	scene.traverseVisible( m => {

		if ( ! m.isMesh ) return;
		triangles += ( m.geometry.index ?? m.geometry.getAttribute( 'position' ) ).count / 3; if ( triangles > TRIANGLES ) return;
		const g = flat( m ), key = [ m.material.uuid, ...Object.keys( g.attributes ).sort() ].join();
		alike.has( key ) ? alike.get( key ).list.push( g ) : alike.set( key, { material: m.material, list: [ g ] } );

	} );
	if ( triangles > TRIANGLES ) throw new Refused( `This object has more than ${ TRIANGLES.toLocaleString( 'en' ) } triangles. Try a lighter version.` );
	if ( ! alike.size ) throw new Refused( 'There is no solid object in this file.' );
	if ( alike.size > PARTS ) throw new Refused( `This object has ${ alike.size } materials, and the demo takes ${ PARTS }. Try one with fewer.` );

	const parts = [ ...alike.values() ].map( ( { material: m, list } ) => ( { geometry: list.length > 1 ? mergeGeometries( list ) : list[ 0 ], material: m.isMeshStandardMaterial ? m : new THREE.MeshStandardMaterial( { map: m.map ?? null, color: m.color, roughness: 0.9, side: m.side } ) } ) );
	const box = new THREE.Box3(); for ( const { geometry } of parts ) { geometry.computeBoundingBox(); box.union( geometry.boundingBox ); }
	const c = box.getCenter( new THREE.Vector3() ), d = box.getSize( new THREE.Vector3() ), scale = SIDE / Math.max( d.x, d.y, d.z );
	if ( ! Number.isFinite( scale ) ) throw new Refused( 'There is no solid object in this file.' );
	for ( const { geometry } of parts ) { geometry.translate( - c.x, - c.y, - c.z ); geometry.computeBoundingBox(); }
	return { parts, scale, low: d.y * scale / 2 };

}
