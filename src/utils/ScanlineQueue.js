/**
 * The set of heights a clipper2-js sweep still has to visit, highest first, as a binary
 * max-heap with a membership set. Stands in for clipper2-js's own `SimpleNavigableSet`,
 * which scans and re-sorts an array on every insert and takes most of a union's time on an
 * outline with many points.
 *
 * clipper2-js has no public hook for this: `SilhouetteGenerator.unionPaths` swaps it into a
 * `Clipper64`'s private `_scanlineList` field, which clipper2-js only calls `clear`, `add`
 * and `pollLast` on. If that field is ever missing, `unionPaths` falls back to the stock list
 * and `test/ScanlineQueue.test.js` catches the regression.
 */
export class ScanlineQueue {

	constructor() {

		/** @type {Array<number>} */
		this.heap = [];

		/** @type {Set<number>} */
		this.queued = new Set();

	}

	/**
	 * Empties the queue.
	 * @returns {void}
	 */
	clear() {

		this.heap.length = 0;
		this.queued.clear();

	}

	/**
	 * @returns {boolean} Whether no height is left to visit.
	 */
	isEmpty() {

		return this.heap.length === 0;

	}

	/**
	 * Adds a height. A height already queued is ignored.
	 * @param {number} value
	 * @returns {void}
	 */
	add( value ) {

		if ( this.queued.has( value ) ) {

			return;

		}

		this.queued.add( value );

		const { heap } = this;
		let i = heap.length;
		while ( i > 0 ) {

			const parent = ( i - 1 ) >> 1;
			if ( heap[ parent ] >= value ) {

				break;

			}

			heap[ i ] = heap[ parent ];
			i = parent;

		}

		heap[ i ] = value;

	}

	/**
	 * Removes and returns the highest height.
	 * @returns {number|undefined} The highest height, or `undefined` when the queue is empty.
	 */
	pollLast() {

		const { heap } = this;
		const highest = heap[ 0 ];
		const last = heap.pop();
		if ( highest === undefined || last === undefined ) {

			return undefined;

		}

		this.queued.delete( highest );

		const { length } = heap;
		if ( length > 0 ) {

			let i = 0;
			for ( let child = 1; child < length; child = 2 * i + 1 ) {

				if ( child + 1 < length && heap[ child + 1 ] > heap[ child ] ) {

					child ++;

				}

				if ( heap[ child ] <= last ) {

					break;

				}

				heap[ i ] = heap[ child ];
				i = child;

			}

			heap[ i ] = last;

		}

		return highest;

	}

}
