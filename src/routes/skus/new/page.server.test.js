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
	['sku_code', ' 3048 '],
	['display_label', ' 3"×48" '],
	['thickness_in', '3'],
	['width_in', '48'],
	['r_value', 'R-10'],
	['sort_order', '4'],
	['is_active', 'on'],
];

function submit(entries, appUser = admin) {
	return actions.default({ request: requestWithForm(entries), locals: { appUser } });
}

describe('new SKU page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('redirects non-admins away from the form', async () => {
		await expect(load({ locals: { appUser: user } })).rejects.toEqual({
			type: 'redirect',
			status: 302,
			location: '/skus',
		});
	});

	it('redirects non-admins who post the form without inserting', async () => {
		await expect(submit(VALID, user)).rejects.toMatchObject({
			type: 'redirect',
			location: '/skus',
		});
		expect(db.query).not.toHaveBeenCalled();
	});

	it('inserts the SKU and redirects with the encoded code', async () => {
		db.query.mockResolvedValueOnce([{}]);

		await expect(submit(VALID)).rejects.toEqual({
			type: 'redirect',
			status: 303,
			location: '/skus?created=3048',
		});
		expect(db.query).toHaveBeenCalledWith(
			expect.stringContaining('INSERT INTO material_skus'),
			['3048', '3"×48"', 3, 48, 'R-10', 4, 1, 0]
		);
	});

	it('URL-encodes a SKU code with special characters in the redirect', async () => {
		db.query.mockResolvedValueOnce([{}]);
		const entries = VALID.map(([k, v]) => [k, k === 'sku_code' ? '3048 P&S/R' : v]);

		await expect(submit(entries)).rejects.toEqual({
			type: 'redirect',
			status: 303,
			location: '/skus?created=3048%20P%26S%2FR',
		});
	});

	it('defaults sort order to 0 and a blank R-value to null', async () => {
		db.query.mockResolvedValueOnce([{}]);
		const entries = VALID.map(([k, v]) => [
			k,
			k === 'sort_order' ? '' : k === 'r_value' ? '' : v,
		]);

		await expect(submit(entries)).rejects.toMatchObject({ type: 'redirect' });
		expect(db.query.mock.calls[0][1]).toEqual(['3048', '3"×48"', 3, 48, null, 0, 1, 0]);
	});

	it.each([
		['sku_code', ' ', 'SKU code is required.'],
		['display_label', '', 'Display label is required.'],
		['thickness_in', '-1', 'Valid thickness required.'],
		['width_in', 'wide', 'Valid width required.'],
	])('rejects an invalid %s', async (field, value, error) => {
		const entries = VALID.map(([k, v]) => [k, k === field ? value : v]);

		await expect(submit(entries)).resolves.toEqual({ status: 400, data: { error } });
		expect(db.query).not.toHaveBeenCalled();
	});

	it('reports a duplicate SKU code', async () => {
		db.query.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' }));

		await expect(submit(VALID)).resolves.toEqual({
			status: 400,
			data: { error: 'SKU code "3048" already exists.' },
		});
	});

	it('returns other database errors as a 500 failure', async () => {
		db.query.mockRejectedValueOnce(new Error('boom'));

		await expect(submit(VALID)).resolves.toEqual({ status: 500, data: { error: 'boom' } });
	});
});
