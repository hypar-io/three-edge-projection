import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Clipper, FillRule, Paths64 } from 'clipper2-js';
import {
	BoxGeometry,
	BufferAttribute,
	BufferGeometry,
	CircleGeometry,
	Matrix4,
	Quaternion,
	Triangle,
	Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
	OUTPUT_BOTH,
	OUTPUT_LINE_SEGMENTS,
	OUTPUT_MESH,
	SilhouetteGenerator,
} from '../src/index.js';

const __dirname = fileURLToPath( new URL( '.', import.meta.url ) );

function runGenerator( generator, geometry, options = {} ) {

	const task = generator.generate( geometry, options );
	let result = task.next();
	while ( ! result.done ) {

		result = task.next();

	}

	return result.value;

}

function signedArea( points ) {

	let area = 0;
	for ( let i = 0; i < points.length; i ++ ) {

		const p0 = points[ i ];
		const p1 = points[ ( i + 1 ) % points.length ];
		area += p0.x * p1.y - p1.x * p0.y;

	}

	return area / 2;

}

function pathsBounds( paths ) {

	let minX = Infinity;
	let maxX = - Infinity;
	let minY = Infinity;
	let maxY = - Infinity;
	for ( const loop of paths ) {

		for ( const p of loop ) {

			if ( p.x < minX ) minX = p.x;
			if ( p.x > maxX ) maxX = p.x;
			if ( p.y < minY ) minY = p.y;
			if ( p.y > maxY ) maxY = p.y;

		}

	}

	return { minX, maxX, minY, maxY };

}

function makeNonIndexedBox( w, h, d, tx = 0, ty = 0, tz = 0 ) {

	const geom = new BoxGeometry( w, h, d ).toNonIndexed();
	geom.translate( tx, ty, tz );
	for ( const key in geom.attributes ) {

		if ( key !== 'position' ) {

			geom.deleteAttribute( key );

		}

	}

	return geom;

}

/** Reference one-at-a-time union matching the pre-pairwise algorithm. */
function referenceSequentialUnion( geometry, intScalar = 1e9 ) {

	const power = Math.log10( intScalar );
	const extend = Math.pow( 10, - ( power - 2 ) );
	const index = geometry.index;
	const posAttr = geometry.attributes.position;
	const triCount = index ? index.count / 3 : posAttr.count / 3;
	const tri = new Triangle();
	const normal = new Vector3();
	const center = new Vector3();
	const vec = new Vector3();
	const up = new Vector3( 0, 1, 0 );

	let overallPath = null;
	for ( let ti = 0; ti < triCount; ti ++ ) {

		let i0 = ti * 3;
		let i1 = i0 + 1;
		let i2 = i0 + 2;
		if ( index ) {

			i0 = index.getX( i0 );
			i1 = index.getX( i1 );
			i2 = index.getX( i2 );

		}

		tri.a.fromBufferAttribute( posAttr, i0 );
		tri.b.fromBufferAttribute( posAttr, i1 );
		tri.c.fromBufferAttribute( posAttr, i2 );
		tri.getNormal( normal );
		if ( normal.dot( up ) < 0 ) continue;

		tri.a.y = tri.b.y = tri.c.y = 0;
		if ( tri.getArea() < 1e-8 ) continue;

		center.copy( tri.a ).add( tri.b ).add( tri.c ).multiplyScalar( 1 / 3 );
		for ( const v of [ tri.a, tri.b, tri.c ] ) {

			vec.subVectors( v, center ).normalize();
			v.addScaledVector( vec, extend );

		}

		const path = new Paths64();
		path.push( Clipper.makePath( [
			tri.a.x * intScalar, tri.a.z * intScalar,
			tri.b.x * intScalar, tri.b.z * intScalar,
			tri.c.x * intScalar, tri.c.z * intScalar,
		] ) );

		overallPath = overallPath === null ? path : Clipper.Union( overallPath, path, FillRule.NonZero );

	}

	return ( overallPath ?? [] ).map( loop => loop.map( p => ( { x: p.x / intScalar, y: p.y / intScalar } ) ) );

}

async function loadGlbGeometry( glbPath ) {

	const io = new NodeIO()
		.registerExtensions( [ ...KHRONOS_EXTENSIONS, EXTMeshoptCompression ] )
		.registerDependencies( { 'meshopt.decoder': MeshoptDecoder } );
	const doc = await io.read( glbPath );
	const geoms = [];
	const t = new Vector3();
	const q = new Quaternion();
	const s = new Vector3();

	const compose = node => {

		const m = node.getMatrix();
		if ( m ) return new Matrix4().fromArray( m );
		t.fromArray( node.getTranslation() ?? [ 0, 0, 0 ] );
		q.fromArray( node.getRotation() ?? [ 0, 0, 0, 1 ] );
		s.fromArray( node.getScale() ?? [ 1, 1, 1 ] );
		return new Matrix4().compose( t, q, s );

	};

	const walk = ( node, parentMatrix ) => {

		const worldMatrix = new Matrix4().multiplyMatrices( parentMatrix, compose( node ) );
		const mesh = node.getMesh();
		if ( mesh ) {

			for ( const prim of mesh.listPrimitives() ) {

				const posAttr = prim.getAttribute( 'POSITION' );
				if ( ! posAttr ) continue;
				const g = new BufferGeometry();
				const count = posAttr.getCount();
				const positions = new Float32Array( count * 3 );
				const el = [ 0, 0, 0 ];
				for ( let i = 0; i < count; i ++ ) {

					posAttr.getElement( i, el );
					positions[ i * 3 ] = el[ 0 ];
					positions[ i * 3 + 1 ] = el[ 1 ];
					positions[ i * 3 + 2 ] = el[ 2 ];

				}

				g.setAttribute( 'position', new BufferAttribute( positions, 3, false ) );
				const idxAttr = prim.getIndices();
				if ( idxAttr ) {

					const arr = idxAttr.getArray();
					if ( arr && arr.length > 0 ) {

						g.setIndex( new BufferAttribute( new Uint32Array( arr ), 1 ) );

					}

				}

				g.applyMatrix4( worldMatrix );
				geoms.push( g );

			}

		}

		for ( const child of node.listChildren() ) {

			walk( child, worldMatrix );

		}

	};

	for ( const scene of doc.getRoot().listScenes() ) {

		for ( const child of scene.listChildren() ) {

			walk( child, new Matrix4() );

		}

	}

	const merged = mergeGeometries( geoms, false );
	geoms.forEach( g => g.dispose() );
	return merged;

}

describe( 'SilhouetteGenerator', () => {

	it( 'produces the same outline as one-at-a-time union on a small multi-box mesh.', () => {

		const mesh = mergeGeometries( [
			makeNonIndexedBox( 2, 1, 1, 0, 0, 0 ),
			makeNonIndexedBox( 1, 2, 2, 1, 0.5, 0.5 ),
			makeNonIndexedBox( 1, 0.5, 1, - 0.75, 0.25, - 0.5 ),
		], false );

		const generator = new SilhouetteGenerator();
		generator.iterationTime = Infinity;
		const result = runGenerator( generator, mesh );
		const pairwisePaths = result.userData.silhouettePaths;
		const sequentialPaths = referenceSequentialUnion( mesh );

		expect( pairwisePaths ).toHaveLength( sequentialPaths.length );

		const pairwiseArea = pairwisePaths.reduce( ( sum, loop ) => sum + signedArea( loop ), 0 );
		const sequentialArea = sequentialPaths.reduce( ( sum, loop ) => sum + signedArea( loop ), 0 );
		expect( pairwiseArea ).toBeCloseTo( sequentialArea, 5 );

		const pairwiseBounds = pathsBounds( pairwisePaths );
		const sequentialBounds = pathsBounds( sequentialPaths );
		expect( pairwiseBounds.minX ).toBeCloseTo( sequentialBounds.minX, 5 );
		expect( pairwiseBounds.maxX ).toBeCloseTo( sequentialBounds.maxX, 5 );
		expect( pairwiseBounds.minY ).toBeCloseTo( sequentialBounds.minY, 5 );
		expect( pairwiseBounds.maxY ).toBeCloseTo( sequentialBounds.maxY, 5 );

	} );

	it( 'produces a valid CCW silhouette for a single upward-facing triangle.', () => {

		const geom = new BufferGeometry();
		// Upward-facing triangle (+Y normal)
		geom.setAttribute( 'position', new BufferAttribute( new Float32Array( [
			0, 0, 0,
			0, 0, 1,
			1, 0, 0,
		] ), 3 ) );

		const generator = new SilhouetteGenerator();
		const mesh = runGenerator( generator, geom );
		const paths = mesh.userData.silhouettePaths;

		expect( paths ).toHaveLength( 1 );
		expect( signedArea( paths[ 0 ] ) ).toBeCloseTo( 0.5, 5 );
		expect( mesh.index.count ).toBeGreaterThan( 0 );

	} );

	it( 'preserves holes as opposite-winding loops.', () => {

		// Hollow 4x4 square frame with a 2x2 center cutout
		const frame = mergeGeometries( [
			makeNonIndexedBox( 4, 1, 1, 0, 0, - 1.5 ),
			makeNonIndexedBox( 4, 1, 1, 0, 0, 1.5 ),
			makeNonIndexedBox( 1, 1, 4, - 1.5, 0, 0 ),
			makeNonIndexedBox( 1, 1, 4, 1.5, 0, 0 ),
		], false );

		const generator = new SilhouetteGenerator();
		generator.iterationTime = Infinity;
		const result = runGenerator( generator, frame );
		const paths = result.userData.silhouettePaths;

		expect( paths ).toHaveLength( 2 );
		const areas = paths.map( signedArea ).sort( ( a, b ) => b - a );
		expect( areas[ 0 ] ).toBeCloseTo( 16, 4 );
		expect( areas[ 1 ] ).toBeCloseTo( - 4, 4 );

	} );

	it( 'respects doubleSided, output modes, sortTriangles, and simplifyTolerance.', () => {

		// Downward-facing triangle (-Y normal)
		const downward = new BufferGeometry();
		downward.setAttribute( 'position', new BufferAttribute( new Float32Array( [
			0, 0, 0,
			1, 0, 0,
			0, 0, 1,
		] ), 3 ) );

		const singleSided = new SilhouetteGenerator();
		const emptyResult = runGenerator( singleSided, downward );
		expect( emptyResult.userData.silhouettePaths ).toEqual( [] );
		expect( emptyResult.index.count ).toBe( 0 );

		const doubleSided = new SilhouetteGenerator();
		doubleSided.doubleSided = true;
		const dsResult = runGenerator( doubleSided, downward );
		expect( dsResult.userData.silhouettePaths ).toHaveLength( 1 );
		expect( signedArea( dsResult.userData.silhouettePaths[ 0 ] ) ).toBeCloseTo( 0.5, 5 );

		// Circle rotated onto XZ plane to verify output modes, sortTriangles, and simplifyTolerance
		const circle = new CircleGeometry( 1, 64 );
		circle.rotateX( - Math.PI / 2 );

		const genBoth = new SilhouetteGenerator();
		genBoth.output = OUTPUT_BOTH;
		genBoth.sortTriangles = true;
		genBoth.iterationTime = Infinity;
		const [ meshGeom, lineGeom ] = runGenerator( genBoth, circle );
		expect( meshGeom.index.count ).toBeGreaterThan( 0 );
		expect( lineGeom.attributes.position.count ).toBeGreaterThan( 0 );
		expect( meshGeom.userData.silhouettePaths ).toHaveLength( 1 );
		expect( lineGeom.userData.silhouettePaths ).toEqual( meshGeom.userData.silhouettePaths );

		const rawPoints = meshGeom.userData.silhouettePaths[ 0 ].length;
		const rawArea = signedArea( meshGeom.userData.silhouettePaths[ 0 ] );

		const genSimplified = new SilhouetteGenerator();
		genSimplified.output = OUTPUT_LINE_SEGMENTS;
		genSimplified.simplifyTolerance = 0.01;
		genSimplified.iterationTime = Infinity;
		const simplifiedGeom = runGenerator( genSimplified, circle );
		const simplifiedPaths = simplifiedGeom.userData.silhouettePaths;
		expect( simplifiedPaths ).toHaveLength( 1 );
		expect( simplifiedPaths[ 0 ].length ).toBeLessThan( rawPoints );
		expect( signedArea( simplifiedPaths[ 0 ] ) ).toBeCloseTo( rawArea, 1 );

	} );

	it( 'handles empty and vertical-only geometry without throwing.', () => {

		const empty = new BufferGeometry();
		empty.setAttribute( 'position', new BufferAttribute( new Float32Array( 0 ), 3 ) );

		const vertical = new BufferGeometry();
		vertical.setAttribute( 'position', new BufferAttribute( new Float32Array( [
			0, 0, 0,
			0, 1, 0,
			1, 1, 0,
		] ), 3 ) );

		for ( const output of [ OUTPUT_MESH, OUTPUT_LINE_SEGMENTS, OUTPUT_BOTH ] ) {

			const gen = new SilhouetteGenerator();
			gen.output = output;
			const resEmpty = runGenerator( gen, empty );
			const resVert = runGenerator( gen, vertical );
			const sample = Array.isArray( resEmpty ) ? resEmpty[ 0 ] : resEmpty;
			const sampleVert = Array.isArray( resVert ) ? resVert[ 0 ] : resVert;
			expect( sample.userData.silhouettePaths ).toEqual( [] );
			expect( sampleVert.userData.silhouettePaths ).toEqual( [] );

		}

	} );

	it( 'yields valid progress handles and invokes unionPaths N - 1 times for N triangles.', () => {

		// 16-segment circle = 16 upward triangles -> 15 pairwise unions
		const circle = new CircleGeometry( 1, 16 );
		circle.rotateX( - Math.PI / 2 );

		const generator = new SilhouetteGenerator();
		generator.iterationTime = 0;
		let unionCalls = 0;
		const baseUnion = generator.unionPaths.bind( generator );
		generator.unionPaths = ( a, b ) => {

			unionCalls ++;
			return baseUnion( a, b );

		};

		const progressValues = [];
		const result = runGenerator( generator, circle, {
			onProgress: ( progress, handle ) => {

				progressValues.push( progress );
				expect( handle.getPolygons().length ).toBeGreaterThan( 0 );
				expect( handle.getGeometry() ).toBeDefined();

			},
		} );

		expect( unionCalls ).toBe( 15 );
		expect( progressValues.length ).toBeGreaterThan( 0 );
		for ( let i = 1; i < progressValues.length; i ++ ) {

			expect( progressValues[ i ] ).toBeGreaterThanOrEqual( progressValues[ i - 1 ] );

		}

		expect( result.userData.silhouettePaths ).toHaveLength( 1 );
		const expectedArea = 8 * Math.sin( Math.PI / 8 );
		expect( signedArea( result.userData.silhouettePaths[ 0 ] ) ).toBeCloseTo( expectedArea, 4 );

	} );

	it( 'generates a silhouette for test/Potted_Tree.glb with pairwise union.', async () => {

		const glbPath = join( __dirname, 'Potted_Tree.glb' );
		const geometry = await loadGlbGeometry( glbPath );
		geometry.computeBoundingBox();

		const generator = new SilhouetteGenerator();
		generator.output = OUTPUT_LINE_SEGMENTS;
		generator.simplifyTolerance = 0.001;
		generator.iterationTime = Infinity;

		const result = runGenerator( generator, geometry );
		const paths = result.userData.silhouettePaths;

		expect( paths.length ).toBeGreaterThan( 0 );
		const totalArea = paths.reduce( ( sum, loop ) => sum + signedArea( loop ), 0 );
		expect( totalArea ).toBeGreaterThan( 0 );

		const bounds = pathsBounds( paths );
		expect( bounds.minX ).toBeCloseTo( geometry.boundingBox.min.x, 1 );
		expect( bounds.maxX ).toBeCloseTo( geometry.boundingBox.max.x, 1 );
		expect( bounds.minY ).toBeCloseTo( geometry.boundingBox.min.z, 1 );
		expect( bounds.maxY ).toBeCloseTo( geometry.boundingBox.max.z, 1 );

		geometry.dispose();
		result.dispose();

	}, 60_000 );

} );
