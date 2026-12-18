/* eslint-disable @typescript-eslint/no-explicit-any */
import { AchievementState } from '../../core/enums';
import { ComputeMedalsService } from './compute-medals.service';

const MEDAL_DEF = {
	name: 'all_time_top',
	resource_id: 'disprot',
	league: 'default',
	score_relative: 2,
} as any;

/** A medal as stored, holding the rank and state of an earlier computation. */
function storedMedal(id: string, rankIndex: number, state: AchievementState) {
	return {
		_id: id,
		score_relative_index: rankIndex,
		count_relative_index: rankIndex,
		state,
		score_relative_valid: state === AchievementState.achieved,
	};
}

describe('ComputeMedalsService', () => {
	let service: ComputeMedalsService;
	let medalModelMock: { find: jest.Mock; bulkWrite: jest.Mock };

	/** The medals the database returns, already in rank order. */
	function givenMedalsInRankOrder(medals: ReturnType<typeof storedMedal>[]) {
		const query = {
			sort: jest.fn().mockReturnThis(),
			lean: jest.fn().mockResolvedValue(medals),
		};
		medalModelMock.find.mockReturnValue(query);
	}

	beforeEach(() => {
		medalModelMock = {
			find: jest.fn(),
			bulkWrite: jest.fn().mockResolvedValue({}),
		};
		service = new ComputeMedalsService(
			{} as any,
			{} as any,
			{} as any,
			{} as any,
			medalModelMock as any,
			{} as any,
		);
	});

	describe('updateRanksAndEarnedStates', () => {
		it('gives an overtaken medal its new rank and moves the overtaking one up', async () => {
			// "b" now has the highest score, and was ranked second before
			givenMedalsInRankOrder([
				storedMedal('b', 1, AchievementState.achieved),
				storedMedal('a', 0, AchievementState.achieved),
			]);

			await service.updateRanksAndEarnedStates(MEDAL_DEF);

			expect(medalModelMock.bulkWrite).toHaveBeenCalledWith([
				{
					updateOne: {
						filter: { _id: 'b' },
						update: {
							$set: {
								score_relative_index: 0,
								count_relative_index: 0,
								state: AchievementState.achieved,
								score_relative_valid: true,
							},
						},
					},
				},
				{
					updateOne: {
						filter: { _id: 'a' },
						update: {
							$set: {
								score_relative_index: 1,
								count_relative_index: 1,
								state: AchievementState.achieved,
								score_relative_valid: true,
							},
						},
					},
				},
			]);
		});

		it('returns a medal pushed out of the top ranks to in progress', async () => {
			// "c" entered the top 2, pushing "b" to third
			givenMedalsInRankOrder([
				storedMedal('a', 0, AchievementState.achieved),
				storedMedal('c', 2, AchievementState.progress),
				storedMedal('b', 1, AchievementState.achieved),
			]);

			const earnedCount = await service.updateRanksAndEarnedStates(MEDAL_DEF);

			const [changes] = medalModelMock.bulkWrite.mock.calls[0];
			expect(changes.map((change) => change.updateOne.filter._id)).toEqual(['c', 'b']);
			expect(changes[1].updateOne.update.$set).toEqual({
				score_relative_index: 2,
				count_relative_index: 2,
				state: AchievementState.progress,
				score_relative_valid: false,
			});
			expect(earnedCount).toBe(2);
		});

		it('writes nothing when every rank and state is unchanged', async () => {
			givenMedalsInRankOrder([
				storedMedal('a', 0, AchievementState.achieved),
				storedMedal('b', 1, AchievementState.achieved),
				storedMedal('c', 2, AchievementState.progress),
			]);

			await service.updateRanksAndEarnedStates(MEDAL_DEF);

			expect(medalModelMock.bulkWrite).not.toHaveBeenCalled();
		});
	});
});
