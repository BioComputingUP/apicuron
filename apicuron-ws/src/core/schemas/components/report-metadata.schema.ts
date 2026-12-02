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
