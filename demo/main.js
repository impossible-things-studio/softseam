import * as THREE from 'three/webgpu';
import { cos, exp, mix, positionWorld, sin, smoothstep, uniform, vec3 } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { cutStone, looks, randomStone, softseam } from '../src/softseam.js';
import { cairns, dawn, valley } from './alpine.js';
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

// ---- places ----------------------------------------------------------------------------------------------------------------------------

const PLACES = {
	meadow: { kind: 'meadow', what: 'Grass cover', sky: [ 0x6394bc, 0xd1dfd3 ], sun: [ 0xffefd1, 3.6, [ - 2.4, 2.6, 1.6 ] ], air: [ 0xb0cdef, 0x927457, 1.35 ], rise: 0,
		height: p => sin( p.x.mul( 2.3 ) ).mul( cos( p.y.mul( 3.1 ) ) ).mul( 0.046 ).add( 0.035 ) },

	rock: { kind: 'sand', what: 'Blend width', sky: [ 0x6988a0, 0xd1dce0 ], sun: [ 0xffe3c5, 3.6, [ - 2.4, 2.9, 1.1 ] ], air: [ 0xc5dcfc, 0xb78a69, 1.4 ], rise: 0,
		height: p => sin( p.x.mul( 1.7 ) ).mul( cos( p.y.mul( 2.7 ) ) ).mul( 0.025 ) },

	alpine: { kind: 'snow', what: 'Snow depth', sky: [ 0x7399ca, 0xffdcc9 ], sun: [ 0xffc489, 4.5, [ 2.4, 2.1, - 2.9 ] ], air: [ 0xadcfff, 0x998ca8, 1.45 ], rise: 0.15,
		height: ( p, level ) => sin( p.x.mul( 3.1 ) ).mul( cos( p.y.mul( 2.8 ) ) ).mul( 0.024 ).add( sin( p.y.mul( 4.8 ) ).mul( 0.014 ) ).add( level ) },

	snow: { kind: 'snow', what: 'Snow depth', sky: [ 0x6f8fc4, 0xc9d5ea ], sun: [ 0xfff0dc, 3.6, [ - 2.4, 3.0, 2.2 ] ], air: [ 0xb4c6ea, 0x9aa6c4, 1.5 ], rise: 0.2,
		height: ( p, level ) => sin( p.x.mul( 2.1 ).add( 0.6 ) ).mul( cos( p.y.mul( 1.7 ).sub( 0.4 ) ) ).mul( 0.035 ).add( exp( p.x.add( 0.2 ).pow( 2 ).add( p.y.add( 0.1 ).pow( 2 ) ).div( - 0.5 ) ).mul( 0.05 ) ).add( level ) },
	shore: { kind: 'sand', what: 'Tide', sky: [ 0x5b9ac0, 0xf0dcc0 ], sun: [ 0xffe2b8, 3.7, [ - 2.6, 2.3, 1.2 ] ], air: [ 0xbcd6e8, 0xb99c74, 1.2 ], rise: 0,
		height: p => p.x.mul( - 0.1 ).add( p.y.mul( - 0.13 ) ).add( sin( p.x.mul( 1.9 ) ).mul( cos( p.y.mul( 1.5 ) ) ).mul( 0.03 ) ).add( 0.05 ) },
	moss: { kind: 'moss', what: 'Moss depth', sky: [ 0x4b6470, 0xb9c4a6 ], sun: [ 0xffedc8, 3.9, [ - 1.9, 2.8, 1.7 ] ], air: [ 0xb4c8c0, 0x4c4128, 1.5 ], rise: 0.14,
		height: ( p, level ) => sin( p.x.mul( 2.6 ).add( 1 ) ).mul( cos( p.y.mul( 2.2 ) ) ).mul( 0.05 ).add( exp( p.x.add( 0.2 ).pow( 2 ).add( p.y.add( 0.1 ).pow( 2 ) ).div( - 0.6 ) ).mul( 0.06 ) ).add( level ) },
};

// With an object of your own in it, a place also needs what lies on things: snow, sand or moss, and leaves
const COVERS = { meadow: 'moss', moss: 'moss', rock: 'sand', shore: 'sand', alpine: 'snow', snow: 'snow' };
const FALLEN = { moss: {}, sand: { count: 170, plants: 0, twigs: 0.45, reach: 0.4 }, snow: { count: 160, plants: 0, reach: 0.45 } };

/** things: the visitor's own objects, from own.js, each with at: [ x, z ] */
function build( name, things = [] ) {

	const L = PLACES[ name ], own = things.length > 0, cover = COVERS[ name ], scene = new THREE.Scene(), level = uniform( 0 ), dip = uniform( 0.14 ), S = 3.8;
	const meadow = name === 'meadow', rocks = name === 'rock' || meadow;
	const empty = () => {

		const t = new THREE.DataTexture( new Uint8Array( 4 ), 1, 1 );
		t.colorSpace = THREE.SRGBColorSpace;
		t.wrapS = t.wrapT = THREE.RepeatWrapping;
		t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
		t.anisotropy = 4; t.generateMipmaps = true; t.needsUpdate = true;
		return t;

	};
	const turf = meadow && looks.meadow( { grassMap: empty(), soilMap: empty() } );
	const sun = new THREE.DirectionalLight( L.sun[ 0 ], L.sun[ 1 ] );
	const seam = softseam( { ground: { kind: own && name === 'rock' ? 'dunes' : L.kind, height: xz => L.height( xz, level ) }, size: S,
		looks: { sandstone: looks.sandstone( { dip } ), meadow: turf }, ...( own ? { cells: 64, sun, meet: { renderer }, fit: { renderer } } : {} ), blend: own ? { width: 0.075, cover } : rocks ? {} : null, tracks: own || name === 'rock' ? null : { renderer, depth: { meadow: 0.027, alpine: 0.061, snow: 0.048, shore: 0.045, moss: 0.03 }[ name ] }, wind: [ 0.75, 0.66 ] } ); seam.amount.value = join.value;

	const low = new THREE.Color( L.sky[ 1 ] ), up = new THREE.Color( L.sky[ 0 ] ), sky = new THREE.Mesh( new THREE.SphereGeometry( name === 'alpine' ? 32 : 9, 32, 16 ), new THREE.MeshBasicNodeMaterial( { side: THREE.BackSide, fog: false, depthWrite: false } ) );
	sky.material.colorNode = mix( vec3( low.r, low.g, low.b ), vec3( up.r, up.g, up.b ), smoothstep( - 0.02, 0.55, positionWorld.normalize().y ) ); if ( name === 'alpine' ) dawn( sky );
	scene.add( sky );
	scene.environment = new THREE.PMREMGenerator( renderer ).fromScene( scene, 0.02 ).texture; scene.environmentIntensity = 0.3; scene.fog = new THREE.Fog( low, 3.6, 8.4 );

	if ( name === 'alpine' ) {

		scene.fog = new THREE.Fog( 0xf2cbbf, 3.9, 12.5 );
		valley( scene );

	}

	sun.position.set( ...L.sun[ 2 ] ); sun.castShadow = true; sun.shadow.mapSize.set( 2048, 2048 ); sun.shadow.normalBias = 0.014; sun.shadow.radius = 4;
	Object.assign( sun.shadow.camera, { left: - 2, right: 2, top: 2, bottom: - 2, near: 0.5, far: 8 } ); scene.add( sun, new THREE.HemisphereLight( ...L.air ) );

	const put = ( geometry, kind, at, rot = [ 0, 0, 0 ], s = 1 ) => { const m = new THREE.Mesh( geometry ); m.position.set( ...at ); m.rotation.set( ...rot ); m.scale.setScalar( s ); m.castShadow = m.receiveShadow = true; seam.add( m, { kind } ); scene.add( m ); return m; };
	if ( own ) {

		for ( const s of STONES ) put( cutStone( s.planes, s.worn, rocks ? 42 : 28 ), rocks ? 'sandstone' : 'stone', s.at );
		for ( const { parts, scale, low, at: [ x, z ] } of things ) {

			const all = parts.map( ( { geometry, material } ) => { const m = new THREE.Mesh( geometry, material ); m.position.set( x, low - 0.02 + ( name === 'shore' ? - 0.1 * x - 0.13 * z + 0.05 : 0 ), z ); m.scale.setScalar( scale ); m.castShadow = m.receiveShadow = true; scene.add( seam.add( m, { prop: true } ) ); m.userData.bare = material; m.userData.worn = m.material; return m; } );
			for ( const m of all ) m.userData.all = all; // dragged as one

		}

	} else if ( rocks ) {

		for ( const s of STONES ) put( cutStone( s.planes, s.worn, 42 ), 'sandstone', s.at );
		put( ring( 0.4, 0.115 ), 'sandstone', [ - 0.94, 0.22, - 0.15 ], [ 0.08, 0.3, 0.3 ] );
		put( randomStone( 55, [ 0.35, 0.24, 0.3 ], 32 ), 'sandstone', [ 0.87, 0.13, - 0.06 ] );
		put( randomStone( 16, [ 0.16, 0.14, 0.15 ] ), 'sandstone', [ 1.23, 0.075, 0.4 ] );

	} else if ( name === 'alpine' ) cairns( put );
	else for ( const s of STONES ) put( cutStone( s.planes, s.worn, 28 ), 'stone', s.at );

	if ( ! own && ! rocks && name !== 'alpine' && ! ask.has( 'five' ) ) {

		put( ring( 0.36, 0.1 ), 'stone', [ - 1.12, 0.2, - 0.28 ], [ 0.08, 0.5, 0.3 ] );
		put( log( 1.25, 0.085 ), 'wood', [ 0.86, 0.13, 0.66 ], [ 1.45, 0.2, - 1.05 ] );
		const pebbles = [ 1, 2, 3 ].map( i => randomStone( i + 20, [ 0.1, 0.075, 0.085 ], 14 ) );
		[ [ - 0.95, 0.06, 0.62, 1.1 ], [ - 0.72, 0.05, 0.86, 0.75 ], [ - 0.28, 0.04, 0.88, 0.95 ], [ 0.32, 0.05, 0.98, 0.6 ], [ 1.05, 0.05, 0.05, 1.3 ], [ 1.28, 0.05, - 0.16, 0.8 ], [ - 1.4, 0.05, 0.32, 0.7 ] ].forEach( ( [ x, y, z, s ], i ) => put( pebbles[ i % 3 ], 'stone', [ x, y - ( name === 'snow' ? 0.034 : 0.01 ) + ( name === 'shore' ? - 0.1 * x - 0.13 * z : 0 ), z ], [ 0, i * 1.7, 0 ], s ) );

	}

	const floor = new THREE.PlaneGeometry( 2, 2, 236, 236 ).rotateX( - Math.PI / 2 ), at = floor.getAttribute( 'position' ), out = t => { const a = Math.abs( t ); return Math.sign( t ) * ( a * 2.3 + Math.max( 0, a - 0.8 ) ** 2 * 170 ); };
	for ( let i = 0; i < at.count; i ++ ) at.setXYZ( i, out( at.getX( i ) ), 0, out( at.getZ( i ) ) ); // close together in the middle, far apart at the horizon
	const ground = seam.floor( new THREE.Mesh( floor ) ); ground.receiveShadow = ground.castShadow = true; ground.frustumCulled = false; scene.add( ground );

	let sea = null; if ( name === 'shore' ) { sea = new THREE.Mesh( new THREE.PlaneGeometry( 18, 18 ).rotateX( - Math.PI / 2 ), seam.water() ); sea.receiveShadow = true; scene.add( sea ); }
	const lying = own ? [ seam.litter( { renderer, ...FALLEN[ cover ] } ), ...( cover === 'snow' ? [ seam.blanket( { renderer } ) ] : [] ) ] : []; if ( own ) scene.add( ...lying );
	const grass = meadow && seam.grass( { renderer } );
	if ( grass ) scene.add( grass.mesh );
	const to = v => { if ( meadow ) turf.growth.value = v; else if ( name === 'rock' ) seam.blendWidth.value = 0.01 + v * 0.24; else if ( sea ) sea.position.y = seam.waterLevel.value = - 0.09 + v * 0.17; else level.value = v * L.rise; }; to( 0 );
	return { scene, seam, dip, to, home: seam.pieces.map( p => p.mesh.position.clone() ), level: meadow ? 0.64 : name === 'rock' ? 0.58 : 0, name, own, lying, grass, turf, empty, dirty: meadow };

}

// ---- the stage -------------------------------------------------------------------------------------------------------------------------------

const renderer = new THREE.WebGPURenderer( { antialias: true } );
try { if ( ! navigator.gpu ) throw 0; await renderer.init(); } catch { note.textContent = 'This page needs WebGPU. A recent Chrome, Edge or Safari has it.'; throw new Error( 'no WebGPU' ); }
renderer.setPixelRatio( Math.min( devicePixelRatio, 1.5 ) ); renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; document.body.prepend( renderer.domElement );

const camera = new THREE.PerspectiveCamera( 35, 1, 0.05, 45 ), orbit = new OrbitControls( camera, renderer.domElement ); orbit.enableDamping = true; orbit.maxPolarAngle = 1.5; orbit.minDistance = 0.4; orbit.maxDistance = 4.6; orbit.enablePan = false;
const VIEWS = { meadow: [ - 0.4, 0.94, 2.98, - 0.09, 0.36, 0.1 ], rock: [ - 0.4, 0.94, 2.98, - 0.09, 0.36, 0.1 ], alpine: [ 0, 1.21, 3.65, 0, 0.51, 0 ], wide: [ - 0.75, 1.2, 3.5, - 0.02, 0.27, 0.12 ], all: [ - 0.7, 1.15, 3.0, - 0.05, 0.36, 0.05 ], joint: [ 0.2, 0.75, 1.55, 0.08, 0.35, 0.15 ], foot: [ - 0.95, 0.42, 1.5, - 0.42, 0.12, 0.3 ], log: [ 1.0, 0.55, 1.75, 0.72, 0.12, 0.45 ], ring: [ - 1.5, 0.5, 0.95, - 0.98, 0.18, - 0.1 ] };
const go = v => { const q = VIEWS[ v ] ?? VIEWS.wide; camera.position.set( q[ 0 ], q[ 1 ], q[ 2 ] ); orbit.target.set( q[ 3 ], q[ 4 ], q[ 5 ] ); orbit.update(); };

const made = {}, things = []; let here = null;
const press = ( key, v ) => { for ( const b of document.querySelectorAll( `[data-${ key }]` ) ) b.setAttribute( 'aria-pressed', String( b.dataset[ key ] === String( v ) ) ); };
const joinTo = v => { if ( ! v ) stopTrail(); join.value = v; if ( here ) { here.dirty = true; here.seam.amount.value = v; if ( here.seam.tracks ) here.seam.tracks.strength.value = v; for ( const m of here.lying ) m.visible = v > 0; for ( const { mesh: m } of here.seam.pieces ) if ( m.userData.bare ) m.material = v ? m.userData.worn : m.userData.bare; } press( 'join', v ); };
const levelTo = v => { here.level = v; here.dirty = true; here.to( v ); $( '#level' ).value = v; };
let trailStart = null, request = 0;
function stopTrail() {

	trailStart = null;
	$( '#trail' ).textContent = 'Carve trail';

}

function reset() {

	stopTrail();
	here.seam.pieces.forEach( ( p, i ) => p.mesh.position.copy( here.home[ i ] ) );
	here.seam.update( { stamp: false, reframe: here.name === 'rock' || !! here.grass } );
	here.seam.tracks?.clear();
	joinTo( 1 );
	levelTo( here.grass ? 0.64 : here.name === 'rock' ? 0.58 : 0 );
	if ( here.grass ) { here.grass.mesh.visible = true; $( '#blades' ).checked = true; }
	here.dip.value = 0.14;
	$( '#dip' ).value = here.dip.value;
	here.seam.showBlend.value = 0;
	$( '#mask' ).setAttribute( 'aria-pressed', 'false' );
	go( here.name );

}

function trail( t ) {

	const p = here.seam.pieces[ 0 ].mesh.position;
	p.set( 0.12 + 0.275 * Math.sin( 2 * Math.PI * t ) - 0.17 * t, 0.122, - 1.28 + 2.09 * t );

}

async function place( name ) {

	const id = ++ request;
	stopTrail();
	note.textContent = things.length ? 'Fitting your object in' : 'Cutting stones';
	press( 'place', name );
	await new Promise( r => setTimeout( r, 30 ) );
	if ( id !== request ) return;
	const first = ! here, changeView = first || here.name !== name && ( VIEWS[ here.name ] || VIEWS[ name ] );
	here = made[ name + ( things.length ? '+' : '' ) ] ??= build( name, things );
	$( '#what' ).textContent = PLACES[ name ].what;
	$( '#trail' ).hidden = here.own || name !== 'alpine';
	$( '#mask' ).hidden = $( '#layers' ).hidden = name !== 'rock';
	$( '#connections' ).hidden = here.own || name !== 'rock';
	$( '#remove' ).hidden = ! here.own;
	$( '#dip' ).value = here.dip.value;
	$( '#clear' ).hidden = here.own || name === 'rock';
	$( '#textures' ).hidden = ! here.grass;
	$( '#textures' ).open = false;
	$( '#mask' ).setAttribute( 'aria-pressed', String( !! here.seam.showBlend.value ) );
	$( '#hint' ).textContent = here.own ? 'Drag your object against a stone.' : name === 'rock' ? 'Drag a rock to join the layers.' : 'Drag a stone to leave a trail.';
	document.body.dataset.place = name;
	if ( changeView ) go( first && ask.get( 'view' ) || name );
	joinTo( join.value );
	levelTo( here.level );
	here.seam.update();
	await renderer.compileAsync( here.scene, camera );
	if ( id === request ) note.textContent = '';

}
$( '#mask' ).onclick = () => {

	joinTo( 1 );
	here.seam.showBlend.value = 1 - here.seam.showBlend.value;
	$( '#mask' ).setAttribute( 'aria-pressed', String( !! here.seam.showBlend.value ) );

};
$( '#reset' ).onclick = () => { if ( here ) reset(); };
$( '#clear' ).onclick = () => { stopTrail(); if ( here ) { here.seam.tracks?.clear(); here.dirty = true; } };
$( '#original' ).onclick = () => {

	for ( const input of document.querySelectorAll( '[data-map]' ) ) {

		const map = here.turf[ input.dataset.map ];
		map.value.dispose(); map.value = here.empty(); input.value = '';

	}
	here.turf.scale.value = 0.65;
	$( '#tile' ).value = 0.65;
	$( '#mapStatus' ).textContent = 'Using procedural colours.';

};
$( '#tile' ).oninput = e => { here.turf.scale.value = + e.target.value; };
$( '#blades' ).onchange = e => { here.grass.mesh.visible = e.target.checked; };
for ( const input of document.querySelectorAll( '[data-map]' ) ) input.onchange = async () => {

	const file = input.files[ 0 ];
	if ( ! file ) return;
	const map = here.turf[ input.dataset.map ], url = URL.createObjectURL( file );
	try {

		const t = await new THREE.TextureLoader().loadAsync( url );
		t.colorSpace = THREE.SRGBColorSpace;
		t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
		map.value.dispose(); map.value = t;
		$( '#mapStatus' ).textContent = file.name;

	} catch { $( '#mapStatus' ).textContent = 'Could not read this image.'; }
	finally { URL.revokeObjectURL( url ); }

};
$( '#trail' ).onclick = () => {

	if ( here?.name !== 'alpine' ) return;
	if ( trailStart !== null ) return stopTrail();
	joinTo( 1 );
	here.seam.pieces[ 0 ].mesh.position.copy( here.home[ 0 ] );
	here.seam.update( { stamp: false } );
	trailStart = performance.now();
	$( '#trail' ).textContent = 'Stop trail';

};
for ( const b of document.querySelectorAll( '[data-join]' ) ) b.onclick = () => joinTo( + b.dataset.join );
for ( const b of document.querySelectorAll( '[data-place]' ) ) b.onclick = () => place( b.dataset.place );
$( '#dip' ).oninput = e => { here.dip.value = + e.target.value; };
$( '#level' ).oninput = e => levelTo( + e.target.value );

const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), flat = new THREE.Plane(), hit = new THREE.Vector3(), grab = new THREE.Vector3(), clamp = v => Math.max( - 1.5, Math.min( 1.5, v ) ), cv = renderer.domElement; let held = null;
const aim = e => { mouse.set( e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2 ); ray.setFromCamera( mouse, camera ); }, under = () => ray.intersectObjects( here.seam.pieces.map( p => p.mesh ), false )[ 0 ];
cv.addEventListener( 'pointerdown', e => { if ( ! here ) return; aim( e ); const h = under(); if ( ! h ) return; stopTrail(); held = h.object; orbit.enabled = false; cv.setPointerCapture( e.pointerId ); flat.set( new THREE.Vector3( 0, 1, 0 ), - h.point.y ); grab.copy( h.point ).sub( held.position ); cv.style.cursor = 'grabbing'; }, true );
cv.addEventListener( 'pointermove', e => { if ( ! here ) return; if ( ! held ) { if ( e.buttons === 0 ) { aim( e ); cv.style.cursor = under() ? 'grab' : ''; } return; } aim( e ); if ( ray.ray.intersectPlane( flat, hit ) ) { hit.sub( grab ); for ( const m of held.userData.all ?? [ held ] ) { m.position.x = clamp( hit.x ); m.position.z = clamp( hit.z ); } } } );
const drop = () => { held = null; orbit.enabled = true; cv.style.cursor = ''; }; cv.addEventListener( 'pointerup', drop ); cv.addEventListener( 'pointercancel', drop );

// ---- your own object ---------------------------------------------------------------------------------------------------------------------------

const SPOTS = [ [ 0.55, 0.8 ], [ - 0.95, 0.72 ], [ 0.02, 1.15 ], [ 1.2, 0.1 ] ], told = $( '#told' );
/** the places hold on to memory on the graphics card: let go of the ones with the old set of objects */
function forget() { for ( const key of Object.keys( made ) ) if ( key.endsWith( '+' ) ) { made[ key ].scene.traverse( o => { o.geometry?.dispose(); o.material?.dispose?.(); } ); made[ key ].scene.environment.dispose(); delete made[ key ]; } }

async function bring( file, at ) {

	if ( ! file || ! here || note.textContent ) return;
	const before = things.length; told.textContent = ''; note.textContent = 'Reading your object'; await new Promise( r => setTimeout( r, 30 ) );
	try {

		const { load, Refused } = await import( './own.js' ), thing = await load( file, renderer );
		if ( [ ...things, thing ].reduce( ( n, t ) => n + t.parts.length, 0 ) > 24 ) throw new Refused( 'No room for another one. Remove your objects first.' );
		things.push( { ...thing, at: at ?? SPOTS[ things.length % SPOTS.length ] } );
		forget(); join.value = 1; await place( here.name );

	} catch ( e ) {

		console.error( e ); told.textContent = e.refused ? e.message : 'This object did not work here. Try another one.';
		if ( things.length > before ) { things.length = before; forget(); await place( here.name ); }
		note.textContent = '';

	}

}
$( '#add' ).onclick = () => $( '#file' ).click();
$( '#file' ).onchange = e => { bring( e.target.files[ 0 ] ); e.target.value = ''; };
$( '#remove' ).onclick = () => { things.length = 0; forget(); place( here.name ); };
const carries = e => e.dataTransfer?.types.includes( 'Files' );
addEventListener( 'dragover', e => { if ( ! carries( e ) ) return; e.preventDefault(); document.body.classList.add( 'over' ); } );
addEventListener( 'dragleave', e => { if ( ! e.relatedTarget ) document.body.classList.remove( 'over' ); } );
addEventListener( 'drop', e => { if ( ! carries( e ) ) return; e.preventDefault(); document.body.classList.remove( 'over' ); aim( e ); flat.set( new THREE.Vector3( 0, 1, 0 ), 0 ); bring( e.dataTransfer.files[ 0 ], ray.ray.intersectPlane( flat, hit ) ? [ clamp( hit.x ), clamp( hit.z ) ] : undefined ); } );

const fit = () => { renderer.setSize( innerWidth, innerHeight ); camera.aspect = innerWidth / innerHeight; camera.fov = Math.min( 75, Math.max( 35, 2 * Math.atan( 0.45 / camera.aspect ) * 180 / Math.PI ) ); camera.updateProjectionMatrix(); }; addEventListener( 'resize', fit ); fit();

let last = 0, frames = 0;
function draw() {

	orbit.update();
	const changed = here.seam.update( { stamp: join.value > 0 } );
	if ( here.grass && ( changed || here.dirty ) ) { here.grass.update(); here.dirty = false; }
	if ( here.name === 'rock' && ! here.own ) {

		const groups = here.seam.formations, linked = groups.filter( f => f.members.length > 1 );
		const loose = groups.length - linked.length;
		const message = join.value ? ( here.seam.pieces.length - loose ) + ' linked / ' + loose + ' loose' : 'Blend off';
		if ( $( '#connections' ).textContent !== message ) $( '#connections' ).textContent = message;

	}
	renderer.render( here.scene, camera );

}
const loop = t => {

	if ( ! here || note.textContent || t - last < 15 ) return;
	last = t;
	if ( trailStart !== null ) {

		const u = THREE.MathUtils.clamp( ( t - trailStart ) / 3200, 0, 1 );
		trail( u * u * ( 3 - 2 * u ) );
		if ( u === 1 ) stopTrail();

	}
	draw();
	if ( ++ frames === 20 ) window.__ready = true;

};
await place( PLACES[ ask.get( 'place' ) ] ? ask.get( 'place' ) : ask.has( 'five' ) || ask.has( 'view' ) ? 'snow' : 'rock' ); joinTo( ask.get( 'join' ) === '0' ? 0 : 1 ); renderer.setAnimationLoop( loop );

/** milliseconds a picture takes, the graphics card's work included */
async function cost( n = 60, beforeFrame ) {

	renderer.setAnimationLoop( null );
	try {

		const q = renderer.backend.device.queue;
		draw(); await q.onSubmittedWorkDone();
		const t = performance.now();
		for ( let i = 0; i < n; i ++ ) { beforeFrame?.( i ); draw(); }
		await q.onSubmittedWorkDone();
		return + ( ( performance.now() - t ) / n ).toFixed( 2 );

	} finally { renderer.setAnimationLoop( loop ); }

}
window.softseamDemo = { renderer, bring, things, get seam() { return here.seam; }, reset, go, joinTo, levelTo, place, cost, move: ( i, v ) => here.seam.pieces[ i ].mesh.position.set( ...v ), at: i => here.seam.pieces[ i ].mesh.position.toArray() };
