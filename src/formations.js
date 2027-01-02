import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';

/** Connected components of the active blend contacts. The largest block carries
 * the bedding frame. Each member keeps a local copy so a detached fragment
 * takes the strata it had at the moment of separation with it. */
export function formations( pieces ) {

	const seen = new Set(), result = [];
	for ( const root of pieces ) {

		if ( seen.has( root ) || root.group === null ) continue;
		const members = [ root ];
		seen.add( root );
		let anchor = root, links = 0;
		for ( const a of members ) {

			links += a.links.size;
			if ( a.volume * a.scale ** 3 > anchor.volume * anchor.scale ** 3 ) anchor = a;
			for ( const b of a.links ) if ( ! seen.has( b ) ) {

				seen.add( b );
				members.push( b );

			}

		}
		const frame = anchor.bedding
			? new Matrix4().multiplyMatrices( anchor.was, anchor.bedding )
			: new Matrix4().makeTranslation( anchor.at );
		const at = new Vector3(), q = new Quaternion(), scale = new Vector3();
		frame.decompose( at, q, scale );
		const group = { anchor, members, contacts: links / 2, at, q, scale: scale.x };
		for ( const a of members ) {

			if ( ! a.bedding ) a.bedding = new Matrix4();
			if ( a !== anchor || ! a.formation ) a.bedding.copy( a.was ).invert().multiply( frame );
			a.formation = group;

		}
		result.push( group );

	}
	return result;

}
