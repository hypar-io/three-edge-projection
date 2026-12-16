import { BufferGeometry, DoubleSide, Line3, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import { MeshBVH, SAH } from 'three-mesh-bvh';
import * as entry from '../src/index.js';
import { trimHiddenLines as deepTrimHiddenLines } from '../src/utils/trimHiddenLines.js';
import { LineObjectsBVH } from '../src/utils/LineObjectsBVH.js';
import { bvhcastEdges } from '../src/utils/bvhcastEdges.js';
import { overlapsToLines } from '../src/utils/overlapUtils.js';

describe( 'package exports and deep utility imports', () => {

	it( 'exports trimHiddenLines from the package entry and leaves internal utilities on deep imports.', () => {

		expect( entry.trimHiddenLines ).toBe( deepTrimHiddenLines );
		expect( entry.simplifyPolygon ).toBeUndefined();
		expect( entry.LineObjectsBVH ).toBeUndefined();
		expect( entry.bvhcastEdges ).toBeUndefined();
		expect( entry.overlapsToLines ).toBeUndefined();
		expect( entry.ScanlineQueue ).toBeUndefined();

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
		const edgesBvh = new LineObjectsBVH( [ line ], { maxLeafSize: 10, strategy: SAH } );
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
