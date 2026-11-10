import { HttpException, HttpStatus } from '@nestjs/common';

export class ZaloGraphApiException extends HttpException {
  constructor(
    public readonly zaloErrorCode: number | undefined,
    message: string,
  ) {
    super(
      {
        statusCode: HttpStatus.BAD_GATEWAY,
        error: 'ZALO_GRAPH_API_ERROR',
        zaloErrorCode,
        message,
      },
      HttpStatus.BAD_GATEWAY,
    );
  }
}
