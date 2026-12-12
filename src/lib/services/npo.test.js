import { beforeEach, describe, expect, it, vi } from 'vitest';

const { conn, mockDb } = vi.hoisted(() => {
	const conn = {
		beginTransaction: vi.fn(),
		commit: vi.fn(),
		query: vi.fn(),
		release: vi.fn(),
		rollback: vi.fn(),
	};

	return {
		conn,
		mockDb: {
			getConnection: vi.fn(() => conn),
			query: vi.fn(),
		},
	};
});

vi.mock('$lib/db.js', () => ({ db: mockDb }));

const { addNPOLine, createNPO, removeNPOLine } = await import('./npo.js');

const LINE_A = { skuId: 3, thicknessIn: 3, widthIn: 48, qty: 2, lengthFt: 100, sqft: 800 };
const LINE_B = { skuId: 5, thicknessIn: 4, widthIn: 72, qty: 1, lengthFt: 50, sqft: 300 };

beforeEach(() => {
	vi.clearAllMocks();
	conn.query.mockReset();
	mockDb.query.mockReset();
	mockDb.getConnection.mockReturnValue(conn);
});

describe('npo service', () => {
	describe('createNPO', () => {
		it('creates a non-production work order with its lines and commits', async () => {
			conn.query
				.mockResolvedValueOnce([[{ name: 'Acme Insulation' }]])
				.mockResolvedValueOnce([{ insertId: 41 }])
				.mockResolvedValueOnce([{}])
				.mockResolvedValueOnce([{}]);

			await expect(
				createNPO(
					{
						soNumber: 'NPO-100',
						customerId: 8,
						jobName: 'Stock order',
						shipDate: '2026-06-01',
						shipAsap: true,
						lines: [LINE_A, LINE_B],
					},
					9
				)
			).resolves.toEqual({ woId: 41 });

			expect(conn.beginTransaction).toHaveBeenCalledOnce();
			expect(conn.query).toHaveBeenNthCalledWith(
				1,
				'SELECT name FROM customers WHERE id = ?',
				[8]
			);
			expect(conn.query).toHaveBeenNthCalledWith(
				2,
				expect.stringContaining("'NON_PRODUCTION'"),
				['NPO-100', 'Acme Insulation', 'Stock order', 8, '2026-06-01', 1, 9]
			);
			expect(conn.query).toHaveBeenNthCalledWith(
				3,
				expect.stringContaining('INSERT INTO work_order_lines'),
				[41, 3, 3, 48, 2, 100, 800]
			);
			expect(conn.query).toHaveBeenNthCalledWith(
				4,
				expect.stringContaining("'RAW', 'DIRECT_SHIP'"),
				[41, 5, 4, 72, 1, 50, 300]
			);
			expect(conn.commit).toHaveBeenCalledOnce();
			expect(conn.rollback).not.toHaveBeenCalled();
			expect(conn.release).toHaveBeenCalledOnce();
		});

		it('stores a missing ship date as null and ship_asap as 0', async () => {
			conn.query
				.mockResolvedValueOnce([[{ name: 'Acme Insulation' }]])
				.mockResolvedValueOnce([{ insertId: 42 }]);

			await createNPO(
				{
					soNumber: 'NPO-101',
					customerId: 8,
					jobName: 'No lines yet',
					shipDate: '',
					shipAsap: false,
					lines: [],
				},
				9
			);

			expect(conn.query).toHaveBeenNthCalledWith(
				2,
				expect.stringContaining('INSERT INTO work_orders'),
				['NPO-101', 'Acme Insulation', 'No lines yet', 8, null, 0, 9]
			);
			expect(conn.query).toHaveBeenCalledTimes(2);
			expect(conn.commit).toHaveBeenCalledOnce();
		});

		it('rolls back and rethrows when the customer does not exist', async () => {
			conn.query.mockResolvedValueOnce([[]]);

			await expect(
				createNPO(
					{ soNumber: 'NPO-102', customerId: 99, jobName: 'Ghost', lines: [LINE_A] },
					9
				)
			).rejects.toThrow('Customer not found.');

			expect(conn.query).toHaveBeenCalledTimes(1);
			expect(conn.commit).not.toHaveBeenCalled();
			expect(conn.rollback).toHaveBeenCalledOnce();
			expect(conn.release).toHaveBeenCalledOnce();
		});

		it('rolls back when a line insert fails', async () => {
			conn.query
				.mockResolvedValueOnce([[{ name: 'Acme Insulation' }]])
				.mockResolvedValueOnce([{ insertId: 43 }])
				.mockRejectedValueOnce(new Error('bad sku'));

			await expect(
				createNPO(
					{ soNumber: 'NPO-103', customerId: 8, jobName: 'Broken', lines: [LINE_A] },
					9
				)
			).rejects.toThrow('bad sku');

			expect(conn.commit).not.toHaveBeenCalled();
			expect(conn.rollback).toHaveBeenCalledOnce();
			expect(conn.release).toHaveBeenCalledOnce();
		});
	});

	describe('addNPOLine', () => {
		it('inserts a raw direct-ship line on the work order', async () => {
			mockDb.query.mockResolvedValueOnce([{}]);

			await addNPOLine(41, LINE_A);

			expect(mockDb.query).toHaveBeenCalledOnce();
			expect(mockDb.query).toHaveBeenCalledWith(
				expect.stringContaining("'RAW', 'DIRECT_SHIP'"),
				[41, 3, 3, 48, 2, 100, 800]
			);
		});
	});

	describe('removeNPOLine', () => {
		it('deletes a line that belongs to the NPO and is not on a shipment', async () => {
			mockDb.query
				.mockResolvedValueOnce([[{ id: 7 }]])
				.mockResolvedValueOnce([[{ onShipment: 0 }]])
				.mockResolvedValueOnce([{}]);

			await removeNPOLine(41, 7);

			expect(mockDb.query).toHaveBeenNthCalledWith(
				1,
				'SELECT id FROM work_order_lines WHERE id = ? AND wo_id = ?',
				[7, 41]
			);
			expect(mockDb.query).toHaveBeenNthCalledWith(
				2,
				expect.stringContaining('FROM shipment_lines WHERE wo_line_id = ?'),
				[7]
			);
			expect(mockDb.query).toHaveBeenNthCalledWith(
				3,
				'DELETE FROM work_order_lines WHERE id = ?',
				[7]
			);
		});

		it('rejects a line that is not on this NPO', async () => {
			mockDb.query.mockResolvedValueOnce([[]]);

			await expect(removeNPOLine(41, 7)).rejects.toThrow('Line not found on this NPO.');
			expect(mockDb.query).toHaveBeenCalledOnce();
		});

		it('rejects a line that is already on a shipment', async () => {
			mockDb.query
				.mockResolvedValueOnce([[{ id: 7 }]])
				.mockResolvedValueOnce([[{ onShipment: 1 }]]);

			await expect(removeNPOLine(41, 7)).rejects.toThrow(
				'Cannot remove a line that is already on a shipment.'
			);
			expect(mockDb.query).toHaveBeenCalledTimes(2);
		});
	});
});
