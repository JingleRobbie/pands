import { beforeEach, describe, expect, it, vi } from 'vitest';

const { assignScrap, db } = vi.hoisted(() => ({
	assignScrap: vi.fn(),
	db: {
		query: vi.fn(),
	},
}));

vi.mock('$lib/db.js', () => ({ db }));
vi.mock('$lib/auth.js', () => ({ requireAdmin: vi.fn(() => null) }));
vi.mock('$lib/services/cutdown.js', () => ({ assignScrap }));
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
const { requireAdmin } = await import('$lib/auth.js');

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

function assign(entries) {
	return actions.assignScrap({ request: requestWithForm(entries), locals: { appUser: admin } });
}

describe('WIP page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('loads positive WIP balances and open production lines', async () => {
		const wipBalances = [{ cut_down_id: 4, balance: 120 }];
		const productionLines = [{ id: 11, wo_id: 2 }];
		db.query.mockResolvedValueOnce([wipBalances]).mockResolvedValueOnce([productionLines]);

		await expect(load()).resolves.toEqual({ wipBalances, productionLines });
		expect(db.query.mock.calls[0][0]).toContain('HAVING SUM(wl.sqft_quantity) > 0');
		expect(db.query.mock.calls[1][0]).toContain("wo.status = 'OPEN'");
	});

	describe('assignScrap', () => {
		const VALID = [
			['sourceCutDownId', '4'],
			['destinationWoLineId', '11'],
			['sqftToAssign', '60'],
		];

		it('assigns scrap through the cutdown service', async () => {
			await expect(assign(VALID)).resolves.toEqual({ success: true });

			expect(requireAdmin).toHaveBeenCalledWith({ appUser: admin });
			expect(assignScrap).toHaveBeenCalledWith(4, 11, 60, 9);
		});

		it.each([
			[
				'source cut-down',
				[
					['destinationWoLineId', '11'],
					['sqftToAssign', '60'],
				],
			],
			[
				'destination line',
				[
					['sourceCutDownId', '4'],
					['sqftToAssign', '60'],
				],
			],
			[
				'sqft',
				[
					['sourceCutDownId', '4'],
					['destinationWoLineId', '11'],
				],
			],
			[
				'positive sqft',
				[
					['sourceCutDownId', '4'],
					['destinationWoLineId', '11'],
					['sqftToAssign', '-5'],
				],
			],
		])('rejects a missing %s', async (_label, entries) => {
			await expect(assign(entries)).resolves.toEqual({
				status: 400,
				data: { error: 'All fields required.' },
			});
			expect(assignScrap).not.toHaveBeenCalled();
		});

		it('returns the service error as a 400 failure', async () => {
			assignScrap.mockRejectedValueOnce(new Error('Not enough WIP balance.'));

			await expect(assign(VALID)).resolves.toEqual({
				status: 400,
				data: { error: 'Not enough WIP balance.' },
			});
		});
	});
});
