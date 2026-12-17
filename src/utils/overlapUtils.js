import { Line3 } from 'three';

const _line = /* @__PURE__ */ new Line3();

/**
 * Converts a sorted, compressed list of occluded parameter intervals `[t0, t1]` along a line
 * into visible (or hidden, when `invert` is `true`) 3D segment buffers `[x0, y0, z0, x1, y1, z1]`.
 * @param {Line3} line Source line segment to interpolate along.
 * @param {Array<Array<number>>} overlaps Compressed `[t0, t1]` overlap ranges in `[0, 1]`.
 * @param {boolean} [invert=false] When `true`, emits the overlapped ranges instead of the non-overlapped complement.
 * @param {Array<Float32Array>} [target=[]] Array to append the resulting 6-float segment buffers into.
 * @returns {number} Number of segments appended to `target`.
 */
export function overlapsToLines( line, overlaps, invert = false, target = [] ) {

	// Function assumes the line overlaps are already compressed
	let invOverlaps = [[ 0, 1 ]];
	for ( let i = 0, l = overlaps.length; i < l; i ++ ) {

		const invOverlap = invOverlaps[ i ];
		const overlap = overlaps[ i ];
		invOverlap[ 1 ] = overlap[ 0 ];
		invOverlaps.push( [ overlap[ 1 ], 1 ] );

	}

	if ( invert ) {

		[ overlaps, invOverlaps ] = [ invOverlaps, overlaps ];

	}

	for ( let i = 0, l = invOverlaps.length; i < l; i ++ ) {

		const { start, end } = line;
		_line.start.lerpVectors( start, end, invOverlaps[ i ][ 0 ] );
		_line.end.lerpVectors( start, end, invOverlaps[ i ][ 1 ] );

		target.push( new Float32Array( [
			_line.start.x,
			_line.start.y,
			_line.start.z,

			_line.end.x,
			_line.end.y,
			_line.end.z,
		] ) );

	}

	return invOverlaps.length;

}
