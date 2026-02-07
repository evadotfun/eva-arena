import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';

import { ErrorCode } from '../common/constants/error-code.constant';
import { BusinessException } from '../common/exceptions/business.exception';

@Catch()
export class CustomExceptionFilter<T> implements ExceptionFilter {
  private readonly logger = new Logger(CustomExceptionFilter.name);

  catch(exception: T, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    // 如果是业务异常，直接返回异常中的响应体
    if (exception instanceof BusinessException) {
      const exceptionResponse = exception.getResponse();
      this.logger.warn(
        `Business exception: ${JSON.stringify(exceptionResponse)}`,
      );
      return response.status(HttpStatus.OK).json(exceptionResponse);
    }

    // 如果是 HTTP 异常
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      this.logger.error(
        `HTTP exception: ${exception.message}`,
        exception.stack,
      );

      // 对于系统级 HTTP 异常，转换为标准格式
      const errorResponse = {
        code: this.mapHttpStatusToErrorCode(status),
        msg:
          typeof exceptionResponse === 'string'
            ? exceptionResponse
            : (exceptionResponse as any).message || exception.message,
        data: null,
      };

      return response.status(status).json(errorResponse);
    }

    // 未知异常
    this.logger.error('Unknown exception:', exception);
    const errorResponse = {
      code: ErrorCode.UNKNOWN_ERROR,
      msg: 'Internal server error',
      data: null,
    };

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json(errorResponse);
  }

  /**
   * 将 HTTP 状态码映射到错误码
   */
  private mapHttpStatusToErrorCode(status: number): number {
    switch (status) {
      case HttpStatus.UNAUTHORIZED:
        return ErrorCode.INVALID_TOKEN;
      case HttpStatus.FORBIDDEN:
        return ErrorCode.INVALID_TOKEN;
      case HttpStatus.NOT_FOUND:
        return ErrorCode.RESOURCE_NOT_FOUND;
      case HttpStatus.BAD_REQUEST:
        return ErrorCode.INVALID_PARAMS;
      default:
        return ErrorCode.UNKNOWN_ERROR;
    }
  }
}
