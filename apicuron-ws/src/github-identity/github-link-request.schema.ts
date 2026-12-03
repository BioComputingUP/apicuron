import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export const LINK_REQUEST_LIFETIME_SECONDS = 600;

/** A GitHub link the user has started and not completed yet. Each one can be completed once. */
@Schema({ collection: 'github_link_requests' })
export class GithubLinkRequest {
	@Prop({ required: true, type: String })
	state: string;

	@Prop({ required: true, type: String })
	orcid: string; // the user who started the link; only they can complete it

	@Prop({ required: true, type: String })
	code_verifier: string;

	@Prop({ required: true, type: Date })
	created_at: Date;
}

export type GithubLinkRequestDocument = HydratedDocument<GithubLinkRequest>;

export const GithubLinkRequestSchema = SchemaFactory.createForClass(GithubLinkRequest);
GithubLinkRequestSchema.index({ state: 1 }, { unique: true });
GithubLinkRequestSchema.index({ created_at: 1 }, { expireAfterSeconds: LINK_REQUEST_LIFETIME_SECONDS });
