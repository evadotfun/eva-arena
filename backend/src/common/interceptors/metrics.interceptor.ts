import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

import { MetricsService } from '../../metrics/metrics.service';

/**
 * Metrics 拦截器
 *
 * 自动记录所有 HTTP 请求的指标：
 * - 请求计数（按 method, route, status_code 分组）
 * - 请求延迟（histogram）
 */
@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metricsService: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const startTime = Date.now();
    const request = context.switchToHttp().getRequest();

    // 跳过 /metrics 和 /health 端点，避免递归和噪音
    const path = request.route?.path || request.url;
    if (path === '/metrics' || path.startsWith('/health')) {
      return next.handle();
    }

    return next.handle().pipe(
      tap({
        next: () => {
          this.recordMetrics(context, startTime);
        },
        error: () => {
          this.recordMetrics(context, startTime);
        },
      }),
    );
  }

  private recordMetrics(context: ExecutionContext, startTime: number): void {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();

    const method = request.method;
    const route = this.normalizeRoute(request.route?.path || request.url);
    const statusCode = response.statusCode;
    const durationSeconds = (Date.now() - startTime) / 1000;

    this.metricsService.recordApiRequest(
      method,
      route,
      statusCode,
      durationSeconds,
    );
  }

  /**
   * 归一化路由路径
   *
   * 将动态路径参数替换为模板，避免标签基数爆炸
   * 例如：/api/agents/abc-123 → /api/agents/:id
   */
  private normalizeRoute(route: string): string {
    if (!route) return 'unknown';

    // 如果已经是模板格式（包含 :），直接返回
    if (route.includes(':')) {
      return route;
    }

    // 移除查询参数
    const pathOnly = route.split('?')[0];

    // 替换常见的动态参数模式
    return pathOnly
      // UUID 格式
      .replace(
        /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
        '/:id',
      )
      // 纯数字 ID
      .replace(/\/\d+/g, '/:id')
      // 钱包地址格式（Base58，32-44 字符）
      .replace(/\/[1-9A-HJ-NP-Za-km-z]{32,44}/g, '/:address')
      // 交易签名格式（Base58，87-88 字符）
      .replace(/\/[1-9A-HJ-NP-Za-km-z]{87,88}/g, '/:signature');
  }
}
