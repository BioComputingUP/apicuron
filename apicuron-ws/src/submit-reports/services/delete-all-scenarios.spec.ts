/* eslint-disable @typescript-eslint/no-explicit-any */
import { Logger } from '@nestjs/common';
import { cloneDeep, get, isEqual } from 'lodash';
import { ReportRemovalService } from '../../core/services/report-removal.service';
import { getReportKey } from '../../util/report-key.helper';
import { BulkSubmissionEvent } from '../events/events';
import { ReportIdentityService } from './report-identity.service';
import { SubmitReportService } from './submit-reports.service';

/** Supports what the services filter on: equality, $in and $or, with dotted paths. */
function matchesFilter(document: object, filter: Record<string, any>): boolean {
	return Object.entries(filter).every(([path, expected]) => {
		if (path === '$or') {
			return expected.some((option: object) => matchesFilter(document, option));
		}
		const accepted = expected?.$in ?? [expected]; // the values the field may have
		return accepted.some((value: unknown) => isEqual(value, get(document, path)));
	});
}

/** A MongoDB collection held in an array, with the model methods used by delete_all. */
class InMemoryCollection {
	documents: any[] = []; // the stored documents
	private nextId = 1; // the _id of the next inserted document

	find = jest.fn((filter: object) => {
		const found = cloneDeep(this.documents.filter((doc) => matchesFilter(doc, filter)));
		return {
			lean: () => Object.assign(Promise.resolve(found), { cursor: () => found }),
		};
	});

	insertMany = jest.fn(async (documents: any[]) => {
		for (const document of documents) {
			if (this.documents.some((stored) => matchesFilter(stored, getReportKey(document)))) {
				throw new Error('duplicate key'); // the unique index of the report key
			}
			this.documents.push({ _id: `id-${this.nextId++}`, ...cloneDeep(document) });
		}
		return { insertedCount: documents.length, acknowledged: true };
	});

	deleteMany = jest.fn(async (filter: object) => {
		const before = this.documents.length;
		this.documents = this.documents.filter((doc) => !matchesFilter(doc, filter));
		return { deletedCount: before - this.documents.length };
	});

	bulkWrite = jest.fn(async (operations: any[]) => {
		for (const { replaceOne } of operations) {
			await this.deleteMany(replaceOne.filter);
			this.documents.push(cloneDeep(replaceOne.replacement));
		}
	});
}

describe('delete_all over several submissions', () => {
	// a report as submitted, told apart from the others by its entity
	const reportOf = (entity: string, resource_id = 'disprot') => ({
		resource_id,
		league: 'default',
		entity_uri: `https://identifiers.org/${entity}`,
		activity_term: 'region_first_generation',
		curator_orcid: '0000-0000-0000-0001',
		timestamp: new Date('2016-08-11T09:59:17.000Z'),
	});

	let reports: InMemoryCollection; // the reports collection
	let tombstones: InMemoryCollection; // the report_tombstones collection
	let eventEmitter: { emitAsync: jest.Mock };
	let service: SubmitReportService;

	const submit = (submitted: object[], delete_all = ['disprot']) =>
		service.insertReports({ reports: submitted, delete_all } as any);
	const storedReport = (entity: string) =>
		cloneDeep(
			reports.documents.find((doc) => doc.entity_uri === reportOf(entity).entity_uri),
		);
	const storedEntities = () =>
		reports.documents.map((doc) => doc.entity_uri.split('/').pop()).sort();
	// the resources recomputed since the last mockClear, one list per event
	const recomputedResources = () =>
		eventEmitter.emitAsync.mock.calls
			.filter(([name]) => name === BulkSubmissionEvent.name)
			.map(([, event]) => event.resource_ids);

	beforeEach(() => {
		jest.useFakeTimers().setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
		jest.spyOn(Logger.prototype, 'log').mockImplementation();
		jest.spyOn(Logger.prototype, 'error').mockImplementation();
		reports = new InMemoryCollection();
		tombstones = new InMemoryCollection();
		eventEmitter = { emitAsync: jest.fn().mockResolvedValue([]) };
		service = new SubmitReportService(
			reports as any,
			eventEmitter as any,
			{ get_resource: jest.fn().mockResolvedValue({}) } as any, // every resource exists
			{
				// every report is valid
				validateReports: async (submitted: object[]) =>
					submitted.map((report) => ({ report: { ...report } })),
			} as any,
			new ReportIdentityService(tombstones as any),
			new ReportRemovalService(reports as any, tombstones as any),
		);
	});

	afterEach(() => {
		jest.useRealTimers();
		jest.restoreAllMocks();
	});

	it('writes nothing when the same set is submitted again', async () => {
		await submit([reportOf('A'), reportOf('B')]);
		const before = cloneDeep(reports.documents);
		reports.insertMany.mockClear();
		eventEmitter.emitAsync.mockClear();
		jest.setSystemTime(new Date('2026-02-01T00:00:00.000Z'));

		const result = await submit([reportOf('A'), reportOf('B')]);

		// the whole documents are compared, so report_id, recorded_at and history too
		expect(reports.documents).toEqual(before);
		expect(reports.insertMany.mock.calls.flatMap(([documents]) => documents)).toEqual([]);
		expect(reports.deleteMany).not.toHaveBeenCalled();
		expect(tombstones.documents).toEqual([]);
		expect(eventEmitter.emitAsync).not.toHaveBeenCalled();
		expect(result).toMatchObject({ insertedCount: 0, alreadyStoredCount: 2 });
	});

	it('removes a report missing from the submission and leaves its tombstone', async () => {
		await submit([reportOf('A'), reportOf('B')]);
		const [keptBefore, removedBefore] = [storedReport('A'), storedReport('B')];
		eventEmitter.emitAsync.mockClear();

		await submit([reportOf('A')]);

		expect(reports.documents).toEqual([keptBefore]);
		expect(tombstones.documents).toHaveLength(1);
		expect(tombstones.documents[0].report_id).toBe(removedBefore.report_id);
		expect(recomputedResources()).toEqual([['disprot']]);
	});

	it('gives a report back its report_id when it returns in a later submission', async () => {
		const created = new Date('2026-01-01T00:00:00.000Z');
		const removed = new Date('2026-02-01T00:00:00.000Z');
		const restored = new Date('2026-03-01T00:00:00.000Z');
		await submit([reportOf('A'), reportOf('B')]);
		const { report_id } = storedReport('B');

		jest.setSystemTime(removed);
		await submit([reportOf('A')]);
		jest.setSystemTime(restored);
		await submit([reportOf('A'), reportOf('B')]);

		expect(storedReport('B').report_id).toBe(report_id);
		expect(storedReport('B').metadata).toMatchObject({
			recorded_at: created,
			history: [
				{ type: 'created', at: created },
				{ type: 'removed', at: removed },
				{ type: 'restored', at: restored },
			],
		});
		expect(tombstones.documents).toEqual([]);
	});

	it('leaves interpretation reports and other resources untouched', async () => {
		await submit([reportOf('A')]);
		await reports.insertMany([
			{ ...reportOf('FROM_GITHUB'), metadata: { origin: 'interpretation' } },
			{ ...reportOf('OTHER', 'pdb'), metadata: { origin: 'submission' } },
		]);

		await submit([reportOf('B')]);

		expect(storedEntities()).toEqual(['B', 'FROM_GITHUB', 'OTHER']);
	});

	it('removes nothing when the insertion fails', async () => {
		await submit([reportOf('A')]);
		reports.insertMany.mockRejectedValueOnce(new Error('connection lost'));

		await expect(submit([reportOf('B')])).rejects.toThrow();

		expect(storedEntities()).toEqual(['A']);
		expect(tombstones.documents).toEqual([]);
	});

	it('loses no report when the removal fails after the insertions, and completes on retry', async () => {
		await submit([reportOf('A')]);
		tombstones.bulkWrite.mockRejectedValueOnce(new Error('connection lost'));

		await expect(submit([reportOf('B')])).rejects.toThrow();
		expect(storedEntities()).toEqual(['A', 'B']);

		await submit([reportOf('B')]);
		expect(storedEntities()).toEqual(['B']);
		expect(tombstones.documents).toHaveLength(1);
	});
});
