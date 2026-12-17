/* eslint-disable @typescript-eslint/no-explicit-any */
import { Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { DeleteAllDiff, getChangedResourceIds } from './delete-all-diff';

describe('DeleteAllDiff', () => {
	// the key of a disprot report; tests derive other reports from it by changing one field
	const KEY = {
		resource_id: 'disprot',
		league: 'default',
		entity_uri: 'https://identifiers.org/disprot:DP00001',
		activity_term: 'region_first_generation',
		curator_orcid: '0000-0000-0000-0001',
		timestamp: new Date('2016-08-11T09:59:17.000Z'),
	};
	// a stored submitted report: what startDeleteAllDiff reads, the key and the document _id
	const stored = (fields: object = {}) => ({
		_id: new Types.ObjectId(),
		...KEY,
		...fields,
	});

	// stands in for ReportRemovalService: removes every _id it is given
	let reportRemoval: { removeReports: jest.Mock };
	// the _ids passed to the n-th removeReports call
	const removedIds = (call = 0) =>
		reportRemoval.removeReports.mock.calls[call][0]._id.$in;

	beforeEach(() => {
		jest.spyOn(Logger.prototype, 'log').mockImplementation();
		reportRemoval = {
			removeReports: jest.fn(async ({ _id }) => _id.$in.length),
		};
	});

	afterEach(() => jest.restoreAllMocks());

	it('removes the stored reports that were not resubmitted, and only those', async () => {
		const resubmitted = stored();
		const notResubmitted = stored({ entity_uri: 'https://identifiers.org/disprot:DP00002' });
		const diff = new DeleteAllDiff(['disprot'], [resubmitted, notResubmitted], reportRemoval as any);

		expect(diff.markResubmittedIfStored({ ...KEY })).toBe(true);
		const counts = await diff.removeReportsNotResubmitted();

		expect(removedIds()).toEqual([notResubmitted._id]);
		expect(counts).toEqual({ disprot: { alreadyStored: 1, inserted: 0, removed: 1 } });
	});

	it('matches a resubmitted report with the same instant given as another Date', async () => {
		const diff = new DeleteAllDiff(['disprot'], [stored()], reportRemoval as any);

		const matched = diff.markResubmittedIfStored({
			...KEY,
			timestamp: new Date(KEY.timestamp.getTime()),
		});

		expect(matched).toBe(true);
	});

	it.each([
		['league', 'another_league'],
		['activity_term', 'another_term'],
		['curator_orcid', '0000-0000-0000-0002'],
		['timestamp', new Date('2016-08-11T09:59:18.000Z')],
	])('treats a report differing in %s as new', async (field, value) => {
		const diff = new DeleteAllDiff(['disprot'], [stored()], reportRemoval as any);

		expect(diff.markResubmittedIfStored({ ...KEY, [field]: value })).toBe(false);
	});

	it('does not call the removal when every stored report was resubmitted', async () => {
		const diff = new DeleteAllDiff(['disprot'], [stored()], reportRemoval as any);
		diff.markResubmittedIfStored({ ...KEY });

		const counts = await diff.removeReportsNotResubmitted();

		expect(reportRemoval.removeReports).not.toHaveBeenCalled();
		expect(counts).toEqual({ disprot: { alreadyStored: 1, inserted: 0, removed: 0 } });
	});

	it('counts inserted reports per delete_all resource and ignores other resources', async () => {
		const diff = new DeleteAllDiff(['disprot', 'pdb'], [], reportRemoval as any);

		diff.countInsertedReport({ resource_id: 'disprot' });
		diff.countInsertedReport({ resource_id: 'disprot' });
		diff.countInsertedReport({ resource_id: 'not_listed' });
		const counts = await diff.removeReportsNotResubmitted();

		expect(counts).toEqual({
			disprot: { alreadyStored: 0, inserted: 2, removed: 0 },
			pdb: { alreadyStored: 0, inserted: 0, removed: 0 },
		});
	});

	it('removes each resource in its own call, so the counts stay per resource', async () => {
		const ofDisprot = stored();
		const ofPdb = stored({ resource_id: 'pdb' });
		const diff = new DeleteAllDiff(['disprot', 'pdb'], [ofDisprot, ofPdb], reportRemoval as any);

		const counts = await diff.removeReportsNotResubmitted();

		expect(removedIds(0)).toEqual([ofDisprot._id]);
		expect(removedIds(1)).toEqual([ofPdb._id]);
		expect(counts.disprot.removed).toBe(1);
		expect(counts.pdb.removed).toBe(1);
	});

	it('lists as changed only the resources where reports were inserted or removed', () => {
		const changed = getChangedResourceIds({
			unchanged: { alreadyStored: 5, inserted: 0, removed: 0 },
			inserted: { alreadyStored: 5, inserted: 1, removed: 0 },
			removed: { alreadyStored: 5, inserted: 0, removed: 1 },
		});

		expect(changed).toEqual(['inserted', 'removed']);
	});
});
