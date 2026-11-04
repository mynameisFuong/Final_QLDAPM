import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
} from 'class-validator';

export class CreateWebhookDto {
  @IsString()
  @IsUrl({
    require_tld: false,
    require_protocol: true,
    protocols: ['http', 'https'],
  })
  @MaxLength(500)
  url: string;

  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(50)
  events: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
