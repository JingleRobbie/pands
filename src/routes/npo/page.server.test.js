import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = vi.hoisted(() => ({
	db: {
		query: vi.fn(),
	},
}));

vi.mock('$lib/db.js', () => ({ db }));

const { load } = await import('./+page.server.js');

const appUser = { id: 7, role: 'user' };

function loadWith(search = '') {
	return load({ locals: { appUser }, url: new URL(`http://localhost/npo${search}`) });
}

describe('NPO list load', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 4, 29, 12));
		db.query.mockResolvedValue([[{ id: 1, so_number: 'NPO-1' }]]);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('shows open NPOs by default with no date filter', async () => {
		const result = await loadWith();

		const [sql, params] = db.query.mock.calls[0];
		expect(sql).toContain("wo.order_type = 'NON_PRODUCTION' AND wo.status = 'OPEN'");
		expect(sql).not.toContain('wo.ship_date >= ?');
		expect(params).toEqual([]);
		expect(result).toEqual({
			npos: [{ id: 1, so_number: 'NPO-1' }],
			user: appUser,
			status: 'open',
			from: '',
		});
	});

	it('ignores a from date while showing open NPOs', async () => {
		const result = await loadWith('?from=2026-01-01');

		expect(db.query.mock.calls[0][1]).toEqual([]);
		expect(result.from).toBe('');
	});

	it('filters complete NPOs by a valid from date', async () => {
		const result = await loadWith('?status=complete&from=2026-03-15');

		const [sql, params] = db.query.mock.calls[0];
		expect(sql).toContain("wo.status = 'COMPLETE'");
		expect(sql).toContain('wo.ship_date >= ?');
		expect(params).toEqual(['2026-03-15']);
		expect(result).toMatchObject({ status: 'complete', from: '2026-03-15' });
	});

	it('defaults the from date to 28 days ago when it is missing or invalid', async () => {
		const result = await loadWith('?status=all&from=not-a-date');

		const [sql, params] = db.query.mock.calls[0];
		expect(sql).not.toContain('wo.status =');
		expect(params).toEqual(['2026-05-01']);
		expect(result).toMatchObject({ status: 'all', from: '2026-05-01' });
	});

	it('falls back to open for an unknown status', async () => {
		const result = await loadWith('?status=bogus');

		expect(db.query.mock.calls[0][0]).toContain("wo.status = 'OPEN'");
		expect(result.status).toBe('open');
	});
});
