import {
	BadRequestException,
	Injectable,
	NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import {
	EntityAccess,
	EntityAccessRule,
	MAXIMUM_JUSTIFICATION_LENGTH,
} from '../../../core/schemas/components/entity-access-rule.schema';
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
 * Keeps the entity access rules of partner resources, and tells for each report whether its
 * entity address is open or restricted under them.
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

	/**
	 * The rules of a resource, as maintainers see them.
	 *
	 * @throws NotFoundException when the resource does not exist.
	 */
	async listRules(resource_id: string): Promise<EntityAccessRule[]> {
		const resource = await this.partnerResourceModel
			.findOne({ resource_id }, { entity_access_rules: 1 })
			.lean<Pick<PartnerResource, 'entity_access_rules'> | null>();
		if (!resource) {
			throw new NotFoundException(`Resource with ID ${resource_id} not found.`);
		}
		return resource.entity_access_rules ?? [];
	}

	/**
	 * Adds the rule, or replaces the resource's rule with the same prefix, so a prefix has at most
	 * one rule. Returns the resulting rules.
	 *
	 * @throws BadRequestException when the access or the justification is not valid.
	 * @throws NotFoundException when the resource does not exist.
	 */
	async addOrReplaceRule(
		resource_id: string,
		rule: EntityAccessRule,
	): Promise<EntityAccessRule[]> {
		assertValidRule(rule);
		const otherRules = (await this.listRules(resource_id)).filter(
			(existingRule) => existingRule.prefix !== rule.prefix,
		);
		const ruleToSave: EntityAccessRule = rule.justification
			? rule
			: { prefix: rule.prefix, access: rule.access }; // an empty justification is no justification
		return await this.saveRules(resource_id, [...otherRules, ruleToSave]);
	}

	/**
	 * Removes the resource's rule with this prefix. Returns whether there was one, and the
	 * resulting rules.
	 *
	 * @throws NotFoundException when the resource does not exist.
	 */
	async removeRule(
		resource_id: string,
		prefix: string,
	): Promise<{ removed: boolean; rules: EntityAccessRule[] }> {
		const rules = await this.listRules(resource_id);
		const remainingRules = rules.filter((rule) => rule.prefix !== prefix);
		if (remainingRules.length === rules.length) {
			return { removed: false, rules };
		}
		return { removed: true, rules: await this.saveRules(resource_id, remainingRules) };
	}

	/**
	 * Stores the rules of the resource, leaving the field out when there are none, as on a resource
	 * that never had rules. Only the resource itself is updated: the copies of it kept on reports
	 * are never read for entity access.
	 */
	private async saveRules(
		resource_id: string,
		rules: EntityAccessRule[],
	): Promise<EntityAccessRule[]> {
		const update =
			rules.length > 0
				? { $set: { entity_access_rules: rules } }
				: { $unset: { entity_access_rules: 1 } };
		const resource = await this.partnerResourceModel
			.findOneAndUpdate({ resource_id }, update, { new: true, runValidators: true })
			.lean<Pick<PartnerResource, 'entity_access_rules'> | null>();
		if (!resource) {
			throw new NotFoundException(`Resource with ID ${resource_id} not found.`);
		}
		return resource.entity_access_rules ?? [];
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

/**
 * Checks what a maintainer gives, with a message they can act on; the schema checks the same
 * again when the rules are saved.
 *
 * @throws BadRequestException naming the value that is not valid.
 */
function assertValidRule(rule: EntityAccessRule): void {
	const accessValues: string[] = Object.values(EntityAccess);
	if (!accessValues.includes(rule.access)) {
		throw new BadRequestException(
			`The access "${rule.access}" is not valid, it must be one of: ${accessValues.join(', ')}.`,
		);
	}
	if ((rule.justification?.length ?? 0) > MAXIMUM_JUSTIFICATION_LENGTH) {
		throw new BadRequestException(
			`The justification has ${rule.justification?.length} characters, it can have at most ${MAXIMUM_JUSTIFICATION_LENGTH}.`,
		);
	}
}
