import { IsUUID, Matches } from 'class-validator';

export class SearchZaloContactDto {
  /** Which linked nick performs the lookup. */
  @IsUUID()
  accountId: string;

  // Zalo itself validates the number; this only rejects obvious junk before
  // spending a findUser() call on it. Digits and a leading + only.
  @Matches(/^\+?[0-9]{8,15}$/, {
    message: 'Số điện thoại không hợp lệ.',
  })
  phoneNumber: string;
}
