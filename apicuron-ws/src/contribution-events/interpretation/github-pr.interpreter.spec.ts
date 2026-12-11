const events: any[] = require('./__fixtures__/disprot-events.json');
import { InterpretationError, interpretMergedPullRequest } from './github-pr.interpreter';
import { DEFAULT_SOFTWARE_POLICY_V1 } from './policy/default-software.v1';
import { CreditPolicy, findRule } from './policy/policy.types';

const eventFor = (pr: number) => events.find((e) => e.subject === `pull_request/${pr}`);
const authorIdOf = (event: any) => event.data.activities.find((a: any) => a.kind === 'opened')?.account?.id;
const summarize = (payload: unknown, policy: CreditPolicy = DEFAULT_SOFTWARE_POLICY_V1) =>
	interpretMergedPullRequest(payload, policy).map((r) => `${r.github_login}:${r.activity_term}`);

describe('interpretMergedPullRequest', () => {
	it.each([
		[115, ['adelbke:change_integration', 'adelbke:change_reviewing', 'adelbke:technical_discussion', 'geekn0rd:feature_building']],
		[120, ['adelbke:bug_fixing']],
		[93, ['adelbke:change_integration', 'adelbke:change_reviewing', 'geekn0rd:bug_fixing']],
		[101, ['adelbke:change_integration', 'adelbke:technical_discussion', 'geekn0rd:change_shipped']],
		[10, ['adelbke:change_integration', 'geekn0rd:feature_building']],
		[8, ['geekn0rd:technical_discussion', 'adelbke:change_shipped']],
		[2, ['adelbke:change_integration', 'adelbke:change_reviewing', 'geekn0rd:bug_fixing']],
		[87, ['adelbke:change_integration', 'adelbke:change_reviewing', 'adelbke:technical_discussion', 'geekn0rd:bug_fixing']],
	])('reference case PR #%i', (pr, expected) => {
		expect(summarize(eventFor(pr)).sort()).toEqual([...expected].sort());
	});

	it.each([
		[120, 'pr_label'],
		[2, 'pr_label'],
		[115, 'issue_label'],
		[93, 'issue_label'],
		[101, 'none'],
	])('type_source of the authored credit for PR #%i is %s', (pr, expected) => {
		const event = eventFor(pr);
		const authored = interpretMergedPullRequest(event, DEFAULT_SOFTWARE_POLICY_V1).filter((r) => r.type_source !== undefined);
		expect(authored).toHaveLength(1);
		expect(authored[0].github_id).toBe(authorIdOf(event));
		expect(authored[0].type_source).toBe(expected);
	});

	it('sets type_source only on authored reports', () => {
		for (const event of events) {
			const authorId = authorIdOf(event);
			const reports = interpretMergedPullRequest(event, DEFAULT_SOFTWARE_POLICY_V1);
			const typed = reports.filter((r) => 'type_source' in r);
			expect(typed).toHaveLength(authorId ? 1 : 0);
			for (const report of typed) {
				expect(report.github_id).toBe(authorId);
				expect(['change_reviewing', 'technical_discussion', 'change_integration']).not.toContain(
					report.activity_term,
				);
			}
		}
	});

	it('throws when required fields are missing', () => {
		expect(() => interpretMergedPullRequest({}, DEFAULT_SOFTWARE_POLICY_V1)).toThrow(InterpretationError);
	});

	it('matches the recorded baseline for all fixture events', () => {
        // If the changes are intended, bump INTERPRETER_VERSION and update the snapshot with npx jest -u.
		const baseline = events
			.map((e) => ({ pr: e.subject, reports: summarize(e) }))
			.sort((a, b) => a.pr.localeCompare(b.pr));
		expect(baseline).toMatchSnapshot();
	});
});
/** The default policy with some parameter values replaced. */
function policyWith(change: (policy: CreditPolicy) => void): CreditPolicy {
	const policy = JSON.parse(JSON.stringify(DEFAULT_SOFTWARE_POLICY_V1)) as CreditPolicy;
	change(policy);
	return policy;
}

const account = (login: string) => ({ id: `id-${login}`, login });

/** A merged PR opened by alice and merged by erin, with the given labels and extra activities. */
function syntheticEvent({
	labels = [] as string[],
	issueLabels = [] as string[],
	merger = 'erin',
	activities = [] as object[],
}) {
	return {
		data: {
			pull_request: { url: 'https://github.com/o/r/pull/1', closed_at: '2026-01-01T00:00:00Z', labels },
			relationships: [{ target: { labels: issueLabels } }],
			activities: [
				{ kind: 'opened', account: account('alice') },
				...activities,
				{ kind: 'merged', account: account(merger) },
			],
		},
	};
}

describe('interpretMergedPullRequest with a modified policy', () => {
	it('credits the author who merged their own PR when credit_self_merge is true', () => {
		const selfMerge = policyWith((p) => (findRule(p, 'integration').params.credit_self_merge.value = true));
		expect(summarize(eventFor(8))).not.toContain('adelbke:change_integration');
		expect(summarize(eventFor(8), selfMerge)).toContain('adelbke:change_integration');
	});

	it('gives no technical_discussion when credit_discussion is false', () => {
		const noDiscussion = policyWith((p) => (findRule(p, 'discussion').params.credit_discussion.value = false));
		expect(summarize(eventFor(115))).toContain('adelbke:technical_discussion');
		expect(summarize(eventFor(115), noDiscussion)).toEqual(
			summarize(eventFor(115)).filter((credit) => !credit.endsWith(':technical_discussion')),
		);
	});

	it('types the PR with custom label rules that replace the default ones', () => {
		const custom = policyWith(
			(p) =>
				(findRule(p, 'author').params.label_rules.value = [
					{ term: 'feature_building', words: ['term-request'] },
					{ term: 'codebase_maintenance', words: ['obsolete'] },
				]),
		);
		expect(summarize(syntheticEvent({ labels: ['Term-Request'] }), custom)).toContain('alice:feature_building');
		expect(summarize(syntheticEvent({ labels: ['obsolete terms'] }), custom)).toContain('alice:codebase_maintenance');
		expect(summarize(syntheticEvent({ labels: ['bug'] }), custom)).toContain('alice:change_shipped');
	});

	it('picks the first matching entry of label_rules', () => {
		const reversed = policyWith((p) => findRule(p, 'author').params.label_rules.value.reverse());
		const event = syntheticEvent({ labels: ['bug', 'documentation'] });
		expect(summarize(event)).toContain('alice:documentation_writing');
		expect(summarize(event, reversed)).toContain('alice:bug_fixing');
	});

	it('reads the type only from closing issues when type_sources is ["closing_issue_labels"]', () => {
		const issuesOnly = policyWith((p) => (findRule(p, 'author').params.type_sources.value = ['closing_issue_labels']));
		const event = syntheticEvent({ labels: ['bug'], issueLabels: ['feature'] });
		expect(summarize(event)).toContain('alice:bug_fixing');
		const authored = interpretMergedPullRequest(event, issuesOnly).find((r) => r.github_login === 'alice');
		expect(authored).toMatchObject({ activity_term: 'feature_building', type_source: 'issue_label' });
	});

	it('gives fallback_term to an authored PR without a matching label', () => {
		const otherFallback = policyWith((p) => (findRule(p, 'author').params.fallback_term.value = 'term_contributed'));
		const authored = interpretMergedPullRequest(syntheticEvent({ labels: ['question'] }), otherFallback).find(
			(r) => r.github_login === 'alice',
		);
		expect(authored).toMatchObject({ activity_term: 'term_contributed', type_source: 'none' });
	});

	it('gives the fallback term to every authored PR when type_sources is empty', () => {
		const noSources = policyWith((p) => (findRule(p, 'author').params.type_sources.value = []));
		const event = syntheticEvent({ labels: ['bug'], issueLabels: ['feature'] });
		const authored = interpretMergedPullRequest(event, noSources).find((r) => r.github_login === 'alice');
		expect(authored).toMatchObject({ activity_term: 'change_shipped', type_source: 'none' });
	});
});

describe('interpretMergedPullRequest review-thread comments', () => {
	it("credits discussion only for comments in a review started by another person", () => {
		const event = syntheticEvent({
			activities: [
				{ kind: 'reviewed', account: account('bob'), object_id: 'R1' },
				{ kind: 'reviewed', account: account('carol'), object_id: 'R2' },
				// carol replies in bob's review: discussion
				{ kind: 'commented', account: account('carol'), channel: 'review_thread', review_object_id: 'R1' },
				// bob comments inside his own review: nothing extra
				{ kind: 'commented', account: account('bob'), channel: 'review_thread', review_object_id: 'R1' },
				// dave's review-thread comment has no review to attach to: nothing
				{ kind: 'commented', account: account('dave'), channel: 'review_thread' },
			],
		});
		expect(summarize(event).sort()).toEqual(
			[
				'alice:change_shipped',
				'bob:change_reviewing',
				'carol:change_reviewing',
				'carol:technical_discussion',
				'erin:change_integration',
			].sort(),
		);
	});
});
