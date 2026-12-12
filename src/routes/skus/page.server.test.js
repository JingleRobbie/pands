import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = vi.hoisted(() => ({
	db: {
		query: vi.fn(),
	},
}));

vi.mock('$lib/db.js', () => ({ db }));

const { load } = await import('./+page.server.js');

describe('SKU list load', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('loads every row from material_skus with the display-order ORDER BY', async () => {
		const skus = [{ id: 1 }, { id: 2 }];
		db.query.mockResolvedValueOnce([skus]);

		await expect(load()).resolves.toEqual({ skus });
		expect(db.query).toHaveBeenCalledOnce();
		expect(db.query.mock.calls[0][0]).toContain('FROM material_skus');
		expect(db.query.mock.calls[0][0]).toContain('ORDER BY sort_order');
	});
});
