import { Clipper, FillRule, Paths64 } from 'clipper2-js';
import { SilhouetteGenerator } from '../src/index.js';
import { ScanlineQueue } from '../src/utils/ScanlineQueue.js';

describe( 'ScanlineQueue', () => {

	it( 'returns each distinct value once, highest first, with adds and removals mixed.', () => {

		const queue = new ScanlineQueue();
		const expected = new Set();
		const polled = [];
		const wanted = [];
		let seed = 7;
		const random = () => ( seed = ( seed * 16807 ) % 2147483647 );

		for ( let step = 0; step < 5000; step ++ ) {

			if ( random() % 3 > 0 ) {

				const value = ( random() % 400 ) - 200;
				queue.add( value );
				expected.add( value );

			} else {

				const highest = expected.size > 0 ? Math.max( ...expected ) : undefined;
				polled.push( queue.pollLast() );
				wanted.push( highest );
				expected.delete( highest );

			}

		}

		expect( polled ).toEqual( wanted );

		const rest = [ ...expected ].sort( ( a, b ) => b - a );
		expect( rest.map( () => queue.pollLast() ) ).toEqual( rest );
		expect( queue.isEmpty() ).toBe( true );
		expect( queue.pollLast() ).toBeUndefined();

	} );

	it( 'clear empties the queue and forgets what was queued.', () => {

		const queue = new ScanlineQueue();
		queue.add( 3 );
		queue.add( 5 );
		queue.clear();
		expect( queue.isEmpty() ).toBe( true );

		queue.add( 3 );
		expect( queue.pollLast() ).toBe( 3 );
		expect( queue.pollLast() ).toBeUndefined();

	} );

} );

describe( 'SilhouetteGenerator.unionPaths', () => {

	const square = ( x, y, size ) => {

		const paths = new Paths64();
		paths.push( Clipper.makePath( [ x, y, x + size, y, x + size, y + size, x, y + size ] ) );
		return paths;

	};

	const totalArea = paths => paths.reduce( ( sum, path ) => sum + Clipper.area( path ), 0 );

	it( 'unions with the scanline heap in place of clipper2-js\'s own list.', () => {

		// the field is private to clipper2-js; if this fails after a clipper2-js upgrade, the
		// heap is no longer reaching the sweep and unionPaths has quietly lost its speedup
		const generator = new SilhouetteGenerator();
		const pollLast = vi.spyOn( ScanlineQueue.prototype, 'pollLast' );
		try {

			generator.unionPaths( square( 0, 0, 10 ), square( 5, 5, 10 ) );
			expect( pollLast ).toHaveBeenCalled();

		} finally {

			pollLast.mockRestore();

		}

	} );

	it( 'matches Clipper.Union on overlapping, touching, separate and nested squares.', () => {

		const generator = new SilhouetteGenerator();
		const cases = [
			[ square( 0, 0, 10 ), square( 5, 5, 10 ) ],
			[ square( 0, 0, 10 ), square( 10, 0, 10 ) ],
			[ square( 0, 0, 10 ), square( 50, 50, 10 ) ],
			[ square( 0, 0, 30 ), square( 10, 10, 5 ) ],
		];

		for ( const [ a, b ] of cases ) {

			const ours = generator.unionPaths( a, b );
			const stock = Clipper.Union( a, b, FillRule.NonZero );
			expect( ours.length ).toBe( stock.length );
			expect( totalArea( ours ) ).toBe( totalArea( stock ) );

		}

	} );

} );
