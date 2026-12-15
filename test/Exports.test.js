import { BufferGeometry, DoubleSide, Line3, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import { MeshBVH, SAH } from 'three-mesh-bvh';
import {
	simplifyPolygon,
	LineObjectsBVH,
	bvhcastEdges,
	overlapsToLines,
} from '../src/index.js';
import { simplifyPolygon as deepSimplifyPolygon } from '../src/utils/simplifyPolygon.js';
import { LineObjectsBVH as deepLineObjectsBVH } from '../src/utils/LineObjectsBVH.js';
import { bvhcastEdges as deepBvhcastEdges } from '../src/utils/bvhcastEdges.js';
import { overlapsToLines as deepOverlapsToLines } from '../src/utils/overlapUtils.js';

describe( 'public utility exports', () => {

	it( 're-exports the four utilities from the package entry and preserves deep imports.', () => {

		expect( simplifyPolygon ).toBe( deepSimplifyPolygon );
		expect( LineObjectsBVH ).toBe( deepLineObjectsBVH );
		expect( bvhcastEdges ).toBe( deepBvhcastEdges );
		expect( overlapsToLines ).toBe( deepOverlapsToLines );

	} );

	it( 'simplifyPolygon simplifies collinear points while keeping corners.', () => {

		const points = [
			{ x: 0, y: 0 },
			{ x: 0.5, y: 0.0001 },
			{ x: 1, y: 0 },
			{ x: 1, y: 1 },
		];

		const result = simplifyPolygon( points, 0.01 );
		expect( result ).toEqual( [
			{ x: 0, y: 0 },
			{ x: 1, y: 0 },
			{ x: 1, y: 1 },
		] );

		const short = [ { x: 0, y: 0 }, { x: 1, y: 1 } ];
		expect( simplifyPolygon( short, 0.01 ) ).toEqual( short );

	} );

	it( 'LineObjectsBVH, bvhcastEdges, and overlapsToLines trim lines occluded by a mesh above them.', () => {

		// 2x2 horizontal square at y = 1 covering x in [-1, 1], z in [-1, 1]
		const plane = new PlaneGeometry( 2, 2 );
		plane.rotateX( - Math.PI / 2 );
		plane.translate( 0, 1, 0 );

		const geometry = new BufferGeometry();
		geometry.setAttribute( 'position', plane.getAttribute( 'position' ) );
		geometry.setIndex( plane.getIndex() );

		const bvh = new MeshBVH( geometry, { strategy: SAH } );
		const mesh = new Mesh( geometry, new MeshBasicMaterial( { side: DoubleSide } ) );
		mesh.updateMatrixWorld( true );

		// Line at y = 0 from x = -2 to x = 2 passes underneath [-1, 1]
		const line = new Line3( new Vector3( - 2, 0, 0 ), new Vector3( 2, 0, 0 ) );
		const edgesBvh = new LineObjectsBVH( [ line ], { targetLeafSize: 10, strategy: SAH } );
		expect( edgesBvh.lines ).toHaveLength( 1 );

		const hiddenOverlaps = [[]];
		bvhcastEdges( edgesBvh, bvh, mesh, hiddenOverlaps );

		expect( hiddenOverlaps[ 0 ] ).toHaveLength( 1 );
		expect( hiddenOverlaps[ 0 ][ 0 ][ 0 ] ).toBeCloseTo( 0.25, 5 );
		expect( hiddenOverlaps[ 0 ][ 0 ][ 1 ] ).toBeCloseTo( 0.75, 5 );

		const visibleSegments = [];
		const visibleCount = overlapsToLines( line, hiddenOverlaps[ 0 ], false, visibleSegments );
		expect( visibleCount ).toBe( 2 );
		expect( visibleSegments ).toHaveLength( 2 );
		expect( visibleSegments[ 0 ][ 0 ] ).toBeCloseTo( - 2, 5 );
		expect( visibleSegments[ 0 ][ 3 ] ).toBeCloseTo( - 1, 5 );
		expect( visibleSegments[ 1 ][ 0 ] ).toBeCloseTo( 1, 5 );
		expect( visibleSegments[ 1 ][ 3 ] ).toBeCloseTo( 2, 5 );

		const hiddenSegments = [];
		const hiddenCount = overlapsToLines( line, hiddenOverlaps[ 0 ], true, hiddenSegments );
		expect( hiddenCount ).toBe( 1 );
		expect( hiddenSegments[ 0 ][ 0 ] ).toBeCloseTo( - 1, 5 );
		expect( hiddenSegments[ 0 ][ 3 ] ).toBeCloseTo( 1, 5 );

	} );

} );
