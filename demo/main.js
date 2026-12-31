import * as THREE from 'three/webgpu';
import { cos, exp, mix, positionWorld, sin, smoothstep, uniform, vec3 } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { cutStone, randomStone, softseam } from '../src/softseam.js';
import { STONES } from './stones.js';

const ask = new URLSearchParams( location.search ), $ = q => document.querySelector( q ), note = $( '#note' ), join = uniform( 1 );

// ---- things to put down ----------------------------------------------------------------------------------------------------------------------

const weld = g => { g.deleteAttribute( 'uv' ); g.deleteAttribute( 'normal' ); return mergeVertices( g, 1e-4 ); };

/** a log lying along its own y: a turned profile, bent a little */
function log( length, r ) {

	const rim = []; for ( let i = 0; i <= 6; i ++ ) rim.push( [ i / 6 * 0.78, 0 ] ); for ( let i = 1; i <= 6; i ++ ) { const a = i / 6 * Math.PI / 2; rim.push( [ 0.78 + Math.sin( a ) * 0.22, 0.22 * ( 1 - Math.cos( a ) ) ] ); }
	const side = Array.from( { length: 89 }, ( _, i ) => [ 1, 0.22 + ( i + 1 ) / 90 * ( length / r - 0.44 ) ] ), all = [ ...rim, ...side, ...rim.map( ( [ x, y ] ) => [ x, length / r - y ] ).reverse() ];
	const g = weld( new THREE.LatheGeometry( all.map( ( [ x, y ] ) => new THREE.Vector2( x * r, y * r - length / 2 ) ), 56 ) ), p = g.getAttribute( 'position' );
	for ( let i = 0; i < p.count; i ++ ) { const x = p.getX( i ), y = p.getY( i ), z = p.getZ( i ), a = Math.atan2( z, x ), k = 1 + 0.05 * Math.sin( a * 3 + y * 5 ) + 0.03 * Math.sin( a * 7 - y * 9 ) + 0.09 * Math.sin( y * 4 + 1 ); p.setXYZ( i, x * k + 0.05 * Math.sin( y * 3.1 ), y, z * k + 0.03 * Math.cos( y * 4 ) ); }
	g.computeVertexNormals(); return g;

}

/** an old stone ring, seven faces round, dressed by hand: no planes to read, so it goes through the baked grid */
function ring( R, r ) {

	const g = weld( new THREE.TorusGeometry( R, r, 42, 160 ) ), p = g.getAttribute( 'position' );
	for ( let i = 0; i < p.count; i ++ ) {

		const x = p.getX( i ), y = p.getY( i ), a = Math.atan2( y, x ), b = Math.atan2( p.getZ( i ), Math.hypot( x, y ) - R ); let far = r * 1.08;
		for ( let k = 0; k < 7; k ++ ) { const c = Math.cos( b - k * 0.8976 - 0.35 * Math.sin( a ) ); if ( c > 0.3 ) far = Math.min( far, r * ( 0.9 + 0.09 * Math.sin( a * 3 + k * 2.3 ) + 0.03 * Math.sin( a * 8 + k * 4 ) ) / c ); }
		const q = R + far * Math.cos( b ); p.setXYZ( i, Math.cos( a ) * q, Math.sin( a ) * q, far * Math.sin( b ) );

	}

	g.computeVertexNormals(); return g;

}

// ---- three places ----------------------------------------------------------------------------------------------------------------------------

const PLACES = {
	snow: { kind: 'snow', what: 'Snow depth', sky: [ 0x6f8fc4, 0xc9d5ea ], sun: [ 0xfff0dc, 3.6, [ - 2.4, 3.0, 2.2 ] ], air: [ 0xb4c6ea, 0x9aa6c4, 1.5 ], rise: 0.2,
		height: ( p, level ) => sin( p.x.mul( 2.1 ).add( 0.6 ) ).mul( cos( p.y.mul( 1.7 ).sub( 0.4 ) ) ).mul( 0.035 ).add( exp( p.x.add( 0.2 ).pow( 2 ).add( p.y.add( 0.1 ).pow( 2 ) ).div( - 0.5 ) ).mul( 0.05 ) ).add( level ) },
	shore: { kind: 'sand', what: 'Tide', sky: [ 0x5b9ac0, 0xf0dcc0 ], sun: [ 0xffe2b8, 3.7, [ - 2.6, 2.3, 1.2 ] ], air: [ 0xbcd6e8, 0xb99c74, 1.2 ], rise: 0,
		height: p => p.x.mul( - 0.1 ).add( p.y.mul( - 0.13 ) ).add( sin( p.x.mul( 1.9 ) ).mul( cos( p.y.mul( 1.5 ) ) ).mul( 0.03 ) ).add( 0.05 ) },
	moss: { kind: 'moss', what: 'Moss depth', sky: [ 0x4b6470, 0xb9c4a6 ], sun: [ 0xffedc8, 3.9, [ - 1.9, 2.8, 1.7 ] ], air: [ 0xb4c8c0, 0x4c4128, 1.5 ], rise: 0.14,
		height: ( p, level ) => sin( p.x.mul( 2.6 ).add( 1 ) ).mul( cos( p.y.mul( 2.2 ) ) ).mul( 0.05 ).add( exp( p.x.add( 0.2 ).pow( 2 ).add( p.y.add( 0.1 ).pow( 2 ) ).div( - 0.6 ) ).mul( 0.06 ) ).add( level ) },
};

function build( name ) {

	const L = PLACES[ name ], scene = new THREE.Scene(), level = uniform( 0 ), S = 3.8;
	const seam = softseam( { ground: { kind: L.kind, height: xz => L.height( xz, level ) }, size: S, wind: [ 0.75, 0.66 ] } ); seam.amount.value = join.value;

	const low = new THREE.Color( L.sky[ 1 ] ), up = new THREE.Color( L.sky[ 0 ] ), sky = new THREE.Mesh( new THREE.SphereGeometry( 9, 32, 16 ), new THREE.MeshBasicNodeMaterial( { side: THREE.BackSide, fog: false, depthWrite: false } ) );
	sky.material.colorNode = mix( vec3( low.r, low.g, low.b ), vec3( up.r, up.g, up.b ), smoothstep( - 0.02, 0.55, positionWorld.normalize().y ) ); scene.add( sky );
	scene.environment = new THREE.PMREMGenerator( renderer ).fromScene( scene, 0.02 ).texture; scene.environmentIntensity = 0.3; scene.fog = new THREE.Fog( low, 3.6, 8.4 );

	const sun = new THREE.DirectionalLight( L.sun[ 0 ], L.sun[ 1 ] ); sun.position.set( ...L.sun[ 2 ] ); sun.castShadow = true; sun.shadow.mapSize.set( 2048, 2048 ); sun.shadow.normalBias = 0.014; sun.shadow.radius = 4;
	Object.assign( sun.shadow.camera, { left: - 2, right: 2, top: 2, bottom: - 2, near: 0.5, far: 8 } ); scene.add( sun, new THREE.HemisphereLight( ...L.air ) );

	const put = ( geometry, kind, at, rot = [ 0, 0, 0 ], s = 1 ) => { const m = new THREE.Mesh( geometry ); m.position.set( ...at ); m.rotation.set( ...rot ); m.scale.setScalar( s ); m.castShadow = m.receiveShadow = true; seam.add( m, { kind } ); scene.add( m ); return m; };
	for ( const s of STONES ) put( cutStone( s.planes, s.worn, 28 ), 'stone', s.at );

	if ( ! ask.has( 'five' ) ) {

		put( ring( 0.36, 0.1 ), 'stone', [ - 1.12, 0.2, - 0.28 ], [ 0.08, 0.5, 0.3 ] );
		put( log( 1.25, 0.085 ), 'wood', [ 0.86, 0.13, 0.66 ], [ 1.45, 0.2, - 1.05 ] );
		const pebbles = [ 1, 2, 3 ].map( i => randomStone( i + 20, [ 0.1, 0.075, 0.085 ], 14 ) );
		[ [ - 0.95, 0.06, 0.62, 1.1 ], [ - 0.72, 0.05, 0.86, 0.75 ], [ - 0.28, 0.04, 0.88, 0.95 ], [ 0.32, 0.05, 0.98, 0.6 ], [ 1.05, 0.05, 0.05, 1.3 ], [ 1.28, 0.05, - 0.16, 0.8 ], [ - 1.4, 0.05, 0.32, 0.7 ] ].forEach( ( [ x, y, z, s ], i ) => put( pebbles[ i % 3 ], 'stone', [ x, y + ( name === 'shore' ? - 0.1 * x - 0.13 * z : 0 ), z ], [ 0, i * 1.7, 0 ], s ) );

	}

	const floor = new THREE.PlaneGeometry( 2, 2, 236, 236 ).rotateX( - Math.PI / 2 ), at = floor.getAttribute( 'position' ), out = t => { const a = Math.abs( t ); return Math.sign( t ) * ( a * 2.3 + Math.max( 0, a - 0.8 ) ** 2 * 170 ); };
	for ( let i = 0; i < at.count; i ++ ) at.setXYZ( i, out( at.getX( i ) ), 0, out( at.getZ( i ) ) ); // close together in the middle, far apart at the horizon
	const ground = seam.floor( new THREE.Mesh( floor ) ); ground.receiveShadow = ground.castShadow = true; ground.frustumCulled = false; scene.add( ground );

	let sea = null; if ( name === 'shore' ) { sea = new THREE.Mesh( new THREE.PlaneGeometry( 18, 18 ).rotateX( - Math.PI / 2 ), seam.water() ); sea.receiveShadow = true; scene.add( sea ); }
	const to = v => { if ( sea ) sea.position.y = seam.waterLevel.value = - 0.09 + v * 0.17; else level.value = v * L.rise; }; to( 0 );
	return { scene, seam, to, level: 0, name };

}

// ---- the stage -------------------------------------------------------------------------------------------------------------------------------

const renderer = new THREE.WebGPURenderer( { antialias: true } );
try { if ( ! navigator.gpu ) throw 0; await renderer.init(); } catch { note.textContent = 'This page needs WebGPU. A recent Chrome, Edge or Safari has it.'; throw new Error( 'no WebGPU' ); }
renderer.setPixelRatio( Math.min( devicePixelRatio, 1.5 ) ); renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; document.body.prepend( renderer.domElement );

const camera = new THREE.PerspectiveCamera( 35, 1, 0.05, 20 ), orbit = new OrbitControls( camera, renderer.domElement ); orbit.enableDamping = true; orbit.maxPolarAngle = 1.5; orbit.minDistance = 0.4; orbit.maxDistance = 4.6; orbit.enablePan = false;
const VIEWS = { wide: [ - 0.75, 1.2, 3.5, - 0.02, 0.27, 0.12 ], all: [ - 0.7, 1.15, 3.0, - 0.05, 0.36, 0.05 ], joint: [ 0.2, 0.75, 1.55, 0.08, 0.35, 0.15 ], foot: [ - 0.95, 0.42, 1.5, - 0.42, 0.12, 0.3 ], log: [ 1.0, 0.55, 1.75, 0.72, 0.12, 0.45 ], ring: [ - 1.5, 0.5, 0.95, - 0.98, 0.18, - 0.1 ] };
const go = v => { const q = VIEWS[ v ] ?? VIEWS.wide; camera.position.set( q[ 0 ], q[ 1 ], q[ 2 ] ); orbit.target.set( q[ 3 ], q[ 4 ], q[ 5 ] ); orbit.update(); }; go( ask.get( 'view' ) );

const made = {}; let here = null;
const press = ( key, v ) => { for ( const b of document.querySelectorAll( `[data-${ key }]` ) ) b.setAttribute( 'aria-pressed', String( b.dataset[ key ] === String( v ) ) ); };
const joinTo = v => { join.value = v; if ( here ) here.seam.amount.value = v; press( 'join', v ); };
const levelTo = v => { here.level = v; here.to( v ); $( '#level' ).value = v; };
async function place( name ) { note.textContent = 'Cutting stones'; press( 'place', name ); await new Promise( r => setTimeout( r, 30 ) ); here = made[ name ] ??= build( name ); $( '#what' ).textContent = PLACES[ name ].what; joinTo( join.value ); levelTo( here.level ); here.seam.update(); await renderer.compileAsync( here.scene, camera ); note.textContent = ''; }
for ( const b of document.querySelectorAll( '[data-join]' ) ) b.onclick = () => joinTo( + b.dataset.join );
for ( const b of document.querySelectorAll( '[data-place]' ) ) b.onclick = () => place( b.dataset.place );
$( '#level' ).oninput = e => levelTo( + e.target.value );

const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), flat = new THREE.Plane(), hit = new THREE.Vector3(), grab = new THREE.Vector3(), cv = renderer.domElement; let held = null;
const aim = e => { mouse.set( e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2 ); ray.setFromCamera( mouse, camera ); }, under = () => ray.intersectObjects( here.seam.pieces.map( p => p.mesh ), false )[ 0 ];
cv.addEventListener( 'pointerdown', e => { if ( ! here ) return; aim( e ); const h = under(); if ( ! h ) return; held = h.object; orbit.enabled = false; cv.setPointerCapture( e.pointerId ); flat.set( new THREE.Vector3( 0, 1, 0 ), - h.point.y ); grab.copy( h.point ).sub( held.position ); cv.style.cursor = 'grabbing'; }, true );
cv.addEventListener( 'pointermove', e => { if ( ! here ) return; if ( ! held ) { if ( e.buttons === 0 ) { aim( e ); cv.style.cursor = under() ? 'grab' : ''; } return; } aim( e ); if ( ray.ray.intersectPlane( flat, hit ) ) { hit.sub( grab ); held.position.x = Math.max( - 1.5, Math.min( 1.5, hit.x ) ); held.position.z = Math.max( - 1.5, Math.min( 1.5, hit.z ) ); } } );
const drop = () => { held = null; orbit.enabled = true; cv.style.cursor = ''; }; cv.addEventListener( 'pointerup', drop ); cv.addEventListener( 'pointercancel', drop );
const fit = () => { renderer.setSize( innerWidth, innerHeight ); camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 58 : 35; camera.updateProjectionMatrix(); }; addEventListener( 'resize', fit ); fit();

let last = 0, frames = 0; const draw = () => { orbit.update(); here.seam.update(); renderer.render( here.scene, camera ); };
const loop = t => { if ( ! here || note.textContent || t - last < 15 ) return; last = t; draw(); if ( ++ frames === 20 ) window.__ready = true; }; // at most about 60 pictures a second
await place( PLACES[ ask.get( 'place' ) ] ? ask.get( 'place' ) : 'snow' ); joinTo( ask.get( 'join' ) === '0' ? 0 : 1 ); renderer.setAnimationLoop( loop );

/** milliseconds a picture takes, the graphics card's work included */
async function cost( n = 60 ) { renderer.setAnimationLoop( null ); const q = renderer.backend.device.queue; draw(); await q.onSubmittedWorkDone(); const t = performance.now(); for ( let i = 0; i < n; i ++ ) draw(); await q.onSubmittedWorkDone(); renderer.setAnimationLoop( loop ); return + ( ( performance.now() - t ) / n ).toFixed( 2 ); }
window.softseamDemo = { renderer, go, joinTo, levelTo, place, cost, move: ( i, v ) => here.seam.pieces[ i ].mesh.position.set( ...v ), at: i => here.seam.pieces[ i ].mesh.position.toArray() };
