import { BufferAttribute, BufferGeometry, Line3, Mesh } from 'three';
import { MeshBVH, SAH } from 'three-mesh-bvh';
import { LineObjectsBVH } from './LineObjectsBVH.js';
import { bvhcastEdges } from './bvhcastEdges.js';
import { overlapsToLines } from './overlapUtils.js';

// Lifts a line that lies on a surface just clear of it, as the projection does for mesh edges.
const DEFAULT_LIFT = 1e-6;

/**
 * Returns the parts of a set of line segments that no triangle of a mesh covers when viewed
 * from above (down the -Y axis), as non-indexed line-segment geometry. Use it for lines that
 * are not edges of the mesh, such as a GLB's own line primitives, to draw them beside the
 * `ProjectionGenerator`'s visible mesh edges in a top view.
 *
 * Segments that are vertical (a point from above) are dropped, as are zero-length pieces.
 * Both geometries are read in their own space: no world transform is applied.
 *
 * Building the occluder BVH (`new MeshBVH( triangles )`) mutates `triangles` in place by
 * adding or reordering its index buffer; clone `triangles` first if you need its index
 * untouched.
 * @param {BufferGeometry} lines Line-segment geometry: each consecutive vertex pair is one segment.
 * @param {BufferGeometry} triangles The occluding triangle geometry (its index buffer may be added or reordered in place).
 * @param {Object} [options]
 * @param {number} [options.lift=1e-6] How far each segment is raised before testing, so a line lying on a surface is not hidden by it.
 * @returns {BufferGeometry} The visible parts, always with a `position` attribute (empty when nothing is visible).
 */
export function trimHiddenLines( lines, triangles, options = {} ) {

	const { lift = DEFAULT_LIFT } = options;
	const position = lines.getAttribute( 'position' );
	const edges = [];
	if ( position ) {

		for ( let i = 0; i + 1 < position.count; i += 2 ) {

			const edge = new Line3();
			edge.start.fromBufferAttribute( position, i );
			edge.end.fromBufferAttribute( position, i + 1 );
			edge.start.y += lift;
			edge.end.y += lift;

			// a vertical line is a point from above
			if ( edge.start.x !== edge.end.x || edge.start.z !== edge.end.z ) {

				edges.push( edge );

			}

		}

	}

	if ( edges.length === 0 ) {

		return new BufferGeometry().setAttribute( 'position', new BufferAttribute( new Float32Array( 0 ), 3 ) );

	}

	// building the tree reorders `edges`, so the overlaps are matched up by index afterwards
	const edgesBvh = new LineObjectsBVH( edges, { maxLeafSize: 2, strategy: SAH } );
	const hiddenOverlaps = edges.map( () => [] );
	bvhcastEdges( edgesBvh, new MeshBVH( triangles ), new Mesh( triangles ), hiddenOverlaps );

	// overlapsToLines emits a zero-length piece wherever a hidden range touches a line's end
	const pieces = [];
	edges.forEach( ( edge, i ) => overlapsToLines( edge, hiddenOverlaps[ i ], false, pieces ) );
	const visible = pieces.filter( s => s[ 0 ] !== s[ 3 ] || s[ 1 ] !== s[ 4 ] || s[ 2 ] !== s[ 5 ] );

	const positions = new Float32Array( visible.length * 6 );
	visible.forEach( ( segment, i ) => positions.set( segment, i * 6 ) );
	return new BufferGeometry().setAttribute( 'position', new BufferAttribute( positions, 3 ) );

}
