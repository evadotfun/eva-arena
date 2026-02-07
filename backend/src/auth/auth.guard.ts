import { ErrorCode, REDIS_KEY } from '@/common/constants';
import { IS_PUBLIC_KEY } from '@/common/decorators/public.decorators';
import { BusinessException } from '@/common/exceptions/business.exception';
import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private reflector: Reflector,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
  ) {}

  // 全局排除的路径（无需认证）
  // 注意：应用使用了 /api 前缀，所以需要包含完整路径
  private static readonly GLOBAL_EXCLUDE_PATHS = ['/api/metrics'];

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const path = request.path;

    // 检查是否为全局排除路径
    const isGlobalExcluded = JwtAuthGuard.GLOBAL_EXCLUDE_PATHS.some(
      (excludePath) =>
        path === excludePath || path.startsWith(excludePath + '/'),
    );

    if (isGlobalExcluded) {
      return true;
    }

    const isPublic = this.reflector.get<boolean>(
      IS_PUBLIC_KEY,
      context.getHandler(),
    );

    const excludePatterns =
      this.reflector.get<string[]>('exclude', context.getClass()) || [];
    const isExcluded = excludePatterns.some((pattern) =>
      new RegExp(pattern).test(path),
    );

    // 对于 Public 路由和排除路由，尝试解析 token（可选认证）
    // 如果有 token 就解析，没有或失败也不报错
    if (isPublic || isExcluded) {
      await this.tryExtractUser(request);
      return true;
    }

    // 非 Public 路由，强制认证
    const authHeader = request.headers['authorization'];
    if (!authHeader) {
      throw new BusinessException(ErrorCode.MISSING_AUTH_HEADERS);
    }

    const token = authHeader.replace('Bearer ', '');
    if (!token) {
      throw new BusinessException(ErrorCode.INVALID_TOKEN);
    }

    try {
      const payload = await this.jwtService.verifyAsync(token);

      const cachedToken = await this.cacheManager.get(
        REDIS_KEY.AUTH_TOKEN(payload.userId),
      );

      if (!cachedToken) {
        throw new BusinessException(ErrorCode.TOKEN_EXPIRED);
      }

      request.user = {
        userId: payload.userId,
        publicKey: payload.publicKey,
      };

      return true;
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      throw new BusinessException(ErrorCode.TOKEN_EXPIRED);
    }
  }

  /**
   * 尝试从请求中提取用户信息（用于可选认证场景）
   * 如果 token 有效，设置 request.user；否则静默失败
   */
  private async tryExtractUser(request: any): Promise<void> {
    const authHeader = request.headers['authorization'];
    if (!authHeader) {
      return;
    }

    const token = authHeader.replace('Bearer ', '');
    if (!token) {
      return;
    }

    try {
      const payload = await this.jwtService.verifyAsync(token);

      const cachedToken = await this.cacheManager.get(
        REDIS_KEY.AUTH_TOKEN(payload.userId),
      );

      // 只有 token 在缓存中存在才设置用户
      if (cachedToken) {
        request.user = {
          userId: payload.userId,
          publicKey: payload.publicKey,
        };
      }
    } catch {
      // 静默失败，不抛出异常
    }
  }
}
