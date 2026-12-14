import { CreditPolicy, findRule, LabelRule, TypeSource } from './policy/policy.types';

export const INTERPRETER_VERSION = 'github-pr-roles@1';
export const GITHUB_PR_MERGED_TYPE = 'it.unipd.biocomputingup.github.pull_request.merged';

export class InterpretationError extends Error {}

/** Where the type of an authored credit came from. Same values as APICURON's EventOutputTypeSource. */
export type CreditTypeSource = 'pr_label' | 'issue_label' | 'none';

// generic structure for the report, TODO: orcid to be resolved 
export interface IntendedReport {
	github_id: string;
	github_login: string;
	activity_term: string;
	timestamp: Date;
	entity_uri: string;
	type_source?: CreditTypeSource; // authored credits only: where the type came from
}

type Account = { id: string; login: string };
type Activity = {
	kind: string;
	account?: Account;
	object_id?: string;
	channel?: string;
	review_object_id?: string;
};

// terms of the rules that always earn the same credit
const TERMS = {
	reviewed: 'change_reviewing',
	discussed: 'technical_discussion',
	merged: 'change_integration',
};

const TYPE_SOURCE_RECORDED_AS: Record<TypeSource, CreditTypeSource> = {
	pr_labels: 'pr_label',
	closing_issue_labels: 'issue_label',
};

/** The term of the first rule with a word contained in one of the labels, ignoring case. */
function termFromLabels(labels: string[], labelRules: LabelRule[]): string | null {
	const lowered = labels.map((label) => label.toLowerCase());
	for (const rule of labelRules) {
		if (lowered.some((label) => rule.words.some((word) => label.includes(word)))) {
			return rule.term; // first match wins
		}
	}
	return null;
}

export function interpretMergedPullRequest(payload: any, policy: CreditPolicy): IntendedReport[] {
	const pr = payload?.data?.pull_request;
	const activities: Activity[] = payload?.data?.activities;
	if (!pr?.url || !pr?.closed_at || !Array.isArray(activities)) {
		throw new InterpretationError('Event is missing pull_request.url, pull_request.closed_at or activities');
	}

	const timestamp = new Date(pr.closed_at);
	const reports = new Map<string, IntendedReport>(); // key: term + account to avoid duplicates
	const credit = (account: Account | undefined, activity_term: string, type_source?: CreditTypeSource) => {
		if (!account?.id) return;
		const key = `${activity_term}|${account.id}`;
		if (!reports.has(key)) {
			reports.set(key, {
				github_id: account.id,
				github_login: account.login,
				activity_term,
				timestamp,
				entity_uri: pr.url,
				...(type_source && { type_source }),
			});
		}
	};

	const author = activities.find((a) => a.kind === 'opened')?.account;
	const isAuthor = (account?: Account) => !!author && account?.id === author.id;

	// Author: the term comes from the first type source with a matching label, otherwise the fallback. Once per PR.
	if (author) {
		const { type_sources, label_rules, fallback_term } = findRule(policy, 'author').params;
		const labelsBySource: Record<TypeSource, string[]> = {
			pr_labels: pr.labels ?? [],
			closing_issue_labels: (payload.data.relationships ?? []).flatMap((r: any) => r?.target?.labels ?? []),
		};
		let term = fallback_term.value;
		let type_source: CreditTypeSource = 'none';
		for (const source of type_sources.value) {
			const matched = termFromLabels(labelsBySource[source], label_rules.value);
			if (matched) {
				term = matched;
				type_source = TYPE_SOURCE_RECORDED_AS[source];
				break;
			}
		}
		credit(author, term, type_source);
	}

	// Reviewers: once each, author excluded. 
	const reviewOwner = new Map<string, string | undefined>(); // useful later to exclude reviewers from commenters
	for (const review of activities.filter((a) => a.kind === 'reviewed')) {
		if (review.object_id) reviewOwner.set(review.object_id, review.account?.id);
		if (!isAuthor(review.account)) credit(review.account, TERMS.reviewed);
	}

	// Discussion: once each, author excluded. A comment inside the commenter's own review is reviewing.
	const creditDiscussion = findRule(policy, 'discussion').params.credit_discussion.value;
	const comments = creditDiscussion ? activities.filter((a) => a.kind === 'commented') : [];
	for (const comment of comments) {
		if (isAuthor(comment.account)) continue;
		const insideOwnReview =
			comment.channel === 'review_thread' &&
			(!comment.review_object_id || reviewOwner.get(comment.review_object_id) === comment.account?.id);
		if (!insideOwnReview) credit(comment.account, TERMS.discussed);
	}

	// Merger: merging one's own PR earns credit only if the policy says so
	const creditSelfMerge = findRule(policy, 'integration').params.credit_self_merge.value;
	const merger = activities.find((a) => a.kind === 'merged')?.account;
	if (creditSelfMerge || !isAuthor(merger)) credit(merger, TERMS.merged);

    // sorting for determinism
	return [...reports.values()].sort(
		(a, b) => a.activity_term.localeCompare(b.activity_term) || a.github_id.localeCompare(b.github_id),
	);
}