/** @import { Line3 } from 'three' */
import { BVH } from 'three-mesh-bvh';

/**
 * Bounding volume hierarchy over 3D line segments with vertically extended bounds
 * for querying occluding triangles above each segment along the Y axis.
 */
export class LineObjectsBVH extends BVH {

	/**
	 * Line segments stored in this BVH.
	 * @type {Array<Line3>}
	 */
	get lines() {

		return this.primitiveBuffer;

	}

	/**
	 * @param {Array<Line3>} lines Line segments to index.
	 * @param {Object} [options={}] BVH construction options.
	 * @param {number} [options.heightOffset=1e3] Vertical Y-axis extension added to each segment's max bound.
	 */
	constructor( lines, options = {} ) {

		super( options );

		this.primitiveBuffer = lines;
		this.primitiveBufferStride = 1;

		this.heightOffset = options.heightOffset ?? 1e3;
		this.init( options );

	}

	writePrimitiveBounds( i, targetBuffer, writeOffset ) {

		const { primitiveBuffer, heightOffset } = this;
		const { start, end } = primitiveBuffer[ i ];

		targetBuffer[ writeOffset + 0 ] = Math.min( start.x, end.x );
		targetBuffer[ writeOffset + 1 ] = Math.min( start.y, end.y );
		targetBuffer[ writeOffset + 2 ] = Math.min( start.z, end.z );

		targetBuffer[ writeOffset + 3 ] = Math.max( start.x, end.x );
		targetBuffer[ writeOffset + 4 ] = Math.max( start.y, end.y ) + heightOffset;
		targetBuffer[ writeOffset + 5 ] = Math.max( start.z, end.z );

	}

	getRootRanges() {

		return [ { offset: 0, count: this.primitiveBuffer.length } ];

	}

}
