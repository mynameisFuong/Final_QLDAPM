import { Equals, IsIn, IsUUID } from 'class-validator';

export class ConfirmZaloRecallDto {
  @IsUUID('4')
  requestId!: string;

  @Equals(true)
  confirm!: true;

  @IsIn(['EVERYONE', 'ONLY_ME'])
  mode!: 'EVERYONE' | 'ONLY_ME';
}

export class ConfirmZaloForwardDto {
  @IsUUID('4')
  requestId!: string;

  @Equals(true)
  confirm!: true;

  @IsUUID('4')
  destinationConversationId!: string;
}
