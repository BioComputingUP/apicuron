import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Model } from 'mongoose';
import {
	ReportHistoryEntry,
	ReportHistoryEntrySchema,
} from './components/report-metadata.schema';

/**
 * What remains of a removed report: its identifier, its key and its dates, so the report page
 * can say it was removed and a later resubmission of the same key gets the same report_id back.
 * Nothing else is kept: no contributor, term or resource copies.
 */
@Schema({ collection: 'report_tombstones' })
export class ReportTombstone {
	@Prop({ required: true, type: String })
	report_id: string;

	@Prop({ required: true, type: String })
	resource_id: string;

	@Prop({ required: true, type: String })
	league: string;

	@Prop({ required: true, type: String })
	entity_uri: string;

	@Prop({ required: true, type: String })
	activity_term: string;

	@Prop({ required: true, type: String })
	curator_orcid: string;

	@Prop({ required: true, type: Date })
	timestamp: Date;

	@Prop({ required: true, type: Date })
	recorded_at: Date;

	@Prop({ required: true, type: Date })
	removed_at: Date;

	@Prop({ required: true, type: [ReportHistoryEntrySchema] })
	history: ReportHistoryEntry[];
}

export type ReportTombstoneDocument = HydratedDocument<ReportTombstone>;
export type ReportTombstoneModel = Model<ReportTombstone>;

export const ReportTombstoneSchema = SchemaFactory.createForClass(ReportTombstone);

ReportTombstoneSchema.index(
	{ report_id: 1 },
	{ unique: true, name: 'unique_report_id' },
);
// same fields and order as the unique index of reports
ReportTombstoneSchema.index(
	{
		resource_id: 1,
		league: 1,
		entity_uri: 1,
		activity_term: 1,
		curator_orcid: 1,
		timestamp: 1,
	},
	{ unique: true, name: 'unique_index' },
);
