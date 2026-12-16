import { BufferAttribute, BufferGeometry, PlaneGeometry } from 'three';
import { trimHiddenLines } from '../src/index.js';

// A 1 x 1 floor at y = 0 spanning x and z in [0, 1], facing up.
const floor = () => new PlaneGeometry( 1, 1 ).rotateX( - Math.PI / 2 ).translate( 0.5, 0, 0.5 );

const lineGeometry = ( ...segments ) =>
	new BufferGeometry().setAttribute( 'position', new BufferAttribute( new Float32Array( segments.flat() ), 3 ) );

const segmentsOf = geometry => {

	const position = geometry.getAttribute( 'position' );
	const out = [];
	for ( let i = 0; i < position.count; i += 2 ) {

		out.push( [ position.getX( i ), position.getX( i + 1 ) ].sort( ( a, b ) => a - b ) );

	}

	return out.sort( ( a, b ) => a[ 0 ] - b[ 0 ] );

};

describe( 'trimHiddenLines', () => {

	it( 'keeps only the parts of a line below a surface that stick out from under it.', () => {

		const result = trimHiddenLines( lineGeometry( [ - 1, - 1, 0.5, 2, - 1, 0.5 ] ), floor() );
		const segments = segmentsOf( result );
		expect( segments ).toHaveLength( 2 );
		expect( segments[ 0 ][ 0 ] ).toBeCloseTo( - 1 );
		expect( segments[ 0 ][ 1 ] ).toBeCloseTo( 0 );
		expect( segments[ 1 ][ 0 ] ).toBeCloseTo( 1 );
		expect( segments[ 1 ][ 1 ] ).toBeCloseTo( 2 );

	} );

	it( 'keeps whole a line above the surface or lying on it.', () => {

		const above = trimHiddenLines( lineGeometry( [ 0.2, 1, 0.5, 0.8, 1, 0.5 ] ), floor() );
		expect( segmentsOf( above ) ).toHaveLength( 1 );

		const onTop = trimHiddenLines( lineGeometry( [ 0.2, 0, 0.5, 0.8, 0, 0.5 ] ), floor() );
		const [ segment ] = segmentsOf( onTop );
		expect( segment[ 0 ] ).toBeCloseTo( 0.2 );
		expect( segment[ 1 ] ).toBeCloseTo( 0.8 );

	} );

	it( 'drops vertical lines and returns empty position attribute when nothing is left.', () => {

		const vertical = trimHiddenLines( lineGeometry( [ 0.5, - 1, 0.5, 0.5, 1, 0.5 ] ), floor() );
		expect( vertical.getAttribute( 'position' ).count ).toBe( 0 );

		const empty = trimHiddenLines( new BufferGeometry(), floor() );
		expect( empty.getAttribute( 'position' ).count ).toBe( 0 );

		const hidden = trimHiddenLines( lineGeometry( [ 0.2, - 1, 0.5, 0.8, - 1, 0.5 ] ), floor() );
		expect( hidden.getAttribute( 'position' ).count ).toBe( 0 );

	} );

} );
