/* eslint-disable @typescript-eslint/no-explicit-any */
import { Report } from '../../core/schemas/reports.schema';
import { ReportIdentityService } from './report-identity.service';

describe('ReportIdentityService', () => {
	const KEY = {
		resource_id: 'disprot',
		league: 'default',
		entity_uri: 'https://identifiers.org/disprot:DP00034',
		activity_term: 'region_first_generation',
		curator_orcid: '0000-0000-0000-0001',
		timestamp: new Date('2016-08-11T09:59:17.000Z'),
	};
	const OTHER_KEY = { ...KEY, entity_uri: 'https://identifiers.org/disprot:DP00035' };
	const RECORDED_AT = new Date('2024-01-10T00:00:00.000Z');
	const REMOVED_AT = new Date('2024-02-05T00:00:00.000Z');
	const tombstone = {
		...KEY,
		report_id: 'old-report-id',
		recorded_at: RECORDED_AT,
		removed_at: REMOVED_AT,
		history: [
			{ type: 'created', at: RECORDED_AT },
			{ type: 'removed', at: REMOVED_AT },
		],
	};
	const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

	let tombstoneModel: { find: jest.Mock; deleteMany: jest.Mock };
	let service: ReportIdentityService;

	const storedTombstones = (tombstones: object[]) =>
		tombstoneModel.find.mockReturnValue({
			lean: jest.fn().mockResolvedValue(tombstones),
		});
	const report = (fields: object = {}) => ({ ...KEY, ...fields } as Report);

	beforeEach(() => {
		tombstoneModel = { find: jest.fn(), deleteMany: jest.fn() };
		storedTombstones([]);
		service = new ReportIdentityService(tombstoneModel as any);
	});

	describe('assignIdentities', () => {
		it('gives a report with a new key a new report_id and a created history', async () => {
			const created = report();

			await service.assignIdentities([created], 'submission');

			expect(created.report_id).toMatch(UUID_V4);
			const { recorded_at, history } = created.metadata!;
			expect(history).toEqual([{ type: 'created', at: recorded_at }]);
		});

		it('overwrites a report_id and metadata sent by the submitter', async () => {
			const sent = report({
				report_id: 'chosen-by-client',
				metadata: { recorded_at: new Date('2000-01-01'), origin: 'interpretation' },
			});

			await service.assignIdentities([sent], 'submission');

			expect(sent.report_id).not.toBe('chosen-by-client');
			expect(sent.metadata).toMatchObject({ origin: 'submission' });
			expect(sent.metadata!.recorded_at.getFullYear()).not.toBe(2000);
		});

		it('restores the report_id, recorded_at and history of a removed key', async () => {
			storedTombstones([tombstone]);
			const restored = report();

			await service.assignIdentities([restored], 'submission');

			expect(restored.report_id).toBe('old-report-id');
			expect(restored.metadata!.recorded_at).toBe(RECORDED_AT);
			expect(restored.metadata!.history).toEqual([
				...tombstone.history,
				{ type: 'restored', at: expect.any(Date) },
			]);
		});

		it('looks up a batch in one query and matches each report to its own tombstone', async () => {
			storedTombstones([tombstone]);
			const restored = report();
			const created = report(OTHER_KEY);

			await service.assignIdentities([created, restored], 'submission');

			expect(tombstoneModel.find).toHaveBeenCalledTimes(1);
			expect(restored.report_id).toBe('old-report-id');
			expect(created.report_id).toMatch(UUID_V4);
			expect(created.report_id).not.toBe('old-report-id');
		});

		it('does not query tombstones for an empty batch', async () => {
			await service.assignIdentities([], 'submission');

			expect(tombstoneModel.find).not.toHaveBeenCalled();
		});
	});

	describe('deleteTombstonesOfRestored', () => {
		it('deletes the tombstones of restored reports only', async () => {
			storedTombstones([tombstone]);
			const restored = report();
			const created = report(OTHER_KEY);
			await service.assignIdentities([restored, created], 'submission');

			await service.deleteTombstonesOfRestored([restored, created]);

			expect(tombstoneModel.deleteMany).toHaveBeenCalledWith({
				report_id: { $in: ['old-report-id'] },
			});
		});

		it('sends no query when no report was restored', async () => {
			const created = report();
			await service.assignIdentities([created], 'submission');

			await service.deleteTombstonesOfRestored([created]);

			expect(tombstoneModel.deleteMany).not.toHaveBeenCalled();
		});
	});
});
