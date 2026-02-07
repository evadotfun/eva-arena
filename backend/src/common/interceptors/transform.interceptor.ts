import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

import { CommonResponse } from '../types/dto/common.dto';

@Injectable()
export class TransformInterceptor<T>
  implements NestInterceptor<T, CommonResponse<T>>
{
  // 跳过响应转换的路径（这些端点需要返回原始格式）
  private static readonly SKIP_PATHS = ['/api/metrics'];

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<CommonResponse<T>> {
    const request = context.switchToHttp().getRequest();
    const path = request?.url || 'unknown';

    // 跳过特定路径的响应转换
    if (TransformInterceptor.SKIP_PATHS.some((p) => path.startsWith(p))) {
      return next.handle();
    }

    return next.handle().pipe(
      map((data) => {
        // 如果返回的数据已经是 CommonResponse 格式（新格式：包含 code 和 data），直接返回
        if (
          data &&
          typeof data === 'object' &&
          'code' in data &&
          'data' in data
        ) {
          return data as CommonResponse<T>;
        }

        // 兼容旧格式：包含 success 和 data
        if (
          data &&
          typeof data === 'object' &&
          'success' in data &&
          'data' in data
        ) {
          return data as CommonResponse<T>;
        }

        const wrappedData = {
          code: 0,
          message: null,
          data: data,
        };
        return wrappedData;
      }),
    );
  }
}
