import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

/** Whether anyone can open an entity address, or only people with access to the resource. */
export const EntityAccess = {
	OPEN: 'open',
	RESTRICTED: 'restricted',
} as const;
export type EntityAccess = (typeof EntityAccess)[keyof typeof EntityAccess];

export const MAXIMUM_JUSTIFICATION_LENGTH = 200;

/**
 * Gives the access status of every entity address of a resource that starts with its prefix.
 * When several rules match an address, the one with the longest prefix wins.
 */
@Schema({ _id: false })
export class EntityAccessRule {
	// the beginning of the addresses the rule applies to; "" matches every address, so the rule
	// with the empty prefix is the resource's default. Not `required`: Mongoose rejects "" as missing.
	@Prop({ type: String })
	prefix: string;

	@Prop({ required: true, type: String, enum: Object.values(EntityAccess) })
	access: EntityAccess;

	// public plain text saying why access is restricted; must never contain personal data
	@Prop({ type: String, maxlength: MAXIMUM_JUSTIFICATION_LENGTH })
	justification?: string;
}

export const EntityAccessRuleSchema =
	SchemaFactory.createForClass(EntityAccessRule);
