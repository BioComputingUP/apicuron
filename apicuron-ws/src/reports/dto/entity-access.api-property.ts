import { ApiPropertyOptions } from '@nestjs/swagger';
import {
	EntityAccess,
	MAXIMUM_JUSTIFICATION_LENGTH,
} from '../../core/schemas/components/entity-access-rule.schema';

// shared by the public report and the report listings, so both document the fields the same way

export const ENTITY_ACCESS_API_PROPERTY: ApiPropertyOptions = {
	enum: Object.values(EntityAccess),
	description:
		'Whether the entity address can be opened by anyone, as a COAR Access Rights term: ' +
		'"open" is open access (http://purl.org/coar/access_right/c_abf2), ' +
		'"restricted" is restricted access (http://purl.org/coar/access_right/c_16ec). ' +
		'Declared by the resource and computed when the report is read.',
};

export const ENTITY_ACCESS_JUSTIFICATION_API_PROPERTY: ApiPropertyOptions = {
	required: false,
	maxLength: MAXIMUM_JUSTIFICATION_LENGTH,
	description:
		'Plain text explaining why access to the entity address is restricted. ' +
		'Present only when the resource gave one.',
};
