import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GENERIC_ERROR_MESSAGE, isInternalError, userErrorMessage } from './errors.js';

function dbError(message, fields) {
	return Object.assign(new Error(message), fields);
}

describe('userErrorMessage', () => {
	beforeEach(() => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('passes through messages the app throws on purpose', () => {
		const err = new Error('Customer not found.');

		expect(isInternalError(err)).toBe(false);
		expect(userErrorMessage(err)).toBe('Customer not found.');
		expect(console.error).not.toHaveBeenCalled();
	});

	it.each([
		[
			'a mysql2 query error',
			dbError("Table 'pands.material_skus' doesn't exist", {
				code: 'ER_NO_SUCH_TABLE',
				errno: 1146,
				sqlState: '42S02',
				sqlMessage: "Table 'pands.material_skus' doesn't exist",
			}),
		],
		[
			'a lost connection',
			dbError('Connection lost: The server closed the connection.', {
				code: 'PROTOCOL_CONNECTION_LOST',
			}),
		],
		[
			'a refused connection',
			dbError('connect ECONNREFUSED 127.0.0.1:3306', { code: 'ECONNREFUSED', errno: -111 }),
		],
		['a programming bug', new TypeError("Cannot read properties of undefined (reading 'id')")],
		['a thrown non-Error value', 'boom'],
		['undefined', undefined],
	])('hides and logs %s', (_label, err) => {
		expect(isInternalError(err)).toBe(true);
		expect(userErrorMessage(err)).toBe(GENERIC_ERROR_MESSAGE);
		expect(console.error).toHaveBeenCalledWith(err);
	});
});
