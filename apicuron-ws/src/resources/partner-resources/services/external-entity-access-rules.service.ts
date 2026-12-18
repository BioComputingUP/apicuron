import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { EntityAccessRule } from '../../../core/schemas/components/entity-access-rule.schema';
import { Report } from '../../../core/schemas/reports.schema';
import {
	PartnerResource,
	PartnerResourceModel,
} from '../../../core/schemas/resource/partner-resource.schema';
import {
	EntityAccessOfAddress,
	getEntityAccessOfAddress,
} from '../../../util/entity-access.helper';

/** The fields of a report its entity access depends on. */
type ReportEntityAddress = Pick<Report, 'resource_id' | 'entity_uri'>;

/**
 * Reads the entity access rules of partner resources, to tell for each report whether its entity
 * address is open or restricted.
 */
@Injectable()
export class ExternalEntityAccessRulesService {
	constructor(
		@InjectModel(PartnerResource.name)
		private readonly partnerResourceModel: PartnerResourceModel,
	) {}

	/**
	 * The entity access of each report, in the order of the reports. The rules are read from the
	 * resources themselves, as the copy of the resource stored on a report is not kept up to date.
	 */
	async getEntityAccessOfReports(
		reports: ReportEntityAddress[],
	): Promise<EntityAccessOfAddress[]> {
		const rulesByResourceId = await this.findRulesByResourceId(
			reports.map((report) => report.resource_id),
		);
		return reports.map((report) =>
			getEntityAccessOfAddress(
				report.entity_uri,
				rulesByResourceId.get(report.resource_id),
			),
		);
	}

	/** The rules of each listed resource, in one query; undefined for a resource without rules. */
	private async findRulesByResourceId(
		resource_ids: string[],
	): Promise<Map<string, EntityAccessRule[] | undefined>> {
		const resources = await this.partnerResourceModel
			.find(
				{ resource_id: { $in: [...new Set(resource_ids)] } },
				{ resource_id: 1, entity_access_rules: 1 },
			)
			.lean<Pick<PartnerResource, 'resource_id' | 'entity_access_rules'>[]>();
		return new Map(
			resources.map((resource) => [resource.resource_id, resource.entity_access_rules]),
		);
	}
}
