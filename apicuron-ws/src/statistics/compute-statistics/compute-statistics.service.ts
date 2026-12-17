import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { MongoServerError } from 'mongodb';
import { FilterQuery, LeanDocument, Model } from 'mongoose';
import { Report, ReportDocument } from '../../core/schemas/reports.schema';
import { PartnerResourceDocument } from '../../core/schemas/resource/partner-resource.schema';
import {
	Statistics,
	StatisticsDocument,
} from '../../core/schemas/statistics.schema';
import { TermDocument } from '../../core/schemas/terms.schema';
import { UserDocument } from '../../core/schemas/user.schema';
import { PartnerResourcesService } from '../../resources/partner-resources/services/partner-resources.service';
import { ReportRemovalService } from '../../core/services/report-removal.service';
import { updateMaxDate, updateMinDate } from '../../util/date.helper';
import {
	computeAggregatePrivacyField,
	computePrivacyField,
} from '../../util/privacy.helper';
import {
	BaseAggregationResult,
	StatisticsReportAggregator,
} from '../aggregation/aggregate-reports.service';
@Injectable()
export class ComputeStatisticsService {
	logger = new Logger(ComputeStatisticsService.name);
	constructor(
		private reportRemoval: ReportRemovalService,
		@InjectModel(Statistics.name)
		protected statModel: Model<StatisticsDocument>,
		protected partnerResourceService: PartnerResourcesService,
		private reportAggregator: StatisticsReportAggregator,
	) {}

	private getRelatedStatsFilter(
		report: ReportDocument | Report | LeanDocument<Report>,
	): FilterQuery<StatisticsDocument> {
		const statFilter: FilterQuery<StatisticsDocument> = {};
		if (report.curator_orcid) {
			statFilter.curator_orcid = report.curator_orcid;
		}
		if (report.resource_id) {
			statFilter.resource_id = report.resource_id;
		}
		if (report.league) {
			statFilter.league = report.league;
		}
		return statFilter;
	}

	private getRelatedTermFilter(
		report: ReportDocument | Report | LeanDocument<Report>,
	): FilterQuery<TermDocument> & {
		resource_id: string;
		activity_term: string;
		league: string;
	} {
		const { resource_id, activity_term, league } = report;
		return {
			resource_id,
			activity_term,
			league,
		};
	}

	async upsertStatByReport(
		report: (ReportDocument | Report | LeanDocument<Report>) & {
			count?: number;
		},
	): Promise<void> {
		this.logger.debug('Upserting stat by report');
		const { resource_id, curator_orcid, activity_term, league } = report;
		const reportCount = report.count ?? 1;

		if (!reportCount) {
			this.logger.error(
				'ReportCount was found null or undefined' + reportCount,
			);
		}

		const term =
			report.term ??
			(await this.reportAggregator.getTerm(this.getRelatedTermFilter(report)));
		if (!term) {
			this.logger.warn(
				`Warning, report found with term ${activity_term} but no corresponding term was found, removing the reports of that term`,
			);

			await this.reportRemoval.removeReports(this.getRelatedTermFilter(report));
			return;
		}
		const scoreIncrement = term.score * reportCount;

		try {
			await this.statModel.findOneAndUpdate(
				this.getRelatedStatsFilter(report),
				{
					$inc: {
						[term.activity_category + '_count']: reportCount,
						total_count: reportCount,
						[term.activity_category + '_score']: scoreIncrement,
						total_score: scoreIncrement,
					},
					$min: {
						first_contribution: report.timestamp,
					},
					$max: {
						last_contribution: report.timestamp,
					},
					$setOnInsert: {
						curator_orcid,
						resource_id,
						league,
						resource: report.resource,
						user: report.user ?? null,
						league_data: report.league_data,
					},
				},
				{
					upsert: true,
					rawResult: true,
				},
			);
			this.logger.debug(
				`upserted Regular Statistics for user ${report.curator_orcid} at resource ${report.resource_id} and league ${report.league}`,
			);
			return;
		} catch (err: any) {
			if (!(err instanceof MongoServerError) || err.code != 11000) {
				this.logger.error(err.message, err.stack, err.name);
				throw new Error(
					`Failed to update statistics for user: ${curator_orcid} at the resource ${resource_id} `,
				);
			}
			this.logger.verbose('Error upserting document update, attempt to update');

			await this.statModel.findOneAndUpdate(
				this.getRelatedStatsFilter(report),
				{
					$inc: {
						[term.activity_category + '_count']: reportCount,
						total_count: reportCount,
						[term.activity_category + '_score']: scoreIncrement,
						total_score: scoreIncrement,
					},
					$min: {
						first_contribution: report.timestamp,
					},
					$max: {
						last_contribution: report.timestamp,
					},
				},
			);

			this.logger.debug(
				`updated statistics for user ${report.curator_orcid} at resource ${report.resource_id} and league ${report.league}`,
			);

			return;
		}
	}

	updateSingleStat(stat: StatisticsDocument, report: BaseAggregationResult) {
		const { term, league_data } = report;
		stat.privacy = computeAggregatePrivacyField(
			{ privacy: league_data.visibility },
			report,
		);
		const activity_category = term.activity_category;
		const score = term.score;
		stat[`${activity_category}_count`] += report.count;
		stat[`${activity_category}_score`] += report.count * score;
		if (!stat[`${activity_category}_terms`]) {
			stat[`${activity_category}_terms`] = [];
		}

		stat.total_count += report.count;
		stat.total_score += report.count * score;

		stat.last_contribution = updateMaxDate(
			stat.last_contribution,
			report.last_contribution,
		);
		stat.first_contribution = updateMinDate(
			stat.first_contribution,
			report.first_contribution,
		);
	}

	/**
	 * Computes statistics based on the provided filter.
	 * @param filter - The filter query to apply when fetching reports.
	 * @returns {Promise<void>} - A promise that resolves when the statistics computation is complete.
	 */
	async computeStatistics(filter: FilterQuery<ReportDocument> = {}) {
		// const statFilter = this.getRelatedStatsFilter(new this.reportModel(filter));

		// const delResponse = await this.statModel.deleteMany(statFilter);

		// this.logger.debug(
		// 	`Deleted ${delResponse.deletedCount} documents, acknowledged ${delResponse.acknowledged} `,
		// );
		const statSaves$: Promise<StatisticsDocument>[] = [];

		const reportsByTerms = this.reportAggregator.iterate(filter);

		let currentStat: StatisticsDocument | null = null;
		for await (const report of reportsByTerms) {
			if (!currentStat) {
				// instantiate a new stat object if the current stat is null
				currentStat = new this.statModel({
					resource_id: report.resource_id,
					curator_orcid: report.curator_orcid,
					league: report.league,
					league_data: report.league_data,
					resource: report.resource,
					user: report.user,
				});
			}
			if (
				currentStat.resource_id != report.resource_id ||
				currentStat.curator_orcid != report.curator_orcid ||
				currentStat.league != report.league
			) {
				statSaves$.push(currentStat.save());
				currentStat = new this.statModel({
					resource_id: report.resource_id,
					curator_orcid: report.curator_orcid,
					league: report.league,
					league_data: report.league_data,
					resource: report.resource,
					user: report.user,
				});
			}

			this.updateSingleStat(currentStat, report);
		}

		if (currentStat) {
			statSaves$.push(currentStat.save());
		}

		await Promise.all(statSaves$);

		this.logger.debug(`Computed ${statSaves$.length} statistics`);
	}

	async incrementStatByReport(
		report: ReportDocument | Report | LeanDocument<Report>,
		term: TermDocument,
		resource: PartnerResourceDocument,
		user?: UserDocument,
	): Promise<void> {
		this.logger.debug(
			`Incrementing stat for resource ${resource.resource_id} by report from ${report.curator_orcid}`,
		);
		const statFilter = await this.getRelatedStatsFilter(report);

		const statExists = await this.statModel.findOne(statFilter);
		if (!!statExists) {
			return await this.upsertStatByReport(report);
		}
		const { _id, ...termWithoutId } = term;

		const stat = new this.statModel({
			...statFilter,
			total_count: 1,
			total_score: 1 * term.score,
			[term.activity_category + '_count']: 1,
			[term.activity_category + '_score']: 1 * term.score,
			[term.activity_category + '_terms']: [
				{
					...termWithoutId,
					count: 1,
					sum: term.score,
				},
			],
			first_contribution: report.timestamp,
			last_contribution: report.timestamp,
			league_data: resource.getLeague(report.league),
			resource,
			user: user ?? null,
		});
		stat.privacy = computePrivacyField(resource, user, stat);
		try {
			await stat.save();
			return;
		} catch (err) {
			this.logger.error(
				`Failed to insert stat for user ${report.curator_orcid} at resource ${report}: \n${err}`,
			);
			if (err instanceof MongoServerError && err.code == 11000) {
				this.logger.error(
					`Failed to insert stat for user ${report.curator_orcid} at resource ${report.resource_id}, retrying`,
				);
				return await this.incrementStatByReport(report, term, resource, user);
			}
		}
	}
}
