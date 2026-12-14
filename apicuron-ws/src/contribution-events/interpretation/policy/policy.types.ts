/** Where the type of an authored pull request is read from. */
export type TypeSource = 'pr_labels' | 'closing_issue_labels';

/** A value the interpreter reads, with the text shown to contributors. */
export interface PolicyParam<T> {
	value: T;
	changeable: boolean;
	text: string;
}

/** An authored pull request with a label containing one of the words earns the term. */
export interface LabelRule {
	term: string;
	words: string[];
}

interface PolicyRule<Id extends string, Params> {
	id: Id;
	text: string;
	params: Params;
	notes?: string[];
}

/** A rule that always earns the same credits. */
interface FixedCreditRule<Id extends string, Params> extends PolicyRule<Id, Params> {
	credits: string[];
}

// the author's credits are its label_rules terms and fallback_term, so there is no credits list to keep in step
export type AuthorRule = PolicyRule<
	'author',
	{
		type_sources: PolicyParam<TypeSource[]>;
		label_rules: PolicyParam<LabelRule[]>;
		fallback_term: PolicyParam<string>;
	}
>;
export type ReviewRule = FixedCreditRule<'review', Record<string, never>>;
export type DiscussionRule = FixedCreditRule<'discussion', { credit_discussion: PolicyParam<boolean> }>;
export type IntegrationRule = FixedCreditRule<'integration', { credit_self_merge: PolicyParam<boolean> }>;
export type CreditRule = AuthorRule | ReviewRule | DiscussionRule | IntegrationRule;

export interface CreditPolicy {
	id: string;
	version: number;
	interpreter: string;
	general: {
		granularity: PolicyParam<string>;
		timestamp: PolicyParam<string>;
	};
	rules: CreditRule[];
	not_credited: string[];
	not_captured: string[];
}

/** The rule of the policy with this id, typed by id. */
export function findRule<Id extends CreditRule['id']>(
	policy: CreditPolicy,
	id: Id,
): Extract<CreditRule, { id: Id }> {
	const rule = policy.rules.find((r): r is Extract<CreditRule, { id: Id }> => r.id === id);
	if (!rule) throw new Error(`Policy ${policy.id}@${policy.version} has no "${id}" rule`);
	return rule;
}

/** Which policy produced a credit: the base policy version, and the resource's settings version if it has any. */
export interface PolicyReference {
	id: string;
	base_version: number;
	resource_version: number | null;
}

/** The policy that applies to a resource, with the reference to record on what it produces. */
export interface EffectivePolicy {
	policy: CreditPolicy;
	reference: PolicyReference;
}
