import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Term, TermDocument } from '../../core/schemas/terms.schema';
import { creditableTerms, ruleCredits } from '../interpretation/policy/creditable-terms';
import { CreditPolicy } from '../interpretation/policy/policy.types';
import { PolicyStore } from '../repository/policy.store';

export interface PublicCreditPolicy {
	policy: CreditPolicy;
	resource_version: number | null;
	rule_credits: Record<string, string[]>; // rule id -> terms that rule can credit
	term_names: Record<string, string>;
}

/** Builds what the public rules page of a resource shows: its policy, what each rule credits, and the terms' names. */
@Injectable()
export class CreditPolicyService {
	constructor(
		private readonly policyStore: PolicyStore,
		@InjectModel(Term.name) private readonly termModel: Model<TermDocument>,
	) {}

	async getPublicPolicy(resourceId: string): Promise<PublicCreditPolicy> {
		const { policy, reference } = await this.policyStore.getEffective(resourceId);
		const rule_credits = Object.fromEntries(policy.rules.map((rule) => [rule.id, ruleCredits(rule)]));
		const term_names = await this.findTermNames(resourceId, creditableTerms(policy));
		return { policy, resource_version: reference.resource_version, rule_credits, term_names };
	}

	/** Each term's display name on the resource, or the term id when the resource has no such term. */
	private async findTermNames(resourceId: string, terms: string[]): Promise<Record<string, string>> {
		const found = await this.termModel
			.find({ resource_id: resourceId, activity_term: { $in: terms } }, { activity_term: 1, activity_name: 1 })
			.lean();
		return Object.fromEntries(
			terms.map((term) => [term, found.find((t) => t.activity_term === term)?.activity_name ?? term]),
		);
	}
}
