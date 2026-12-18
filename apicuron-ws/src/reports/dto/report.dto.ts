import { IsNotEmpty } from 'class-validator';
import { TermDto } from '../../terms/dto/term.dto';
import { Expose, Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { PrivacyType } from '../../core/enums';
import { EntityAccess } from '../../core/schemas/components/entity-access-rule.schema';
import {
	ENTITY_ACCESS_API_PROPERTY,
	ENTITY_ACCESS_JUSTIFICATION_API_PROPERTY,
} from './entity-access.api-property';
export class ReportDto {
	@Expose()
	report_id: string; // the permanent identifier of the report, which opens its report page

	@Expose()
	@IsNotEmpty()
	activity_term: string;

	@Expose()
	@IsNotEmpty()
	curator_orcid: string;

	@Expose()
	@IsNotEmpty()
	entity_uri: string;

	@Expose()
	@ApiProperty(ENTITY_ACCESS_API_PROPERTY)
	entity_access: EntityAccess;

	@Expose()
	@ApiProperty(ENTITY_ACCESS_JUSTIFICATION_API_PROPERTY)
	entity_access_justification?: string;

	@Expose()
	@IsNotEmpty()
	resource_id: string;

	@Expose()
	@IsNotEmpty()
	timestamp: Date;

	@Expose()
	resource_uri: string;

	@Expose()
	privacy: PrivacyType;

	@Expose()
	league: string;
}

export class ReportWithTermDto extends ReportDto {
	@Expose()
	@Type(() => TermDto)
	term?: TermDto;
}
