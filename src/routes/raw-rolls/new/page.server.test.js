import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = vi.hoisted(() => ({
	db: {
		query: vi.fn(),
	},
}));

vi.mock('$lib/db.js', () => ({ db }));
vi.mock('@sveltejs/kit', () => ({
	error: vi.fn((status, message) => {
		throw { type: 'error', status, message };
	}),
	fail: vi.fn((status, data) => ({ status, data })),
	redirect: vi.fn((status, location) => {
		throw { type: 'redirect', status, location };
	}),
}));

const { actions, load } = await import('./+page.server.js');

function requestWithForm(entries) {
	return {
		formData: async () => {
			const data = new FormData();
			for (const [key, value] of entries) {
				data.append(key, value);
			}
			return data;
		},
	};
}

const admin = { id: 9, role: 'admin' };
const user = { id: 10, role: 'user' };

const VALID = [
	['vendor', 'Johns Manville'],
	['r_value', ' R-13 '],
	['thickness_in', '3.5'],
	['width_in', '48'],
	['roll_length_ft', '100'],
	['pebs', 'on'],
];

function submit(entries, appUser = admin) {
	return actions.default({ request: requestWithForm(entries), locals: { appUser } });
}

describe('new raw roll page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('redirects non-admins away from the form', async () => {
		await expect(load({ locals: { appUser: user } })).rejects.toEqual({
			type: 'redirect',
			status: 302,
			location: '/raw-rolls',
		});
	});

	it('lets admins open the form', async () => {
		await expect(load({ locals: { appUser: admin } })).resolves.toBeUndefined();
	});

	it('redirects non-admins who post the form without inserting', async () => {
		await expect(submit(VALID, user)).rejects.toMatchObject({
			type: 'redirect',
			location: '/raw-rolls',
		});
		expect(db.query).not.toHaveBeenCalled();
	});

	it('inserts the roll and redirects to the list', async () => {
		db.query.mockResolvedValueOnce([{}]);

		await expect(submit(VALID)).rejects.toEqual({
			type: 'redirect',
			status: 303,
			location: '/raw-rolls?created=1',
		});
		expect(db.query).toHaveBeenCalledWith(
			expect.stringContaining('INSERT INTO raw_roll_lookup'),
			['Johns Manville', 'R-13', 3.5, 48, 100, 1]
		);
	});

	it('stores a blank R-value as null and an unchecked PEBS as 0', async () => {
		db.query.mockResolvedValueOnce([{}]);
		const entries = VALID.filter(([k]) => k !== 'pebs').map(([k, v]) => [
			k,
			k === 'r_value' ? ' ' : v,
		]);

		await expect(submit(entries)).rejects.toMatchObject({ type: 'redirect' });
		expect(db.query.mock.calls[0][1]).toEqual(['Johns Manville', null, 3.5, 48, 100, 0]);
	});

	it.each([
		['vendor', 'Acme', 'Invalid vendor.'],
		['thickness_in', '0', 'Valid thickness required.'],
		['width_in', 'abc', 'Valid width required.'],
		['roll_length_ft', '-10', 'Valid roll length required.'],
	])('rejects an invalid %s', async (field, value, error) => {
		const entries = VALID.map(([k, v]) => [k, k === field ? value : v]);

		await expect(submit(entries)).resolves.toEqual({ status: 400, data: { error } });
		expect(db.query).not.toHaveBeenCalled();
	});

	it('reports a duplicate vendor, thickness and width', async () => {
		db.query.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' }));

		await expect(submit(VALID)).resolves.toEqual({
			status: 400,
			data: { error: 'A record for that vendor/thickness/width already exists.' },
		});
	});

	it('returns other database errors as a 500 failure', async () => {
		db.query.mockRejectedValueOnce(new Error('connection lost'));

		await expect(submit(VALID)).resolves.toEqual({
			status: 500,
			data: { error: 'connection lost' },
		});
	});
});
