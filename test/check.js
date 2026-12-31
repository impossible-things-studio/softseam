// node test/check.js : the grid of a ball and of a doughnut against the true distance
import assert from 'node:assert/strict';
import { SphereGeometry, TorusGeometry } from 'three';
import { bake } from '../src/bake.js';

for ( const [ name, geometry, truth ] of [
	[ 'ball', new SphereGeometry( 1, 64, 48 ), ( x, y, z ) => Math.hypot( x, y, z ) - 1 ],
	[ 'doughnut', new TorusGeometry( 1, 0.4, 32, 96 ), ( x, y, z ) => Math.hypot( Math.hypot( x, y ) - 1, z ) - 0.4 ],
] ) {

	const t = performance.now(), g = bake( geometry, 32 ), ms = performance.now() - t; let worst = 0;
	for ( let k = 0; k < 32; k ++ ) for ( let j = 0; j < 32; j ++ ) for ( let i = 0; i < 32; i ++ ) {

		const p = [ i, j, k ].map( ( v, a ) => g.min[ a ] + ( v + 0.5 ) * g.size[ a ] / 32 ), d = g.data[ ( i + 32 * ( j + 32 * k ) ) * 4 + 3 ];
		worst = Math.max( worst, Math.abs( d - truth( ...p ) ) );

	}

	assert( worst < 0.01, `${ name }: off by ${ worst }` );
	console.log( `${ name }: worst miss ${ worst.toFixed( 4 ) }, ${ ms.toFixed( 0 ) } ms` );

}
