import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = vi.hoisted(() => ({
	db: {
		query: vi.fn(),
	},
}));

vi.mock('$lib/db.js', () => ({ db }));

const { load } = await import('./+page.server.js');

describe('raw roll list load', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('loads every row from raw_roll_lookup with the display-order ORDER BY', async () => {
		const rolls = [{ id: 1 }, { id: 2 }];
		db.query.mockResolvedValueOnce([rolls]);

		await expect(load()).resolves.toEqual({ rolls });
		expect(db.query).toHaveBeenCalledOnce();
		expect(db.query.mock.calls[0][0]).toContain('FROM raw_roll_lookup');
		expect(db.query.mock.calls[0][0]).toContain('ORDER BY thickness_in, width_in, vendor');
	});
});
