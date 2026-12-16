import { Paths64, Clipper, Clipper64, ClipType, FillRule, PathType } from 'clipper2-js';
import { ShapeGeometry, Vector3, Shape, Vector2, Triangle, ShapeUtils, BufferGeometry } from 'three';
import { compressPoints } from './utils/compressPoints.js';
import { ScanlineQueue } from './utils/ScanlineQueue.js';
import { getSizeSortedTriList } from './utils/getSizeSortedTriList.js';
import { getTriCount } from './utils/geometryUtils.js';

const AREA_EPSILON = 1e-8;
const UP_VECTOR = /* @__PURE__ */ new Vector3( 0, 1, 0 );
const _tri = /* @__PURE__ */ new Triangle();
const _normal = /* @__PURE__ */ new Vector3();
const _center = /* @__PURE__ */ new Vector3();
const _vec = /* @__PURE__ */ new Vector3();

function convertPathToGeometry( path, scale ) {

	if ( ! path || path.length === 0 ) {

		return new ShapeGeometry( [] ).rotateX( Math.PI / 2 );

	}

	const vector2s = path.map( points => {

		return points.flatMap( v => new Vector2( v.x / scale, v.y / scale ) );

	} );

	const holesShapes = vector2s
		.filter( p => ShapeUtils.isClockWise( p ) )
		.map( p => new Shape( p ) );

	const solidShapes = vector2s
		.filter( p => ! ShapeUtils.isClockWise( p ) )
		.map( p => {

			const shape = new Shape( p );
			shape.holes = holesShapes;
			return shape;

		} );

	// flip the triangles so they're facing in the right direction
	const result = new ShapeGeometry( solidShapes ).rotateX( Math.PI / 2 );
	result.index.array.reverse();
	return result;

}

function convertPathToLineSegments( path, scale ) {

	if ( ! path || path.length === 0 ) {

		return new BufferGeometry().setFromPoints( [] );

	}

	const arr = [];
	path.forEach( points => {

		for ( let i = 0, l = points.length; i < l; i ++ ) {

			const i1 = ( i + 1 ) % points.length;
			const p0 = points[ i ];
			const p1 = points[ i1 ];
			arr.push(
				new Vector3( p0.x / scale, 0, p0.y / scale ),
				new Vector3( p1.x / scale, 0, p1.y / scale )
			);

		}

	} );

	const result = new BufferGeometry();
	result.setFromPoints( arr );
	return result;

}

function convertPathToPolygons( path, scale ) {

	if ( ! path ) {

		return [];

	}

	return path.map( points => {

		return points.map( point => {

			return {
				x: point.x / scale,
				y: point.y / scale,
			};

		} );

	} );

}

/** @type {number} */
export const OUTPUT_MESH = 0;

/** @type {number} */
export const OUTPUT_LINE_SEGMENTS = 1;

/** @type {number} */
export const OUTPUT_BOTH = 2;

/**
 * @callback SilhouetteProgressCallback
 * @param {number} percent
 */

/**
 * Used for generating a projected silhouette of a geometry using the clipper2-js project. Performing
 * these operations can be extremely slow with more complex geometry and not always yield a stable result.
 */
export class SilhouetteGenerator {

	constructor() {

		/**
		 * How long to spend trimming edges before yielding.
		 * @type {number}
		 */
		this.iterationTime = 30;

		this.intScalar = 1e9;

		/**
		 * If `false` then only the triangles facing upwards are included in the silhouette.
		 * @type {boolean}
		 */
		this.doubleSided = false;

		/**
		 * Whether to sort triangles and project them large-to-small. With pairwise union this
		 * scrambles spatial triangle pairing and is typically slower while producing the same
		 * silhouette, so leaving it `false` is recommended.
		 * @type {boolean}
		 */
		this.sortTriangles = false;

		/**
		 * Whether to output mesh geometry, line segments geometry, or both in an array
		 * ( `[ mesh, line segments ]` ).
		 * @type {number}
		 */
		this.output = OUTPUT_MESH;
		this.simplifyTolerance = null; // Path simplification tolerance in native units (null = disabled)

	}

	/**
	 * Perform a boolean union of two Clipper path sets. Can be overridden to customize
	 * how Clipper64 executes each merge.
	 *
	 * Same result as `Clipper.Union( a, b, FillRule.NonZero )`, but the sweep keeps its
	 * pending heights in a `ScanlineQueue` heap instead of clipper2-js's sorted array, which
	 * re-sorts on every insert and dominates the time on outlines with many points. The heap
	 * goes in through clipper2-js's private `_scanlineList` field; if that field is ever
	 * missing, the stock list is used (`test/ScanlineQueue.test.js` checks that the heap runs).
	 * @param {Paths64} a
	 * @param {Paths64} b
	 * @returns {Paths64}
	 */
	unionPaths( a, b ) {

		const clipper = new Clipper64();
		if ( '_scanlineList' in clipper ) {

			clipper._scanlineList = new ScanlineQueue();

		}

		clipper.addPaths( a, PathType.Subject );
		clipper.addPaths( b, PathType.Clip );

		const result = new Paths64();
		clipper.execute( ClipType.Union, FillRule.NonZero, result );
		return result;

	}

	/**
	 * Generate the silhouette geometry with a promise-style API.
	 * @async
	 * @param {BufferGeometry} geometry
	 * @param {Object} [options]
	 * @param {SilhouetteProgressCallback} [options.onProgress]
	 * @param {AbortSignal} [options.signal]
	 * @returns {BufferGeometry|Array<BufferGeometry>}
	 */
	generateAsync( geometry, options = {} ) {

		return new Promise( ( resolve, reject ) => {

			const { signal } = options;
			const task = this.generate( geometry, options );
			run();

			function run() {

				if ( signal && signal.aborted ) {

					reject( new Error( 'SilhouetteGenerator: Process aborted via AbortSignal.' ) );
					return;

				}

				const result = task.next();
				if ( result.done ) {

					resolve( result.value );

				} else {

					requestAnimationFrame( run );

				}

			}


		} );

	}

	/**
	 * Generate the geometry using a generator function.
	 * @param {BufferGeometry} geometry
	 * @param {Object} [options]
	 * @param {SilhouetteProgressCallback} [options.onProgress]
	 * @yields {void}
	 * @returns {BufferGeometry|Array<BufferGeometry>}
	 */
	*generate( geometry, options = {} ) {

		const { iterationTime, intScalar, doubleSided, output, sortTriangles } = this;
		const { onProgress } = options;
		const power = Math.log10( intScalar );
		const extendMultiplier = Math.pow( 10, - ( power - 2 ) );

		const index = geometry.index;
		const posAttr = geometry.attributes.position;
		const triCount = getTriCount( geometry );
		let overallPath = null;
		// Power-of-two carry slots keep peak buffered paths at O(log N) while executing
		// the same balanced pairwise union tree as a level-by-level merge.
		const slots = [];
		let cachedPreview = null;
		let inFinalFold = false;

		const triList = sortTriangles ?
			getSizeSortedTriList( geometry ) :
			new Array( triCount ).fill().map( ( v, i ) => i );

		const getActivePaths = () => {

			if ( overallPath !== null ) {

				return overallPath;

			}

			if ( cachedPreview !== null ) {

				return cachedPreview;

			}

			let preview = null;
			let top = - 1;
			for ( let j = 0; j < slots.length; j ++ ) {

				const slot = slots[ j ];
				if ( ! slot ) continue;
				preview = preview === null ? slot : this.unionPaths( preview, slot );
				if ( ! inFinalFold ) {

					slots[ j ] = null;
					top = j;

				}

			}

			if ( ! inFinalFold && preview !== null ) {

				slots[ top ] = preview;

			}

			cachedPreview = preview ?? new Paths64();
			return cachedPreview;

		};

		const handle = {

			getGeometry() {

				const activePath = getActivePaths();
				if ( output === OUTPUT_MESH ) {

					return convertPathToGeometry( activePath, intScalar );

				} else if ( output === OUTPUT_LINE_SEGMENTS ) {

					return convertPathToLineSegments( activePath, intScalar );

				} else {

					return [
						convertPathToGeometry( activePath, intScalar ),
						convertPathToLineSegments( activePath, intScalar ),
					];

				}

			},
			getPolygons() {

				return convertPathToPolygons( getActivePaths(), intScalar );

			}

		};

		let time = performance.now();
		for ( let ti = 0; ti < triCount; ti ++ ) {

			const i = triList[ ti ] * 3;
			let i0 = i + 0;
			let i1 = i + 1;
			let i2 = i + 2;
			if ( index ) {

				i0 = index.getX( i0 );
				i1 = index.getX( i1 );
				i2 = index.getX( i2 );

			}

			// get the triangle
			const { a, b, c } = _tri;
			a.fromBufferAttribute( posAttr, i0 );
			b.fromBufferAttribute( posAttr, i1 );
			c.fromBufferAttribute( posAttr, i2 );
			if ( ! doubleSided ) {

				_tri.getNormal( _normal );
				if ( _normal.dot( UP_VECTOR ) < 0 ) {

					continue;

				}

			}

			// flatten the triangle
			a.y = 0;
			b.y = 0;
			c.y = 0;

			if ( _tri.getArea() < AREA_EPSILON ) {

				continue;

			}

			// expand the triangle by a small degree to ensure overlap
			_center
				.copy( a )
				.add( b )
				.add( c )
				.multiplyScalar( 1 / 3 );

			_vec.subVectors( a, _center ).normalize();
			a.addScaledVector( _vec, extendMultiplier );

			_vec.subVectors( b, _center ).normalize();
			b.addScaledVector( _vec, extendMultiplier );

			_vec.subVectors( c, _center ).normalize();
			c.addScaledVector( _vec, extendMultiplier );

			// wind each projected triangle counter-clockwise in (x, z)
			const signedArea = ( b.x - a.x ) * ( c.z - a.z ) - ( b.z - a.z ) * ( c.x - a.x );
			const coords = signedArea < 0 ?
				[
					a.x * intScalar, a.z * intScalar,
					c.x * intScalar, c.z * intScalar,
					b.x * intScalar, b.z * intScalar,
				] :
				[
					a.x * intScalar, a.z * intScalar,
					b.x * intScalar, b.z * intScalar,
					c.x * intScalar, c.z * intScalar,
				];

			let cur = new Paths64();
			cur.push( Clipper.makePath( coords ) );

			let level = 0;
			while ( slots[ level ] ) {

				cur = this.unionPaths( slots[ level ], cur );
				slots[ level ] = null;
				level ++;

			}

			slots[ level ] = cur;
			cachedPreview = null;

			const delta = performance.now() - time;
			if ( delta > iterationTime ) {

				if ( onProgress ) {

					onProgress( ( ti + 1 ) / ( triCount + 1 ), handle );

				}

				yield;
				time = performance.now();

			}

		}

		// Fold remaining power-of-two slots from smallest to largest into one outline
		inFinalFold = true;
		let activeSlotCount = 0;
		for ( let i = 0; i < slots.length; i ++ ) {

			if ( slots[ i ] ) activeSlotCount ++;

		}

		const finalMerges = Math.max( 0, activeSlotCount - 1 );
		let completedFinalMerges = 0;
		let acc = null;
		for ( let i = 0; i < slots.length; i ++ ) {

			const slot = slots[ i ];
			if ( ! slot ) continue;

			slots[ i ] = null;
			if ( acc === null ) {

				acc = slot;

			} else {

				acc = this.unionPaths( acc, slot );
				completedFinalMerges ++;

			}

			slots[ i ] = acc;
			cachedPreview = null;

			if ( completedFinalMerges > 0 ) {

				const delta = performance.now() - time;
				if ( delta > iterationTime ) {

					if ( onProgress ) {

						const progress = ( triCount + completedFinalMerges / finalMerges ) / ( triCount + 1 );
						onProgress( progress, handle );

					}

					yield;
					time = performance.now();

				}

			}

			slots[ i ] = null;

		}

		overallPath = acc ?? new Paths64();

		// final compression pass to clean up duplicate and collinear points
		overallPath.forEach( path => compressPoints( path ) );

		// apply closed-ring path simplification if enabled
		if ( this.simplifyTolerance !== null && this.simplifyTolerance > 0 ) {

			const toleranceInIntSpace = this.simplifyTolerance * intScalar;
			const simplifiedPaths = new Paths64();
			for ( let i = 0; i < overallPath.length; i ++ ) {

				const originalPath = overallPath[ i ];
				if ( originalPath.length > 2 ) {

					const origArea = Clipper.area( originalPath );
					const simplified = Clipper.simplifyPath( originalPath, toleranceInIntSpace, true );
					if ( simplified.length > 2 ) {

						const simpArea = Clipper.area( simplified );
						if ( ( origArea > 0 && simpArea > 0 ) || ( origArea < 0 && simpArea < 0 ) ) {

							simplifiedPaths.push( simplified );

						}

					}

				}

			}

			overallPath = simplifiedPaths;

		} else {

			const validPaths = new Paths64();
			for ( let i = 0; i < overallPath.length; i ++ ) {

				if ( overallPath[ i ].length > 2 ) {

					validPaths.push( overallPath[ i ] );

				}

			}

			overallPath = validPaths;

		}

		const geometryResult = handle.getGeometry();
		const polygons = handle.getPolygons();

		if ( Array.isArray( geometryResult ) ) {

			geometryResult.forEach( g => {

				if ( g && g.userData ) {

					g.userData.silhouettePaths = polygons;

				} else if ( g ) {

					g.userData = { silhouettePaths: polygons };

				}

			} );

		} else if ( geometryResult ) {

			if ( geometryResult.userData ) {

				geometryResult.userData.silhouettePaths = polygons;

			} else {

				geometryResult.userData = { silhouettePaths: polygons };

			}

		}

		return geometryResult;

	}

}
