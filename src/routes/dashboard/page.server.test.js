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

describe('dashboard page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		db.query.mockReset();
	});

	it('loads every overdue and unscheduled list for the current user', async () => {
		const appUser = { id: 7, role: 'user' };
		const lists = [
			[{ id: 1, po_number: 'PO-1' }],
			[{ id: 2, run_number: 'R-2' }],
			[{ id: 3, run_number: 'R-3' }],
			[{ id: 4 }],
			[{ id: 5 }],
			[{ id: 6, shipment_number: 'SO-1-S1' }],
		];
		for (const rows of lists) db.query.mockResolvedValueOnce([rows]);

		await expect(load({ locals: { appUser } })).resolves.toEqual({
			overduePos: lists[0],
			overdueRuns: lists[1],
			unscheduledRuns: lists[2],
			overdueCutDowns: lists[3],
			unscheduledCutDowns: lists[4],
			overdueShipments: lists[5],
			user: appUser,
		});

		const sql = db.query.mock.calls.map(([q]) => q);
		expect(sql[0]).toContain("po.status = 'OPEN' AND po.expected_date < CURDATE()");
		expect(sql[1]).toContain("pr.status = 'SCHEDULED' AND pr.run_date < CURDATE()");
		expect(sql[2]).toContain("pr.status = 'UNSCHEDULED'");
		expect(sql[3]).toContain("cd.status = 'SCHEDULED' AND cd.run_date < CURDATE()");
		expect(sql[4]).toContain("cd.status = 'UNSCHEDULED'");
		expect(sql[5]).toContain("s.status = 'DRAFT' AND s.ship_date < CURDATE()");
	});

	describe.each([
		[
			'rescheduleRun',
			'run_date',
			"UPDATE production_runs SET run_date = ?, status = 'SCHEDULED' WHERE id = ?",
		],
		[
			'rescheduleCutDown',
			'run_date',
			"UPDATE cut_downs SET run_date = ?, status = 'SCHEDULED' WHERE id = ?",
		],
		[
			'reschedulePo',
			'expected_date',
			'UPDATE purchase_orders SET expected_date = ? WHERE id = ?',
		],
		['rescheduleShipment', 'ship_date', 'UPDATE shipments SET ship_date = ? WHERE id = ?'],
	])('%s', (action, dateField, sql) => {
		it('updates the date and redirects back to the dashboard', async () => {
			db.query.mockResolvedValueOnce([{}]);

			await expect(
				actions[action]({
					request: requestWithForm([
						['id', '12'],
						[dateField, '2026-06-03'],
					]),
				})
			).rejects.toEqual({ type: 'redirect', status: 303, location: '/dashboard' });

			expect(db.query).toHaveBeenCalledWith(sql, ['2026-06-03', 12]);
		});

		it('requires an id', async () => {
			await expect(
				actions[action]({ request: requestWithForm([[dateField, '2026-06-03']]) })
			).resolves.toEqual({ status: 400, data: { error: 'Missing id' } });
			expect(db.query).not.toHaveBeenCalled();
		});

		it('rejects a malformed date', async () => {
			await expect(
				actions[action]({
					request: requestWithForm([
						['id', '12'],
						[dateField, '06/03/2026'],
					]),
				})
			).resolves.toEqual({ status: 400, data: { error: 'Invalid date' } });
			expect(db.query).not.toHaveBeenCalled();
		});
	});
});
