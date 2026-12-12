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
	['vendor', 'Certainteed'],
	['r_value', 'R-19'],
	['thickness_in', '6'],
	['width_in', '72'],
	['roll_length_ft', '75'],
];

function submit(entries, appUser = admin) {
	return actions.default({
		params: { id: '5' },
		request: requestWithForm(entries),
		locals: { appUser },
	});
}

describe('edit raw roll page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		db.query.mockReset();
	});

	describe('load', () => {
		it('redirects non-admins', async () => {
			await expect(
				load({ params: { id: '5' }, locals: { appUser: user } })
			).rejects.toMatchObject({
				type: 'redirect',
				status: 302,
				location: '/raw-rolls',
			});
			expect(db.query).not.toHaveBeenCalled();
		});

		it('loads the roll for an admin', async () => {
			const roll = { id: 5, vendor: 'Certainteed' };
			db.query.mockResolvedValueOnce([[roll]]);

			await expect(
				load({ params: { id: '5' }, locals: { appUser: admin } })
			).resolves.toEqual({ roll });
			expect(db.query.mock.calls[0][1]).toEqual([5]);
		});

		it('throws a 404 for a non-numeric id without querying', async () => {
			await expect(
				load({ params: { id: 'abc' }, locals: { appUser: admin } })
			).rejects.toEqual({
				type: 'error',
				status: 404,
				message: 'Record not found',
			});
			expect(db.query).not.toHaveBeenCalled();
		});

		it('throws a 404 when the roll does not exist', async () => {
			db.query.mockResolvedValueOnce([[]]);

			await expect(
				load({ params: { id: '5' }, locals: { appUser: admin } })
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
				location: '/raw-rolls',
			});
			expect(db.query).not.toHaveBeenCalled();
		});

		it('updates the roll', async () => {
			db.query.mockResolvedValueOnce([{}]);

			await expect(submit(VALID)).resolves.toEqual({ success: true });
			expect(db.query).toHaveBeenCalledWith(
				expect.stringContaining('UPDATE raw_roll_lookup'),
				['Certainteed', 'R-19', 6, 72, 75, 0, 5]
			);
		});

		it.each([
			['vendor', '', 'Invalid vendor.'],
			['thickness_in', '', 'Valid thickness required.'],
			['width_in', '0', 'Valid width required.'],
			['roll_length_ft', 'x', 'Valid roll length required.'],
		])('rejects an invalid %s', async (field, value, error) => {
			const entries = VALID.map(([k, v]) => [k, k === field ? value : v]);

			await expect(submit(entries)).resolves.toEqual({ status: 400, data: { error } });
			expect(db.query).not.toHaveBeenCalled();
		});

		it('reports a duplicate record', async () => {
			db.query.mockRejectedValueOnce(
				Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' })
			);

			await expect(submit(VALID)).resolves.toEqual({
				status: 400,
				data: { error: 'A record for that vendor/thickness/width already exists.' },
			});
		});

		it('returns other database errors as a 500 failure', async () => {
			db.query.mockRejectedValueOnce(new Error('boom'));

			await expect(submit(VALID)).resolves.toEqual({ status: 500, data: { error: 'boom' } });
		});
	});
});
