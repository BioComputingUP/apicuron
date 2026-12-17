/* eslint-disable @typescript-eslint/no-explicit-any */
import { Types } from 'mongoose';
import { ReportRemovalService } from './report-removal.service';

describe('ReportRemovalService', () => {
	const KEY = {
		resource_id: 'disprot',
		league: 'default',
		entity_uri: 'https://identifiers.org/disprot:DP00034',
		activity_term: 'region_first_generation',
		curator_orcid: '0000-0000-0000-0001',
		timestamp: new Date('2016-08-11T09:59:17.000Z'),
	};
	const RECORDED_AT = new Date('2024-01-10T00:00:00.000Z');
	const storedReport = (fields: object = {}) => ({
		_id: new Types.ObjectId(),
		...KEY,
		report_id: 'report-id',
		metadata: {
			recorded_at: RECORDED_AT,
			history: [{ type: 'created', at: RECORDED_AT }],
		},
		...fields,
	});

	let reportModel: { find: jest.Mock; deleteMany: jest.Mock };
	let tombstoneModel: { bulkWrite: jest.Mock };
	let service: ReportRemovalService;

	const storedReports = (reports: object[]) =>
		reportModel.find.mockReturnValue({
			lean: () => ({ cursor: () => reports }), // an array is iterable like a cursor
		});
	const writtenTombstones = () =>
		tombstoneModel.bulkWrite.mock.calls.flatMap(([operations]) =>
			operations.map((operation: any) => operation.replaceOne),
		);

	beforeEach(() => {
		reportModel = {
			find: jest.fn(),
			deleteMany: jest.fn(async ({ _id }) => ({ deletedCount: _id.$in.length })),
		};
		tombstoneModel = { bulkWrite: jest.fn().mockResolvedValue({}) };
		service = new ReportRemovalService(reportModel as any, tombstoneModel as any);
	});

	it('writes the tombstones before deleting the reports', async () => {
		const report = storedReport();
		storedReports([report]);

		const removed = await service.removeReports({ resource_id: 'disprot' });

		expect(removed).toBe(1);
		expect(tombstoneModel.bulkWrite.mock.invocationCallOrder[0]).toBeLessThan(
			reportModel.deleteMany.mock.invocationCallOrder[0],
		);
		expect(reportModel.deleteMany).toHaveBeenCalledWith({
			_id: { $in: [report._id] },
		});
	});

	it('deletes nothing when the tombstones cannot be written', async () => {
		storedReports([storedReport()]);
		tombstoneModel.bulkWrite.mockRejectedValue(new Error('connection lost'));

		await expect(service.removeReports({ resource_id: 'disprot' })).rejects.toThrow(
			'connection lost',
		);
		expect(reportModel.deleteMany).not.toHaveBeenCalled();
	});

	it('builds the tombstone from the report and replaces any tombstone of the key', async () => {
		storedReports([storedReport()]);

		await service.removeReports({ resource_id: 'disprot' });

		const [write] = writtenTombstones();
		expect(write.filter).toEqual(KEY);
		expect(write.upsert).toBe(true);
		expect(write.replacement).toEqual({
			...KEY,
			report_id: 'report-id',
			recorded_at: RECORDED_AT,
			removed_at: expect.any(Date),
			history: [
				{ type: 'created', at: RECORDED_AT },
				{ type: 'removed', at: write.replacement.removed_at },
			],
		});
	});

	it('gives a report stored before the migration a report_id and a created history', async () => {
		storedReports([
			storedReport({ report_id: undefined, metadata: { recorded_at: RECORDED_AT } }),
		]);

		await service.removeReports({ resource_id: 'disprot' });

		const [{ replacement }] = writtenTombstones();
		expect(replacement.report_id).toEqual(expect.any(String));
		expect(replacement.history).toEqual([
			{ type: 'created', at: RECORDED_AT },
			{ type: 'removed', at: replacement.removed_at },
		]);
	});

	it('removes large sets in batches and counts every removed report', async () => {
		storedReports(Array.from({ length: 1001 }, () => storedReport()));

		const removed = await service.removeReports({ resource_id: 'disprot' });

		expect(removed).toBe(1001);
		expect(tombstoneModel.bulkWrite).toHaveBeenCalledTimes(2);
		expect(reportModel.deleteMany).toHaveBeenCalledTimes(2);
	});
});
