/* eslint-disable @typescript-eslint/no-explicit-any */
import { ComputeStatisticsService } from './compute-statistics.service';

describe('ComputeStatisticsService', () => {
	describe('upsertStatByReport', () => {
		it('keeps the earliest first contribution and the latest last contribution', async () => {
			const statModel = { findOneAndUpdate: jest.fn().mockResolvedValue({}) };
			const service = new ComputeStatisticsService(
				{} as any,
				statModel as any,
				{} as any,
				{} as any,
			);
			const timestamp = new Date('2024-01-01T00:00:00.000Z');

			await service.upsertStatByReport({
				resource_id: 'res_1',
				curator_orcid: '0000-0000-0000-0001',
				activity_term: 'term_1',
				league: 'default',
				timestamp,
				term: { activity_category: 'curation', score: 1 },
			} as any);

			const update = statModel.findOneAndUpdate.mock.calls[0][1];
			expect(update.$min).toEqual({ first_contribution: timestamp });
			expect(update.$max).toEqual({ last_contribution: timestamp });
			expect(update.$set?.last_contribution).toBeUndefined();
			expect(update.$setOnInsert.first_contribution).toBeUndefined();
		});
	});
});
