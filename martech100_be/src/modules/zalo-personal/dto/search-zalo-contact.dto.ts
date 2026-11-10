import { IsString, MaxLength } from 'class-validator';

export class SearchZaloContactDto {
  /** Kept in the request body so phone numbers never appear in access URLs. */
  @IsString()
  @MaxLength(30)
  phone: string;
}
