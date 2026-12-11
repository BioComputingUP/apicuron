import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { SourceSystem } from '../../core/schemas/components/resource-source.schema';
import {
	PartnerResource,
	PartnerResourceDocument,
} from '../../core/schemas/resource/partner-resource.schema';
import { DEFAULT_SOFTWARE_POLICY_V1 } from '../interpretation/policy/default-software.v1';
import { EffectivePolicy } from '../interpretation/policy/policy.types';

export const POLICY_NOT_APPLICABLE_MESSAGE =
	'This resource submits its own reports; no interpretation rules apply.';

/**
 * Gives the credit policy that applies to a resource's GitHub contributions.
 * The only way the processor, the public endpoint and scripts get a policy.
 */
@Injectable()
export class PolicyStore {
	constructor(
		@InjectModel(PartnerResource.name)
		private readonly resourceModel: Model<PartnerResourceDocument>,
	) {}

	/** @throws NotFoundException when the resource does not exist or has no GitHub source. */
	async getEffective(resourceId: string): Promise<EffectivePolicy> {
		const resource = await this.resourceModel
			.findOne({ resource_id: resourceId }, { sources: 1 })
			.lean();
		if (!resource) {
			throw new NotFoundException(`Resource (${resourceId}) Not Found`);
		}
		if (!resource.sources?.some((source) => source.system === SourceSystem.GITHUB)) {
			throw new NotFoundException(POLICY_NOT_APPLICABLE_MESSAGE);
		}
		const policy = DEFAULT_SOFTWARE_POLICY_V1;
		return {
			policy,
			reference: { id: policy.id, base_version: policy.version, resource_version: null },
		};
	}
}
