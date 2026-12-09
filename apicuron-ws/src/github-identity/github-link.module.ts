import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { CoreApicuronModule } from '../core/core.module';
import { PendingReportsModule } from '../pending_reports/pending_reports.module';
import { GithubLinkController } from './github-link.controller';
import { GithubLinkRequest, GithubLinkRequestSchema } from './github-link-request.schema';
import { GithubLinkService } from './github-link.service';
import { GithubOAuthClient } from './github-oauth.client';

// Separate from GithubIdentityModule: AuthModule imports that one, and the controller's guard needs AuthModule
@Module({
	imports: [
		CoreApicuronModule,
		AuthModule,
		HttpModule,
		PendingReportsModule,
		MongooseModule.forFeature([{ name: GithubLinkRequest.name, schema: GithubLinkRequestSchema }]),
	],
	controllers: [GithubLinkController],
	providers: [GithubLinkService, GithubOAuthClient],
})
export class GithubLinkModule {}
