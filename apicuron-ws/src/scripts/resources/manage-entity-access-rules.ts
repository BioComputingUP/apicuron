import { HttpException, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from 'src/app.module';
import {
	EntityAccess,
	EntityAccessRule,
	MAXIMUM_JUSTIFICATION_LENGTH,
} from 'src/core/schemas/components/entity-access-rule.schema';
import { ExternalEntityAccessRulesService } from 'src/resources/partner-resources/services/external-entity-access-rules.service';

const SCRIPT = 'node dist/scripts/resources/manage-entity-access-rules.js';
const ACCESS_VALUES = Object.values(EntityAccess).join('|');
const USAGE = `Manages the entity access rules of a partner resource.

A rule gives the access status (${ACCESS_VALUES}) of every entity address of the resource that
starts with its address prefix. When several rules match an address, the rule with the longest
address prefix wins. The empty address prefix ("") matches every address, so its rule is the
resource's default. An address that no rule matches is open.

Usage:
  ${SCRIPT} list <resource_id>
  ${SCRIPT} add-or-replace <resource_id> <address_prefix> <${ACCESS_VALUES}> [justification]
  ${SCRIPT} remove <resource_id> <address_prefix>

add-or-replace adds the rule, or replaces the resource's rule with the same address prefix.
The justification explains why access is restricted. It is shown publicly on report pages and in
the API: plain text, at most ${MAXIMUM_JUSTIFICATION_LENGTH} characters, and never personal data.`;

/** One line per rule, longest address prefix first, the order in which they are tried. */
function describeRules(resource_id: string, rules: EntityAccessRule[]): string {
	if (rules.length === 0) {
		return `${resource_id} has no entity access rule: every entity address is open.`;
	}
	const lines = [...rules]
		.sort((first, second) => second.prefix.length - first.prefix.length)
		.map(({ prefix, access, justification }) => {
			const describedPrefix = prefix === '' ? '"" (default)' : `"${prefix}"`;
			return `  ${describedPrefix} -> ${access}${
				justification ? `, justification: "${justification}"` : ''
			}`;
		});
	return [`Entity access rules of ${resource_id}:`, ...lines].join('\n');
}

/** Whether the arguments name a known command with the values it needs. */
function hasValidArguments(
	command: string,
	resource_id?: string,
	address_prefix?: string, // may be "", the resource's default
	access?: string,
): boolean {
	if (!resource_id) {
		return false;
	}
	switch (command) {
		case 'list':
			return true;
		case 'add-or-replace':
			return address_prefix !== undefined && access !== undefined;
		case 'remove':
			return address_prefix !== undefined;
		default:
			return false;
	}
}

async function bootstrap() {
	const logger = new Logger('ManageEntityAccessRulesScript');
	const [command, resource_id, address_prefix, access, justification] =
		process.argv.slice(2);
	if (!hasValidArguments(command, resource_id, address_prefix, access)) {
		logger.error(USAGE);
		process.exit(1);
	}

	const app = await NestFactory.createApplicationContext(AppModule);
	const entityAccessRules = app.get(ExternalEntityAccessRulesService);

	try {
		let rules: EntityAccessRule[];
		if (command === 'add-or-replace') {
			rules = await entityAccessRules.addOrReplaceRule(resource_id, {
				prefix: address_prefix,
				access: access as EntityAccess, // checked by the service
				justification,
			});
		} else if (command === 'remove') {
			const { removed, rules: remainingRules } =
				await entityAccessRules.removeRule(resource_id, address_prefix);
			if (!removed) {
				logger.warn(`${resource_id} has no rule for the address prefix "${address_prefix}"`);
			}
			rules = remainingRules;
		} else {
			rules = await entityAccessRules.listRules(resource_id);
		}
		logger.log(describeRules(resource_id, rules));
	} catch (err) {
		if (err instanceof HttpException) {
			logger.error(err.message); // unknown resource, access or justification not valid
			process.exitCode = 1;
			return;
		}
		throw err;
	} finally {
		await app.close();
	}
}

void bootstrap();
