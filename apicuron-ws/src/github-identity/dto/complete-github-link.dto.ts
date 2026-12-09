import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CompleteGithubLinkDto {
	@ApiProperty({ description: 'The code GitHub added to the callback URL' })
	@IsString()
	@IsNotEmpty({ message: 'code is missing: open the link from GitHub again or start linking again' })
	@MaxLength(200)
	code: string;

	@ApiProperty({ description: 'The state GitHub added to the callback URL' })
	@IsString()
	@IsNotEmpty({ message: 'state is missing: open the link from GitHub again or start linking again' })
	@MaxLength(200)
	state: string;
}
