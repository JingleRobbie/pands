import { beforeEach, describe, expect, it, vi } from 'vitest';

const { addNPOLine, db, removeNPOLine } = vi.hoisted(() => ({
	addNPOLine: vi.fn(),
	db: {
		query: vi.fn(),
	},
	removeNPOLine: vi.fn(),
}));

vi.mock('$lib/db.js', () => ({ db }));
vi.mock('$lib/services/npo.js', () => ({ addNPOLine, removeNPOLine }));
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

const appUser = { id: 9, role: 'user' };

describe('NPO detail page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		db.query.mockReset();
	});

	describe('load', () => {
		it('loads the NPO, its lines, shipments and SKUs and counts unshipped lines', async () => {
			const wo = { id: 41, so_number: 'NPO-1', status: 'OPEN' };
			const lines = [
				{ id: 1, shipment_line_id: null },
				{ id: 2, shipment_line_id: 10 },
				{ id: 3, shipment_line_id: null },
			];
			const shipments = [{ id: 5 }];
			const skus = [{ id: 3 }];
			db.query
				.mockResolvedValueOnce([[wo]])
				.mockResolvedValueOnce([lines])
				.mockResolvedValueOnce([shipments])
				.mockResolvedValueOnce([skus]);

			await expect(load({ params: { id: '41' }, locals: { appUser } })).resolves.toEqual({
				wo,
				lines,
				shipments,
				skus,
				unshippedCount: 2,
				user: appUser,
			});
			expect(db.query.mock.calls[0][0]).toContain("wo.order_type = 'NON_PRODUCTION'");
			expect(db.query.mock.calls[0][1]).toEqual([41]);
			expect(db.query.mock.calls[1][1]).toEqual([41]);
			expect(db.query.mock.calls[2][1]).toEqual([41]);
		});

		it('throws a 404 when the NPO does not exist', async () => {
			db.query.mockResolvedValueOnce([[]]);

			await expect(load({ params: { id: '404' }, locals: { appUser } })).rejects.toEqual({
				type: 'error',
				status: 404,
				message: 'Non-production order not found',
			});
			expect(db.query).toHaveBeenCalledOnce();
		});
	});

	describe('addLine', () => {
		function addLine(entries) {
			return actions.addLine({
				params: { id: '41' },
				request: requestWithForm(entries),
				locals: { appUser },
			});
		}

		const VALID = [
			['sku_id', '3'],
			['qty', '3'],
			['length_ft', '100.4'],
		];

		it('computes sqft from the SKU width and adds the line', async () => {
			db.query
				.mockResolvedValueOnce([[{ status: 'OPEN' }]])
				.mockResolvedValueOnce([[{ id: 3, thickness_in: 3, width_in: 48 }]]);

			await expect(addLine(VALID)).resolves.toEqual({});

			expect(db.query.mock.calls[1]).toEqual([
				expect.stringContaining('is_active = TRUE'),
				[3],
			]);
			expect(addNPOLine).toHaveBeenCalledWith(41, {
				skuId: 3,
				thicknessIn: 3,
				widthIn: 48,
				qty: 3,
				lengthFt: 100.4,
				sqft: 1205,
			});
		});

		it('returns 404 when the NPO is missing', async () => {
			db.query.mockResolvedValueOnce([[]]);

			await expect(addLine(VALID)).resolves.toEqual({
				status: 404,
				data: { addError: 'NPO not found.' },
			});
			expect(addNPOLine).not.toHaveBeenCalled();
		});

		it('refuses to add lines to a completed NPO', async () => {
			db.query.mockResolvedValueOnce([[{ status: 'COMPLETE' }]]);

			await expect(addLine(VALID)).resolves.toEqual({
				status: 400,
				data: { addError: 'Cannot add lines to a completed NPO.' },
			});
			expect(addNPOLine).not.toHaveBeenCalled();
		});

		it.each([
			[
				'SKU',
				[
					['qty', '3'],
					['length_ft', '100'],
				],
				'SKU is required.',
			],
			[
				'quantity',
				[
					['sku_id', '3'],
					['qty', '0'],
					['length_ft', '100'],
				],
				'Quantity must be at least 1.',
			],
			[
				'length',
				[
					['sku_id', '3'],
					['qty', '3'],
					['length_ft', '-1'],
				],
				'Length must be greater than 0.',
			],
		])('rejects an invalid %s', async (_label, entries, addError) => {
			db.query.mockResolvedValueOnce([[{ status: 'OPEN' }]]);

			await expect(addLine(entries)).resolves.toEqual({ status: 400, data: { addError } });
			expect(db.query).toHaveBeenCalledOnce();
			expect(addNPOLine).not.toHaveBeenCalled();
		});

		it('rejects an inactive or unknown SKU', async () => {
			db.query.mockResolvedValueOnce([[{ status: 'OPEN' }]]).mockResolvedValueOnce([[]]);

			await expect(addLine(VALID)).resolves.toEqual({
				status: 400,
				data: { addError: 'Invalid SKU.' },
			});
			expect(addNPOLine).not.toHaveBeenCalled();
		});

		it('returns a 500 failure when the service throws', async () => {
			db.query
				.mockResolvedValueOnce([[{ status: 'OPEN' }]])
				.mockResolvedValueOnce([[{ id: 3, thickness_in: 3, width_in: 48 }]]);
			addNPOLine.mockRejectedValueOnce(new Error('insert failed'));

			await expect(addLine(VALID)).resolves.toEqual({
				status: 500,
				data: { addError: 'insert failed' },
			});
		});
	});

	describe('removeLine', () => {
		function removeLine(entries) {
			return actions.removeLine({ params: { id: '41' }, request: requestWithForm(entries) });
		}

		it('removes the line through the service', async () => {
			await expect(removeLine([['line_id', '7']])).resolves.toEqual({});
			expect(removeNPOLine).toHaveBeenCalledWith(41, 7);
		});

		it('requires a line id', async () => {
			await expect(removeLine([])).resolves.toEqual({
				status: 400,
				data: { removeError: 'Line ID required.' },
			});
			expect(removeNPOLine).not.toHaveBeenCalled();
		});

		it('returns the service error as a 400 failure', async () => {
			removeNPOLine.mockRejectedValueOnce(
				new Error('Cannot remove a line that is already on a shipment.')
			);

			await expect(removeLine([['line_id', '7']])).resolves.toEqual({
				status: 400,
				data: { removeError: 'Cannot remove a line that is already on a shipment.' },
			});
		});
	});
});
