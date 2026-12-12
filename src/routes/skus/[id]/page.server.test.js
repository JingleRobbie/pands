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
	['display_label', ' 3"×48" '],
	['r_value', ''],
	['sort_order', '7'],
	['pebs', 'on'],
];

function submit(entries, appUser = admin) {
	return actions.default({
		params: { id: '3' },
		request: requestWithForm(entries),
		locals: { appUser },
	});
}

describe('edit SKU page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		db.query.mockReset();
	});

	describe('load', () => {
		it('redirects non-admins', async () => {
			await expect(
				load({ params: { id: '3' }, locals: { appUser: user } })
			).rejects.toMatchObject({
				type: 'redirect',
				status: 302,
				location: '/skus',
			});
			expect(db.query).not.toHaveBeenCalled();
		});

		it('loads the SKU for an admin', async () => {
			const sku = { id: 3, sku_code: '3048' };
			db.query.mockResolvedValueOnce([[sku]]);

			await expect(
				load({ params: { id: '3' }, locals: { appUser: admin } })
			).resolves.toEqual({ sku });
			expect(db.query.mock.calls[0][1]).toEqual([3]);
		});

		it('throws a 404 for a non-numeric id without querying', async () => {
			await expect(
				load({ params: { id: 'nope' }, locals: { appUser: admin } })
			).rejects.toEqual({
				type: 'error',
				status: 404,
				message: 'SKU not found',
			});
			expect(db.query).not.toHaveBeenCalled();
		});

		it('throws a 404 when the SKU does not exist', async () => {
			db.query.mockResolvedValueOnce([[]]);

			await expect(
				load({ params: { id: '3' }, locals: { appUser: admin } })
			).rejects.toMatchObject({
				type: 'error',
				status: 404,
			});
		});
	});

	describe('save', () => {
		it('redirects non-admins without updating', async () => {
			await expect(submit(VALID, user)).rejects.toMatchObject({
				type: 'redirect',
				location: '/skus',
			});
			expect(db.query).not.toHaveBeenCalled();
		});

		it('updates the editable SKU fields', async () => {
			db.query.mockResolvedValueOnce([{}]);

			await expect(submit(VALID)).resolves.toEqual({ success: true });
			expect(db.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE material_skus'), [
				'3"×48"',
				null,
				7,
				0,
				1,
				3,
			]);
		});

		it('requires a display label', async () => {
			const entries = VALID.map(([k, v]) => [k, k === 'display_label' ? ' ' : v]);

			await expect(submit(entries)).resolves.toEqual({
				status: 400,
				data: { error: 'Display label is required.' },
			});
			expect(db.query).not.toHaveBeenCalled();
		});

		it('requires a numeric sort order', async () => {
			const entries = VALID.map(([k, v]) => [k, k === 'sort_order' ? 'first' : v]);

			await expect(submit(entries)).resolves.toEqual({
				status: 400,
				data: { error: 'Sort order must be a number.' },
			});
			expect(db.query).not.toHaveBeenCalled();
		});

		it('returns database errors as a 500 failure', async () => {
			db.query.mockRejectedValueOnce(new Error('boom'));

			await expect(submit(VALID)).resolves.toEqual({ status: 500, data: { error: 'boom' } });
		});
	});
});
