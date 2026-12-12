import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createNPO, db } = vi.hoisted(() => ({
	createNPO: vi.fn(),
	db: {
		query: vi.fn(),
	},
}));

vi.mock('$lib/db.js', () => ({ db }));
vi.mock('$lib/services/npo.js', () => ({ createNPO }));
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

const HEADER = [
	['so_number', ' NPO-200 '],
	['customer_id', '8'],
	['job_name', ' Stock '],
	['ship_date', '2026-06-01'],
	['ship_asap', 'on'],
];

function line(skuId, qty, lengthFt, width = '48', thickness = '3', sqft = '800') {
	return [
		['sku_id', skuId],
		['qty', qty],
		['length_ft', lengthFt],
		['sku_width', width],
		['sku_thickness', thickness],
		['sqft', sqft],
	];
}

function submit(entries) {
	return actions.default({ request: requestWithForm(entries), locals: { appUser: { id: 9 } } });
}

describe('new NPO page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('loads customers and active SKUs', async () => {
		const customers = [{ id: 8, name: 'Acme' }];
		const skus = [{ id: 3, sku_code: '3048' }];
		db.query.mockResolvedValueOnce([customers]).mockResolvedValueOnce([skus]);

		await expect(load()).resolves.toEqual({ customers, skus });
		expect(db.query.mock.calls[1][0]).toContain('WHERE is_active = TRUE');
	});

	it('creates the NPO from trimmed header fields and parsed lines, then redirects', async () => {
		createNPO.mockResolvedValueOnce({ woId: 41 });

		await expect(
			submit([
				...HEADER,
				...line('3', '2', '100'),
				...line('5', '1', '50.5', '72', '4', '303'),
			])
		).rejects.toEqual({ type: 'redirect', status: 303, location: '/npo/41' });

		expect(createNPO).toHaveBeenCalledWith(
			{
				soNumber: 'NPO-200',
				customerId: 8,
				jobName: 'Stock',
				shipDate: '2026-06-01',
				shipAsap: true,
				lines: [
					{ skuId: 3, thicknessIn: 3, widthIn: 48, qty: 2, lengthFt: 100, sqft: 800 },
					{ skuId: 5, thicknessIn: 4, widthIn: 72, qty: 1, lengthFt: 50.5, sqft: 303 },
				],
			},
			9
		);
	});

	it('passes a blank ship date as null and an unchecked ASAP as false', async () => {
		createNPO.mockResolvedValueOnce({ woId: 42 });

		await expect(
			submit([
				['so_number', 'NPO-201'],
				['customer_id', '8'],
				['job_name', 'Stock'],
				['ship_date', ' '],
				...line('3', '2', '100'),
			])
		).rejects.toMatchObject({ type: 'redirect' });

		expect(createNPO.mock.calls[0][0]).toMatchObject({ shipDate: null, shipAsap: false });
	});

	it.each([
		[
			'SO number',
			[
				['customer_id', '8'],
				['job_name', 'Stock'],
			],
			'SO number is required.',
		],
		[
			'customer',
			[
				['so_number', 'NPO-1'],
				['job_name', 'Stock'],
			],
			'Customer is required.',
		],
		[
			'job name',
			[
				['so_number', 'NPO-1'],
				['customer_id', '8'],
			],
			'Job name is required.',
		],
	])('rejects a missing %s', async (_label, entries, error) => {
		await expect(submit([...entries, ...line('3', '2', '100')])).resolves.toEqual({
			status: 400,
			data: { error },
		});
		expect(createNPO).not.toHaveBeenCalled();
	});

	it('requires at least one line', async () => {
		await expect(submit(HEADER)).resolves.toEqual({
			status: 400,
			data: { error: 'At least one line is required.' },
		});
	});

	it.each([
		['SKU', line('', '2', '100'), 'Line 2: SKU is required.'],
		['quantity', line('3', '0', '100'), 'Line 2: quantity must be at least 1.'],
		['length', line('3', '2', '0'), 'Line 2: length must be greater than 0.'],
	])('reports an invalid %s with its line number', async (_label, badLine, error) => {
		await expect(submit([...HEADER, ...line('3', '2', '100'), ...badLine])).resolves.toEqual({
			status: 400,
			data: { error },
		});
		expect(createNPO).not.toHaveBeenCalled();
	});

	it('returns a 500 failure when the service throws', async () => {
		createNPO.mockRejectedValueOnce(new Error('Customer not found.'));

		await expect(submit([...HEADER, ...line('3', '2', '100')])).resolves.toEqual({
			status: 500,
			data: { error: 'Customer not found.' },
		});
	});
});
