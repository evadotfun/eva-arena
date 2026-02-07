import { HttpException, HttpStatus } from '@nestjs/common';

import { ErrorCode, ErrorMessage } from '../constants/error-code.constant';

export class BusinessException extends HttpException {
  private readonly errorCode: ErrorCode;

  constructor(errorCode: ErrorCode, message?: string) {
    const errorMessage = message || ErrorMessage[errorCode];
    super(
      {
        code: errorCode,
        msg: errorMessage,
        data: null,
      },
      HttpStatus.OK,
    );
    this.errorCode = errorCode;
  }

  getErrorCode(): ErrorCode {
    return this.errorCode;
  }
}
