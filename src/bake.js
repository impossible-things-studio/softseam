// Any closed mesh -> a small grid that knows, at every cell, how far the skin is and which way is out.
// Baked once, in the mesh's own space, so the piece can still move, turn and be scaled evenly.
// 1. near the skin: exact distance from each triangle to the cells around it
// 2. further out: a cell tries its neighbours' nearest triangle (swept in all 8 directions)
// 3. inside or outside: count the skins crossed along x, y and z; two votes out of three win

/** closest squared distance from p to triangle abc (Christer Ericson, Real-Time Collision Detection, 5.1.5) */
function dist2( T, o, px, py, pz, weights ) {

	const ax = T[ o ], ay = T[ o + 1 ], az = T[ o + 2 ];
	const abx = T[ o + 3 ] - ax, aby = T[ o + 4 ] - ay, abz = T[ o + 5 ] - az;
	const acx = T[ o + 6 ] - ax, acy = T[ o + 7 ] - ay, acz = T[ o + 8 ] - az;
	const apx = px - ax, apy = py - ay, apz = pz - az;
	const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
	let v = 0, w = 0;

	if ( d1 > 0 || d2 > 0 ) {

		const bpx = apx - abx, bpy = apy - aby, bpz = apz - abz;
		const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
		const cpx = apx - acx, cpy = apy - acy, cpz = apz - acz;
		const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
		const va = d3 * d6 - d5 * d4, vb = d5 * d2 - d1 * d6, vc = d1 * d4 - d3 * d2;

		if ( d3 >= 0 && d4 <= d3 ) v = 1;
		else if ( d6 >= 0 && d5 <= d6 ) w = 1;
		else if ( vc <= 0 && d1 >= 0 && d3 <= 0 ) v = d1 / ( d1 - d3 );
		else if ( vb <= 0 && d2 >= 0 && d6 <= 0 ) w = d2 / ( d2 - d6 );
		else if ( va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0 ) {

			w = ( d4 - d3 ) / ( d4 - d3 + d5 - d6 ); v = 1 - w;

		} else {

			const k = 1 / ( va + vb + vc ); v = vb * k; w = vc * k;

		}

	}

	if ( weights ) { weights[ 0 ] = 1 - v - w; weights[ 1 ] = v; weights[ 2 ] = w; }
	const x = apx - abx * v - acx * w, y = apy - aby * v - acy * w, z = apz - abz * v - acz * w;
	return x * x + y * y + z * z;

}

/** geometry: a closed BufferGeometry. res: cells a side. Returns { res, min, size, data } with data = [ out.x, out.y, out.z, distance ] per cell */
export function bake( geometry, res = 40, { surfaceUV = false } = {} ) {

	const pos = geometry.getAttribute( 'position' ), index = geometry.index, n = ( index ? index.count : pos.count ) / 3;
	const T = new Float32Array( n * 9 ), lo = [ Infinity, Infinity, Infinity ], hi = [ - Infinity, - Infinity, - Infinity ];

	for ( let i = 0; i < n * 3; i ++ ) {

		const k = index ? index.getX( i ) : i;
		[ pos.getX( k ), pos.getY( k ), pos.getZ( k ) ].forEach( ( v, a ) => { T[ i * 3 + a ] = v; lo[ a ] = Math.min( lo[ a ], v ); hi[ a ] = Math.max( hi[ a ], v ); } );

	}

	const pad = 0.2 * Math.max( hi[ 0 ] - lo[ 0 ], hi[ 1 ] - lo[ 1 ], hi[ 2 ] - lo[ 2 ] );
	const min = lo.map( v => v - pad ), size = hi.map( ( v, a ) => v + pad - min[ a ] ), cell = size.map( v => v / res );
	const at = ( a, i ) => min[ a ] + ( i + 0.5 ) * cell[ a ], id = ( i, j, k ) => i + res * ( j + res * k );
	const D = new Float32Array( res ** 3 ).fill( Infinity ), near = new Int32Array( res ** 3 ).fill( - 1 );
	const offer = ( c, t, i, j, k ) => { const d = dist2( T, t * 9, at( 0, i ), at( 1, j ), at( 2, k ) ); if ( d < D[ c ] ) { D[ c ] = d; near[ c ] = t; } };

	for ( let t = 0; t < n; t ++ ) {

		const a = [], b = [];
		for ( let x = 0; x < 3; x ++ ) {

			const p = T[ t * 9 + x ], q = T[ t * 9 + 3 + x ], r = T[ t * 9 + 6 + x ];
			a[ x ] = Math.max( 0, Math.floor( ( Math.min( p, q, r ) - min[ x ] ) / cell[ x ] - 1.5 ) );
			b[ x ] = Math.min( res - 1, Math.ceil( ( Math.max( p, q, r ) - min[ x ] ) / cell[ x ] + 0.5 ) );

		}

		for ( let k = a[ 2 ]; k <= b[ 2 ]; k ++ ) for ( let j = a[ 1 ]; j <= b[ 1 ]; j ++ ) for ( let i = a[ 0 ]; i <= b[ 0 ]; i ++ ) offer( id( i, j, k ), t, i, j, k );

	}

	for ( let s = 0; s < 8; s ++ ) {

		const dir = [ s & 1, s & 2, s & 4 ].map( v => v ? - 1 : 1 ), run = d => Array.from( { length: res }, ( _, i ) => d > 0 ? i : res - 1 - i );
		const X = run( dir[ 0 ] ), Y = run( dir[ 1 ] ), Z = run( dir[ 2 ] );

		for ( const k of Z ) for ( const j of Y ) for ( const i of X ) {

			const c = id( i, j, k );
			for ( let m = 1; m < 8; m ++ ) {

				const x = i - ( m & 1 ? dir[ 0 ] : 0 ), y = j - ( m & 2 ? dir[ 1 ] : 0 ), z = k - ( m & 4 ? dir[ 2 ] : 0 );
				if ( x < 0 || y < 0 || z < 0 || x >= res || y >= res || z >= res ) continue;
				const t = near[ id( x, y, z ) ]; if ( t >= 0 && t !== near[ c ] ) offer( c, t, i, j, k );

			}

		}

	}

	const votes = new Uint8Array( res ** 3 );
	for ( let a = 0; a < 3; a ++ ) {

		const u = ( a + 1 ) % 3, v = ( a + 2 ) % 3, hits = Array.from( { length: res * res }, () => [] );

		for ( let t = 0; t < n; t ++ ) {

			const o = t * 9, au = T[ o + u ], av = T[ o + v ], bu = T[ o + 3 + u ], bv = T[ o + 3 + v ], cu = T[ o + 6 + u ], cv = T[ o + 6 + v ];
			const area = ( bu - au ) * ( cv - av ) - ( bv - av ) * ( cu - au ); if ( area === 0 ) continue;
			const first = ( x, l ) => Math.max( 0, Math.ceil( ( x - min[ l ] ) / cell[ l ] - 0.5 ) ), last = ( x, l ) => Math.min( res - 1, Math.floor( ( x - min[ l ] ) / cell[ l ] - 0.5 ) );

			for ( let j = first( Math.min( av, bv, cv ), v ); j <= last( Math.max( av, bv, cv ), v ); j ++ ) for ( let i = first( Math.min( au, bu, cu ), u ); i <= last( Math.max( au, bu, cu ), u ); i ++ ) {

				const pu = at( u, i ) + 1e-7 * size[ u ], pv = at( v, j ) + 1.7e-7 * size[ v ]; // a hair off the grid: a ray through an edge would count twice
				const w1 = ( ( pu - au ) * ( cv - av ) - ( pv - av ) * ( cu - au ) ) / area, w2 = ( ( bu - au ) * ( pv - av ) - ( bv - av ) * ( pu - au ) ) / area;
				if ( w1 >= 0 && w2 >= 0 && w1 + w2 < 1 ) hits[ j * res + i ].push( T[ o + a ] * ( 1 - w1 - w2 ) + T[ o + 3 + a ] * w1 + T[ o + 6 + a ] * w2 );

			}

		}

		const c = [ 0, 0, 0 ];
		for ( let j = 0; j < res; j ++ ) for ( let i = 0; i < res; i ++ ) {

			const h = hits[ j * res + i ]; if ( h.length === 0 ) continue; h.sort( ( x, y ) => x - y );
			for ( let k = 0, q = 0; k < res; k ++ ) { while ( q < h.length && h[ q ] < at( a, k ) ) q ++; if ( q & 1 ) { c[ a ] = k; c[ u ] = i; c[ v ] = j; votes[ id( c[ 0 ], c[ 1 ], c[ 2 ] ) ] ++; } }

		}

	}

	for ( let c = 0; c < D.length; c ++ ) D[ c ] = Math.sqrt( D[ c ] ) * ( votes[ c ] >= 2 ? - 1 : 1 );

	const data = new Float32Array( res ** 3 * 4 ), clip = i => Math.min( res - 1, Math.max( 0, i ) );
	for ( let k = 0; k < res; k ++ ) for ( let j = 0; j < res; j ++ ) for ( let i = 0; i < res; i ++ ) {

		const g = [ D[ id( clip( i + 1 ), j, k ) ] - D[ id( clip( i - 1 ), j, k ) ], D[ id( i, clip( j + 1 ), k ) ] - D[ id( i, clip( j - 1 ), k ) ], D[ id( i, j, clip( k + 1 ) ) ] - D[ id( i, j, clip( k - 1 ) ) ] ];
		g.forEach( ( v, a ) => { g[ a ] = v / cell[ a ]; } );
		const l = Math.hypot( ...g ) || 1; data.set( [ g[ 0 ] / l, g[ 1 ] / l, g[ 2 ] / l, D[ id( i, j, k ) ] ], id( i, j, k ) * 4 );

	}

	const result = { res, min, size, data };
	if ( surfaceUV ) {

		// Per-voxel nearest point in the original UV chart. Resolve colour
		// before trilinear filtering so unrelated UV islands never interpolate.
		const uv = geometry.getAttribute( 'uv' ), weights = new Float64Array( 3 );
		if ( ! uv ) throw new Error( 'softseam: surfaceUV requires texture coordinates' );
		const coords = new Float32Array( res ** 3 * 2 );
		for ( let k = 0; k < res; k ++ ) for ( let j = 0; j < res; j ++ ) for ( let i = 0; i < res; i ++ ) {

			const c = id( i, j, k ), t = near[ c ];
			dist2( T, t * 9, at( 0, i ), at( 1, j ), at( 2, k ), weights );
			for ( let v = 0; v < 3; v ++ ) {

				const vertex = index ? index.getX( 3 * t + v ) : 3 * t + v;
				coords[ 2 * c ] += weights[ v ] * uv.getX( vertex );
				coords[ 2 * c + 1 ] += weights[ v ] * uv.getY( vertex );

			}

		}
		result.surfaceUV = coords;

	}
	return result;

}
