import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SourceSystem } from './resource-source.schema';


export const ReportOrigin = {
	SUBMISSION: 'submission', // was submitted by a resource
	INTERPRETATION: 'interpretation', // interpreted from another event
} as const;
export type ReportOrigin = (typeof ReportOrigin)[keyof typeof ReportOrigin];

@Schema({ _id: false })
export class CreditedAccount {
	@Prop({ required: true, type: String, enum: Object.values(SourceSystem) })
	system: SourceSystem;

	@Prop({ required: true, type: String })
	id: string;
}
export const CreditedAccountSchema = SchemaFactory.createForClass(CreditedAccount);

@Schema({ _id: false })
export class Provenance {
	@Prop({ required: true, type: String })
	source: string;

	@Prop({ required: true, type: String })
	event_id: string;

	@Prop({ required: true, type: String })
	interpreter_version: string;

	@Prop({ required: true, type: CreditedAccountSchema })
	account: CreditedAccount;
}
export const ProvenanceSchema = SchemaFactory.createForClass(Provenance);

export const ReportHistoryType = {
	CREATED: 'created',
	REMOVED: 'removed',
	RESTORED: 'restored',
} as const;
export type ReportHistoryType =
	(typeof ReportHistoryType)[keyof typeof ReportHistoryType];

/** One change of a report's state. Who made the change is never recorded. */
@Schema({ _id: false })
export class ReportHistoryEntry {
	@Prop({ required: true, type: String, enum: Object.values(ReportHistoryType) })
	type: ReportHistoryType;

	@Prop({ required: true, type: Date })
	at: Date;
}
export const ReportHistoryEntrySchema =
	SchemaFactory.createForClass(ReportHistoryEntry);

@Schema({ _id: false })
export class ReportMetadata {
	@Prop({ required: true, type: Date })
	recorded_at: Date;

	@Prop({ required: true, type: String, enum: Object.values(ReportOrigin) })
	origin: ReportOrigin;

	@Prop({ type: Date })
	backfilled_at?: Date; // set by the backfill script on every document it writes

	@Prop({ type: ProvenanceSchema })
	provenance?: Provenance;

	// optional only until the migration has filled it on reports stored before it existed
	@Prop({ type: [ReportHistoryEntrySchema], default: undefined })
	history?: ReportHistoryEntry[];
}
export const ReportMetadataSchema = SchemaFactory.createForClass(ReportMetadata);

@Schema({ _id: false })
export class PendingReportMetadata {
	@Prop({ type: String, enum: Object.values(ReportOrigin) })
	origin?: ReportOrigin;

	@Prop({ type: ProvenanceSchema })
	provenance?: Provenance;
}
export const PendingReportMetadataSchema = SchemaFactory.createForClass(PendingReportMetadata);
