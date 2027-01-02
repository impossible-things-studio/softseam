// Snow as a sheet of its own over a prop, and not its skin pushed out: a crate is made of loose boards, and a skin that isn't closed tears along every one of them.
// Method: Ohlsson and Seipel 2004, "Real-time Rendering of Accumulated Snow" (ep.liu.se/ecp/013/007/ecp01307.pdf; no code taken): one picture straight down tells what lies open to the sky and how high.
// They push the skin out by it and warn that it must be closed. Ours: the sheet is made from that picture, so it can't tear. Gaps close, the edge is round and hangs over a little, and it banks up against whatever stands there.
import * as THREE from 'three/webgpu';
import { abs, cameraViewMatrix, exp, float, Fn, If, instancedArray, instanceIndex, int, ivec2, Loop, max, min, normalize, positionWorld, select, smoothstep, texture, uint, uniform, varyingProperty, vec2, vec3, vec4, vertexIndex } from 'three/tsl';
import { snowSun } from './winter.js';

const NONE = - 1e3;

/** renderer: yours, started. resolution: points a side for each prop. deep: how thick it lies, bank: how much higher it piles up against something, in the scene's units.
 * shortcut: one sheet for a prop, so no snow on a shelf under another shelf of the same prop; give such a thing to the scene in parts */
export function makeBlanket( { renderer, resolution: N = 112, deep = 0.05, bank = 0.06 } = {}, { pieces, capacity, unit, noise, near, look, amount, dry, sun } ) {

	if ( ! renderer?.compute ) throw new Error( 'softseam: blanket needs an initialized WebGPURenderer' );
	const CELLS = N * N, a = instancedArray( CELLS, 'float' ), b = instancedArray( CELLS, 'float' ), q = instancedArray( CELLS, 'vec2' ), skin = instancedArray( CELLS * capacity, 'vec4' ), places = instancedArray( capacity, 'vec4' ); // places: first corner x and z, one cell, the height everything is counted from
	const tile = uniform( 0, 'uint' ), piece = uniform( 0 ), cell = uniform( 1 ), corner = uniform( new THREE.Vector3() ), stout = uniform( 1 );
	const LIP = 0.014 * unit, ROUND = 0.05 * unit, CLOSE = 0.019 * unit, SOFT = 0.035 * unit, SMALL = 0.026 * unit, TEAR = float( 0.04 * unit );

	const view = new THREE.Scene(), eye = new THREE.OrthographicCamera(), model = new THREE.Mesh( undefined, new THREE.MeshBasicNodeMaterial( { side: THREE.DoubleSide, fog: false, toneMapped: false } ) ); view.add( model ); eye.up.set( 0, 0, - 1 );
	model.material.colorNode = vec3( positionWorld.y.sub( corner.y ), 0, 0 ); model.frustumCulled = model.matrixAutoUpdate = model.matrixWorldAutoUpdate = false;
	const photo = new THREE.RenderTarget( N, N, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } ), picture = texture( photo.texture );

	const i = int( instanceIndex.mod( uint( N ) ) ), j = int( instanceIndex.div( uint( N ) ) ), at = ( list, x, y ) => list.element( uint( y.clamp( 0, N - 1 ).mul( N ).add( x.clamp( 0, N - 1 ) ) ) );
	const around = ( reach0, use ) => { const reach = float( reach0 ).toVar(), n = int( reach.div( cell ).ceil() ).min( 14 ).toVar(); Loop( { start: n.negate(), end: n, type: 'int', condition: '<=', name: 'dy' }, { start: n.negate(), end: n, type: 'int', condition: '<=', name: 'dx' }, ( { dx, dy } ) => { const r = vec2( float( dx ), float( dy ) ).length().mul( cell ).toVar(); If( r.lessThanEqual( reach ), () => { use( i.add( dx ), j.add( dy ), r ); } ); } ); };
	const spot = h => vec3( corner.x.add( float( i ).add( 0.5 ).mul( cell ) ), corner.y.add( h ), corner.z.add( float( j ).add( 0.5 ).mul( cell ) ) );
	const step = f => Fn( f )().compute( CELLS );

	const steps = [
		step( () => { const top = float( NONE ).toVar(); around( CLOSE, ( x, y ) => { const c = picture.load( ivec2( x.clamp( 0, N - 1 ), y.clamp( 0, N - 1 ) ) ); If( c.a.greaterThan( 0.5 ), () => { top.assign( max( top, c.r ) ); } ); } ); a.element( instanceIndex ).assign( top ); } ), // over the gaps ...
		step( () => { const low = float( 1e3 ).toVar(); around( CLOSE, ( x, y ) => { low.assign( min( low, at( a, x, y ) ) ); } ); b.element( instanceIndex ).assign( low ); } ), // ... and back in at the outside
		step( () => {

			const mine = b.element( instanceIndex ).toVar(), sum = vec2( 0 ).toVar();
			around( SOFT, ( x, y, r ) => { const h = at( b, x, y ).toVar(), w = smoothstep( SOFT * 1.3, 0, r ).mul( smoothstep( 0.065 * unit, 0.035 * unit, abs( h.sub( mine ) ) ) ); sum.addAssign( vec2( h, 1 ).mul( w ) ); } );
			a.element( instanceIndex ).assign( select( mine.greaterThan( NONE / 2 ), sum.x.div( sum.y.max( 1e-4 ) ), NONE ) );

		} ),
		step( () => { // does snow stay here?

			const h = a.element( instanceIndex ).toVar(), held = float( 0 ).toVar(), lean = ( dx, dy ) => { const s = vec2( 0 ).toVar(); for ( const k of [ - 1, 1 ] ) { const d = at( a, i.add( dx * k ), j.add( dy * k ) ).sub( h ).mul( k ).toVar(); If( abs( d ).lessThan( 0.05 * unit ), () => { s.addAssign( vec2( d, 1 ) ); } ); } return s.x.div( s.y.max( 1 ) ).div( cell ); };
			If( h.greaterThan( NONE / 2 ), () => {

				const P = spot( h ).toVar(), steep = vec2( lean( 1, 0 ), lean( 0, 1 ) ).length(), t = float( 0.03 * unit ).toVar(), d = near( P.add( vec3( 0, t, 0 ) ), piece ).toVar(), open = d.greaterThan( - 0.035 * unit ).toVar();
				If( d.greaterThan( 0.01 * unit ), () => { Loop( { start: int( 0 ), end: int( 14 ), type: 'int', condition: '<', name: 'up' }, () => { d.assign( near( P.add( vec3( 0, t, 0 ) ), piece ) ); If( d.lessThan( - 0.012 * unit ), () => { open.assign( false ); } ); t.addAssign( d.max( 0.015 * unit ) ); } ); } ); // something hangs over it
				held.assign( select( steep.lessThan( noise( P, 0.13 ).w.mul( 0.35 ).add( 1.1 ) ).and( open ).and( P.y.greaterThan( dry.add( 0.02 * unit ) ) ), 1, 0 ) );

			} );
			b.element( instanceIndex ).assign( held );

		} ),
		step( () => { // a ledge as wide as a finger holds nothing, and a hole that small closes

			const all = float( 0 ).toVar(), level = float( 0 ).toVar(), held = float( 0 ).toVar(), h = a.element( instanceIndex ).toVar();
			around( SMALL, ( x, y ) => { all.addAssign( 1 ); If( abs( at( a, x, y ).sub( h ) ).lessThan( 0.05 * unit ), () => { level.addAssign( 1 ); held.addAssign( at( b, x, y ) ); } ); } );
			q.element( instanceIndex ).x.assign( select( h.greaterThan( NONE / 2 ).and( held.greaterThan( level.mul( 0.5 ) ) ).and( held.greaterThan( all.mul( 0.2 ) ) ), 1, 0 ) );

		} ),
		step( () => { b.element( instanceIndex ).assign( q.element( instanceIndex ).x ); } ),
		step( () => { // how far inside its edge, and how high the thing is there. Outside: how far off, and as high as the nearest edge

			const h = a.element( instanceIndex ).toVar(), inside = b.element( instanceIndex ).greaterThan( 0.5 ).toVar(), d = float( ROUND ).toVar(), sum = vec2( 0 ).toVar();
			around( ROUND, ( x, y, r ) => {

				const other = at( a, x, y ).toVar(), holds = at( b, x, y ).greaterThan( 0.5 );
				If( inside, () => { If( other.lessThan( h.sub( 0.05 * unit ) ).or( holds.not().and( other.lessThan( h.add( 0.02 * unit ) ) ) ), () => { d.assign( min( d, r ) ); } ); } ).ElseIf( holds.and( other.greaterThan( h.sub( 0.02 * unit ) ) ), () => { d.assign( min( d, r ) ); sum.addAssign( vec2( other, 1 ).mul( r.div( cell ).pow( - 6 ) ) ); } );

			} );
			q.element( instanceIndex ).assign( select( inside, vec2( d.sub( cell.mul( 0.5 ) ), h ), vec2( select( sum.y.greaterThan( 0 ), d.sub( cell.mul( 0.5 ) ).negate(), - ROUND ), sum.x.div( sum.y.max( 1e-9 ) ) ) ) );

			// Under the edge of something higher: first that edge's own overhang, then two points that belong to nobody, one at each height. Or the sheet would hang down between them as a curtain
			const over = float( ROUND ).toVar(), high = vec2( 0 ).toVar(), lip = stout.mul( LIP ).toVar();
			around( float( LIP ).add( cell.mul( 2.5 ) ), ( x, y, r ) => { const other = at( a, x, y ).toVar(); If( at( b, x, y ).greaterThan( 0.5 ).and( other.greaterThan( h.add( 0.06 * unit ) ) ), () => { over.assign( min( over, r ) ); high.addAssign( vec2( other, 1 ).mul( r.div( cell ).pow( - 6 ) ) ); } ); } );
			If( h.greaterThan( NONE / 2 ).and( high.y.greaterThan( 0 ) ).and( over.lessThan( lip.add( cell.mul( 2.5 ) ) ) ), () => {

				const top = high.x.div( high.y.max( 1e-9 ) ), past = over.sub( cell.mul( 0.5 ) ).sub( lip ).toVar();
				q.element( instanceIndex ).assign( select( past.lessThan( 0 ), vec2( cell.mul( 0.5 ).sub( over ), top ), vec2( - ROUND, select( past.lessThan( cell ), top, h ) ) ) );

			} );

		} ),
		step( () => {

			const sum = vec2( 0 ).toVar(), my = q.element( instanceIndex ).toVar(), dead = my.x.lessThan( - ROUND * 0.98 );
			for ( let x = - 3; x < 4; x ++ ) for ( let y = - 3; y < 4; y ++ ) { const o = at( q, i.add( x ), j.add( y ) ).toVar(); sum.addAssign( vec2( o.x, 1 ).mul( Math.exp( - ( x * x + y * y ) / 5 ) ).mul( select( o.x.greaterThan( - ROUND * 0.98 ).and( abs( o.y.sub( my.y ) ).lessThan( 0.05 * unit ) ), 1, 0 ) ) ); } // the points lie in rows: without this the edge shows them as teeth
			const P = spot( my.y ).toVar(), s = select( dead, - ROUND, sum.x.div( sum.y.max( 1e-4 ) ).add( noise( P, 0.045 ).w.mul( 0.004 * unit ) ) ).toVar(), lip = float( LIP ).mul( stout ), u = s.add( lip ).div( lip.add( stout.mul( ROUND ) ) ).toVar(), t = u.clamp( 0, 1 ).toVar();
			const wall = near( P.add( vec3( 0, 0.02 * unit, 0 ) ), piece ).max( 0 ), thick = noise( P, 0.26 ).w.mul( 0.22 ).add( 1 ).mul( deep * unit ).add( exp( wall.div( - 0.05 * unit ) ).mul( bank * unit ) ).mul( stout );
			const bare = picture.load( ivec2( i, j ) ).toVar(), high = my.y.add( thick.mul( t.mul( float( 2 ).sub( t ) ).sqrt() ) ).sub( u.oneMinus().max( 0 ).pow2().mul( 0.014 * unit ).mul( stout ) );
			a.element( instanceIndex ).assign( select( s.greaterThan( 0 ).and( bare.a.greaterThan( 0.5 ) ), max( high, bare.r.add( 0.008 * unit ) ), high ) ); b.element( instanceIndex ).assign( s.add( lip ) );

		} ),
		step( () => {

			// Where two neighbours lie far apart in height, the sheet is stretched from one to the other, and that is no snow: cut it there
			const h = a.element( instanceIndex ).toVar(), jump = float( 0 ).toVar(); for ( const [ x, y ] of [ [ 1, 0 ], [ - 1, 0 ], [ 0, 1 ], [ 0, - 1 ], [ 1, 1 ], [ 1, - 1 ], [ - 1, 1 ], [ - 1, - 1 ] ] ) jump.assign( max( jump, abs( at( a, i.add( x ), j.add( y ) ).sub( h ) ) ) );
			const torn = jump.greaterThan( TEAR.add( cell ) ), dead = q.element( instanceIndex ).x.lessThan( - ROUND * 0.98 );
			q.element( instanceIndex ).assign( vec2( select( torn, cell.mul( - 1.5 ), b.element( instanceIndex ).clamp( cell.mul( - 3 ), cell.mul( 3 ) ) ), select( dead, 2, select( torn, 1, 0 ) ) ) );

		} ),
		step( () => {

			const h = ( dx, dy ) => at( a, i.add( dx ), j.add( dy ) ), here = h( 0, 0 ).toVar(), sum = vec2( 0 ).toVar(), mine = q.element( instanceIndex ).toVar(), live = ( dx, dy ) => { const o = h( dx, dy ).toVar(); return select( at( q, i.add( dx ), j.add( dy ) ).y.lessThan( 1.5 ).and( abs( o.sub( here ) ).lessThan( TEAR.add( cell ) ) ), o, here ); };
			for ( let x = - 2; x < 3; x ++ ) for ( let y = - 2; y < 3; y ++ ) sum.addAssign( vec2( at( q, i.add( x ), j.add( y ) ).x, 1 ).mul( Math.exp( - ( x * x + y * y ) / 3 ) ) ); // a smooth line, not the points' own steps
			const even = sum.x.div( sum.y ), out = select( mine.y.greaterThan( 0.5 ), min( even, cell.mul( - 0.3 ) ), even ).toVar();
			const l = live( - 1, 0 ).toVar(), r = live( 1, 0 ).toVar(), f = live( 0, - 1 ).toVar(), k = live( 0, 1 ).toVar(), n = normalize( vec3( l.sub( r ), cell.mul( 2 ), f.sub( k ) ) );
			skin.element( tile.mul( CELLS ).add( instanceIndex ) ).assign( vec4( here.mul( 4 ).add( l ).add( r ).add( f ).add( k ).div( 8 ), out, n.x, n.z ) );

		} )
	];

	const index = []; for ( let y = 0; y < N - 1; y ++ ) for ( let x = 0; x < N - 1; x ++ ) { const k = y * N + x; index.push( k, k + N, k + 1, k + 1, k + N, k + N + 1 ); }
	const geometry = new THREE.BufferGeometry(); geometry.setAttribute( 'position', new THREE.BufferAttribute( new Float32Array( CELLS * 3 ), 3 ) ); geometry.setIndex( index );
	const m = new THREE.MeshStandardNodeMaterial( { metalness: 0, side: THREE.DoubleSide } ), made = varyingProperty( 'vec4', 'softseamSheet' );
	m.positionNode = Fn( () => {

		const o = places.element( instanceIndex ).toVar(), s = skin.element( instanceIndex.mul( CELLS ).add( vertexIndex ) ).toVar(), x = vertexIndex.mod( uint( N ) ), y = vertexIndex.div( uint( N ) );
		made.assign( vec4( s.z, float( 1 ).sub( s.z.mul( s.z ) ).sub( s.w.mul( s.w ) ).max( 0 ).sqrt(), s.w, s.y ) );
		return vec3( o.x.add( float( x ).add( 0.5 ).mul( o.z ) ), o.w.add( s.x ), o.y.add( float( y ).add( 0.5 ).mul( o.z ) ) );

	} )();
	const f = look( { P: positionWorld, noise, unit, pressed: null } ), n = normalize( normalize( made.xyz ).sub( f.bump ) ).toVar();
	m.maskNode = made.w.greaterThan( 0 ).and( amount.greaterThan( 0.5 ) ); m.colorNode = f.color; m.roughnessNode = f.rough; m.normalNode = normalize( cameraViewMatrix.mul( vec4( n, 0 ) ).xyz );
	if ( sun ) m.receivedShadowNode = snowSun( sun, float( 1 ), n, unit );
	const mesh = new THREE.Mesh( geometry, m ); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;

	const box = new THREE.Box3(), size = new THREE.Vector3(), ink = new THREE.Color(), tiles = new Map(), due = new Set();
	const put = ( k, x, y, z, wide ) => { places.value.array.set( [ x, z, wide, y ], k * 4 ); places.value.needsUpdate = true; };
	function lay( todo ) {

		const to = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(); renderer.getClearColor( ink ); renderer.setClearColor( 0, 0 ); renderer.setRenderTarget( photo );
		for ( const p of todo ) {

			const g = p.mesh.geometry, mine = tiles.get( p ); box.setFromBufferAttribute( g.attributes.position ).applyMatrix4( p.was ); box.getSize( size ); const wide = Math.max( size.x, size.z ) + 0.08 * unit, x = ( box.min.x + box.max.x ) / 2, z = ( box.min.z + box.max.z ) / 2;
			corner.value.set( x - wide / 2, box.min.y, z - wide / 2 ); cell.value = wide / N; tile.value = mine.k; piece.value = p.id; stout.value = Math.min( 1, Math.max( 0.25, p.half * p.scale / ( 0.11 * unit ) ) ); // a small thing carries less
			Object.assign( eye, { left: - wide / 2, right: wide / 2, top: wide / 2, bottom: - wide / 2, near: 0, far: size.y + 0.02 * unit } ); eye.position.set( x, box.max.y + 0.01 * unit, z ); eye.lookAt( x, box.min.y, z ); eye.updateProjectionMatrix();
			model.geometry = g; model.matrixWorld.copy( p.was ); renderer.render( view, eye ); renderer.compute( steps );
			mine.at.copy( p.was ); mine.corner.copy( corner.value ); mine.cell = cell.value; put( mine.k, ...corner.value, cell.value ); due.delete( p );

		}
		renderer.setRenderTarget( to ); renderer.setClearColor( ink, alpha );

	}

	/** gone: the pieces that moved. Their snow goes with them at once; what changes its shape waits its turn in tick() */
	function settle( gone = pieces ) {

		const wearing = pieces.filter( p => p.prop && ! p.glass ); mesh.count = wearing.length; mesh.visible = mesh.count > 0;
		if ( wearing.length !== tiles.size ) { wearing.forEach( ( p, k ) => tiles.set( p, { k, at: new THREE.Matrix4(), corner: new THREE.Vector3(), cell: 1 } ) ); return lay( wearing ); }
		const turned = [];
		for ( const p of wearing ) {

			const mine = tiles.get( p ), now = p.was.elements, then = mine.at.elements;
			if ( gone.includes( p ) ) { if ( now.every( ( v, i ) => i > 11 || Math.abs( v - then[ i ] ) < 1e-5 ) ) put( mine.k, mine.corner.x + now[ 12 ] - then[ 12 ], mine.corner.y + now[ 13 ] - then[ 13 ], mine.corner.z + now[ 14 ] - then[ 14 ], mine.cell ); else turned.push( p ); }
			if ( gone.some( g => g === p || g.at.distanceTo( p.at ) < g.ball * g.scale + p.ball * p.scale + 0.2 * unit ) ) due.add( p );

		}
		if ( turned.length ) lay( turned ); else tick(); // never more than is needed in one frame

	}
	/** every frame: one sheet that is due */
	const tick = () => { for ( const p of due ) return lay( [ p ] ); };
	return { mesh, settle, tick };

}
