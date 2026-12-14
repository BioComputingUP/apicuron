import { CreditPolicy } from './policy.types';

/**
 * Version 1 of the default policy for software resources.
 * Published: never edit it. A change to any value or text is a new file and a new version.
 */
export const DEFAULT_SOFTWARE_POLICY_V1: CreditPolicy = {
	id: 'default-software',
	version: 1,
	interpreter: 'github-pr-roles@1',
	general: {
		granularity: {
			value: 'per_person_pr_role',
			changeable: false,
			text: 'Each person earns each credit at most once per pull request.',
		},
		timestamp: {
			value: 'merge_time',
			changeable: false,
			text: 'Credits are dated at the time the pull request was merged.',
		},
	},
	rules: [
		{
			id: 'author',
			text: 'You authored a pull request that was merged.',
			params: {
				label_rules: {
					value: [
						{ term: 'documentation_writing', words: ['doc'] },
						{ term: 'test_writing', words: ['test'] },
						{ term: 'bug_fixing', words: ['bug', 'fix'] },
						{ term: 'feature_building', words: ['enhancement', 'feature'] },
						{ term: 'codebase_maintenance', words: ['chore', 'refactor'] },
					],
					changeable: true,
					text: "A label matches a rule if it contains one of its words, ignoring case. For example, a label 'debug' contains 'bug'. If several rules match, the first in this list wins.",
				},
				fallback_term: {
					value: 'change_shipped',
					changeable: true,
					text: 'Without a matching label you earn this credit.',
				},
				type_sources: {
					value: ['pr_labels', 'closing_issue_labels'],
					changeable: true,
					text: 'Labels are read from these places, in this order. The first place with a matching label decides your credit.',
				},
			},
		},
		{
			id: 'review',
			credits: ['change_reviewing'],
			text: "You reviewed someone else's pull request that was merged.",
			params: {},
			notes: [
				'Several reviews by the same person count once.',
				'Comments inside your own review are part of that review and earn nothing extra.',
			],
		},
		{
			id: 'discussion',
			credits: ['technical_discussion'],
			text: "You commented on someone else's pull request that was merged: in its conversation, or in a review thread started by another person.",
			params: {
				credit_discussion: { value: true, changeable: true, text: 'Whether discussion earns credit at all.' },
			},
		},
		{
			id: 'integration',
			credits: ['change_integration'],
			text: "You merged someone else's pull request.",
			params: {
				credit_self_merge: {
					value: false,
					changeable: true,
					text: 'Whether merging your own pull request earns this credit.',
				},
			},
		},
	],
	not_credited: [
		'Reviewing or commenting on your own pull request (part of authoring).',
		'Pull requests closed without merging.',
		'Activity after the merge.',
		'Bot accounts (filtered when contributions are captured).',
	],
	not_captured: [
		'Issues opened or triaged without a pull request.',
		'Commits pushed directly without a pull request.',
		'Releases, discussions, support outside GitHub.',
		'Co-authors of a pull request (only the author is credited).',
	],
};
