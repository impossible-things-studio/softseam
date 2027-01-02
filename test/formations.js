import assert from 'node:assert/strict';
import { Mesh, Group, Vector3 } from 'three/webgpu';
import { cutStone, softseam } from '../src/softseam.js';

const ground = { kind: 'sand', height: () => 0 };
const seam = softseam( { ground, blend: {} } );
const parent = new Group();
const geometry = cutStone( [ [ 1, 0, 0, 0.5 ], [ - 1, 0, 0, 0.5 ], [ 0, 1, 0, 0.5 ],
	[ 0, - 1, 0, 0.5 ], [ 0, 0, 1, 0.5 ], [ 0, 0, - 1, 0.5 ] ], 0.01, 12 );
const put = ( x, group ) => {

	const mesh = seam.add( new Mesh( geometry ), { kind: 'sandstone', group } );
	mesh.position.set( x, 0.4, 0 );
	parent.add( mesh );
	return mesh;

};
const a = put( - 0.85 ), bridge = put( 0 ), b = put( 0.85 );
put( 1.05, 'other' );
put( 0.95, null );
seam.update();
const [ left, middle, right, foreign, excluded ] = seam.pieces;
assert.equal( seam.formations.length, 2 );
assert.equal( left.formation, right.formation );
assert.notEqual( left.formation, foreign.formation );
assert.equal( excluded.formation, undefined );
assert.equal( left.formation.contacts, 2 );
assert.equal( left.formation.anchor, left );
parent.rotation.y = 0.42;
parent.position.set( 0.1, 0.5, 0.2 );
seam.update();
assert.ok( left.formation.at.distanceTo( a.getWorldPosition( new Vector3() ) ) < 1e-6 );
assert.ok( left.formation.q.angleTo( parent.quaternion ) < 1e-6 );
const frame = left.formation.at.clone();
bridge.position.z = 1.25;
seam.update();
assert.equal( seam.formations.length, 4 );
assert.equal( middle.links.size, 0 );
assert.ok( right.formation.at.distanceTo( frame ) < 1e-6 );
const delta = new Vector3( 0.2, 0, 0 );
b.position.add( delta );
seam.update();
assert.ok( right.formation.at.distanceTo( frame.add( delta.applyQuaternion( parent.quaternion ) ) ) < 1e-6 );
bridge.position.z = 0;
b.position.x = 0.85;
seam.update();
assert.equal( left.formation, right.formation );
assert.equal( seam.update(), false );
b.position.x = 1.4;
seam.update( { reframe: true } );
assert.equal( right.formation.anchor, right );
assert.ok( right.formation.at.distanceTo( b.getWorldPosition( new Vector3() ) ) < 1e-6 );
console.log( 'Transitive contact, group isolation, parent rotation, split, anchored motion and rejoin passed' );
