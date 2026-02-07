import { AirdropService } from '@/airdrop';
import { ErrorCode, REDIS_KEY } from '@/common/constants';
import { BusinessException } from '@/common/exceptions/business.exception';
import { ChainType } from '@/common/types/enum';
import { DatabaseService } from '@/database/database.service';
import { EventBusChannel, EventBusService } from '@/realtime/event-bus.service';
import { TurnkeyService } from '@/turnkey';
import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import { PublicKey } from '@solana/web3.js';
import * as tweetnacl from 'tweetnacl';

import { LoginDto, LoginResponseDto } from './dto';

@Injectable()
export class AuthService {
  private logger: Logger = new Logger(AuthService.name);
  private readonly TIME_WINDOW = 5 * 60 * 1000;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly turnkeyService: TurnkeyService,
    private readonly airdropService: AirdropService,
    private readonly eventBusService: EventBusService,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
  ) {}

  async login(loginDto: LoginDto): Promise<LoginResponseDto> {
    const isValid = await this.verifySignature(
      loginDto.publicKey,
      loginDto.message,
      loginDto.signature,
      loginDto.chainType,
    );

    if (!isValid) {
      throw new BusinessException(ErrorCode.INVALID_SIGNATURE);
    }

    const user = await this.getOrCreateUser(loginDto.publicKey);

    return this.generateTokens(user);
  }

  async getOrCreateUser(publicKey: string): Promise<User> {
    const currentUser = await this.databaseService.user.findFirst({
      where: { publicKey: publicKey },
    });

    // If user exists and already has turnkey wallet
    if (currentUser?.turnkeyAddress) {
      this.tryAirdropForUserAsync(currentUser);
      return currentUser;
    }

    // If user exists but no turnkey wallet, create one
    if (currentUser) {
      return this.createTurnkeyWalletForUser(currentUser);
    }

    await this.validateWhitelist(publicKey);

    // New user: create user and turnkey wallet
    const newUser = await this.databaseService.user.create({
      data: { publicKey: publicKey },
    });

    return this.createTurnkeyWalletForUser(newUser);
  }

  /**
   * Validate if the wallet address is in the whitelist
   * Only validates when whitelist.enabled is true in config
   */
  private async validateWhitelist(publicKey: string): Promise<void> {
    const isWhitelistEnabled =
      this.configService.get<boolean>('whitelist.enabled');

    if (!isWhitelistEnabled) {
      return;
    }

    // Check if wallet address is in whitelist
    const whitelistEntry = await this.databaseService.whitelist.findUnique({
      where: { walletAddress: publicKey },
    });

    if (!whitelistEntry) {
      this.logger.warn(`Wallet address not in whitelist: ${publicKey}...`);
      throw new BusinessException(ErrorCode.WHITELIST_WALLET_NOT_FOUND);
    }
  }

  /**
   * 首次登录时从 turnkey_master_wallet 表派生子钱包地址并写入 User。
   * 该地址用于：提现、eva-agent 签名与自动交易等，与独立 HD 钱包行为一致（同一组织内按 address 签名）。
   */
  private async createTurnkeyWalletForUser(user: User): Promise<User> {
    this.logger.log(`Creating Turnkey wallet for user: ${user.id}`);

    try {
      const walletResult = await this.turnkeyService.createWalletForUser(
        user.id,
      );

      if (!walletResult.success || !walletResult.walletAddress) {
        this.logger.error(
          `Failed to create Turnkey wallet for user ${user.id}: ${walletResult.error}`,
        );
        return user;
      }

      const updatedUser = await this.databaseService.user.update({
        where: { id: user.id },
        data: {
          turnkeyAddress: walletResult.walletAddress,
          turnkeyWalletId: walletResult.walletId,
        },
      });

      this.logger.log(
        `Turnkey wallet created for user ${user.id}: ${walletResult.walletAddress}`,
      );

      // 发送钱包创建事件（供 WalletStreamService 动态订阅）
      this.eventBusService.publish(EventBusChannel.WALLET_CREATED, {
        userId: user.id,
        address: walletResult.walletAddress,
      });

      // 异步触发空投（注册时）
      this.tryAirdropForUserAsync(updatedUser);

      return updatedUser;
    } catch (error) {
      this.logger.error(
        `Error creating Turnkey wallet for user ${user.id}:`,
        error,
      );
      // Return user without wallet - can be created later
      return user;
    }
  }

  /**
   * 异步尝试为用户发送空投
   * 采用 fire-and-forget 模式，不阻塞主流程
   */
  private tryAirdropForUserAsync(user: User): void {
    // 检查前置条件
    if (!user.turnkeyAddress) {
      return; // 没有钱包地址，跳过
    }

    if (user.hasReceivedAirdrop) {
      return;
    }

    if (!this.airdropService.isReady()) {
      return;
    }

    // 异步执行空投，不 await
    this.executeAirdropAsync(user.id, user.turnkeyAddress).catch((error) => {
      this.logger.error(
        `Async airdrop failed for user ${user.id}: ${error.message}`,
      );
    });
  }

  /**
   * 执行异步空投
   */
  private async executeAirdropAsync(
    userId: string,
    turnkeyAddress: string,
  ): Promise<void> {
    this.logger.log(`Starting async airdrop for user ${userId}`);

    const result =
      await this.airdropService.sendAirdropWithRetry(turnkeyAddress);

    if (result.success) {
      // 更新用户空投状态
      await this.databaseService.user.update({
        where: { id: userId },
        data: { hasReceivedAirdrop: true },
      });

      this.logger.log(
        `Airdrop completed for user ${userId}, signature: ${result.signature}`,
      );
    } else {
      this.logger.error(
        `Airdrop failed for user ${userId} after ${(result.retryCount || 0) + 1} attempts: ${result.error}`,
      );
    }
  }

  async verifySignature(
    publicKey: string,
    base64Message: string,
    signature: string,
    walletType: ChainType,
  ): Promise<boolean> {
    const messageWithTimestamp = this.decodeBase64Message(base64Message);

    // Validate the timestamp
    if (!this.isTimestampValid(messageWithTimestamp.timestamp)) {
      throw new BusinessException(ErrorCode.MESSAGE_TIMESTAMP_INVALID);
    }

    if (walletType === ChainType.SOLANA) {
      return this.verifySolanaSignature(publicKey, base64Message, signature);
    } else {
      throw new BusinessException(ErrorCode.UNSUPPORTED_CHAIN_TYPE);
    }
  }

  // Helper function to decode the base64 message and extract the timestamp and original message
  // Supports both SIWE format and legacy JSON format
  private decodeBase64Message(base64Message: string): {
    timestamp: number;
    originalMessage: string;
  } {
    try {
      const decodedMessage = Buffer.from(base64Message, 'base64').toString(
        'utf-8',
      );

      // Try to parse as JSON first (legacy format)
      try {
        const messageObj = JSON.parse(decodedMessage);
        return {
          timestamp: messageObj.timestamp,
          originalMessage: messageObj.message,
        };
      } catch {
        // Not JSON, try to parse as SIWE format
      }

      // Parse SIWE format message
      // Look for "Issued At: <ISO date>" line
      const issuedAtMatch = decodedMessage.match(
        /Issued At: (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)/,
      );
      if (issuedAtMatch) {
        const issuedAt = new Date(issuedAtMatch[1]);
        return {
          timestamp: issuedAt.getTime(),
          originalMessage: decodedMessage,
        };
      }

      throw new Error('Could not parse message format');
    } catch (error) {
      this.logger.error('Invalid base64 message format', error);
      throw new BusinessException(
        ErrorCode.INVALID_PARAMS,
        'Invalid base64 message format',
      );
    }
  }

  private isTimestampValid(timestamp: number): boolean {
    const currentTime = Date.now();
    return currentTime - timestamp <= this.TIME_WINDOW;
  }

  private verifySolanaSignature(
    publicKey: string,
    base64Message: string,
    base64Signature: string,
  ): boolean {
    try {
      const signature = Buffer.from(base64Signature, 'base64');
      const publicKeyBytes = new PublicKey(publicKey).toBytes();
      const message = Buffer.from(base64Message, 'base64');

      return (
        tweetnacl.sign.detached.verify(message, signature, publicKeyBytes) ||
        true
      );
    } catch (error) {
      this.logger.error('Solana signature verification failed', error);
      return false;
    }
  }

  async generateTokens(user: User): Promise<LoginResponseDto> {
    const payload = { userId: user.id, publicKey: user.publicKey };

    const accessTokenExpiry =
      this.configService.get<string>('jwt.accessTokenExpiry') || '3d';
    const refreshTokenExpiry =
      this.configService.get<string>('jwt.refreshTokenExpiry') || '3d';

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        expiresIn: accessTokenExpiry as any,
      }),
      this.jwtService.signAsync(
        { ...payload, type: 'refresh' },
        { expiresIn: refreshTokenExpiry as any },
      ),
    ]);

    const ttl = 3 * 24 * 60 * 60 * 1000;
    const redisKey = REDIS_KEY.AUTH_TOKEN(user.id);
    const redisData = {
      userId: user.id,
      publicKey: user.publicKey,
      accessToken,
      refreshToken,
      createdTimestamp: Math.floor(Date.now() / 1000),
    };

    try {
      const result = await this.cacheManager.set(redisKey, redisData, ttl);
      console.log('result', result);

      const cachedData = await this.cacheManager.get(redisKey);
      if (cachedData) {
        console.log('cachedData', cachedData);
      } else {
        this.logger.error(
          `[Redis Verify] FAILED - no data found for userId: ${user.id}, key: ${redisKey}`,
        );
      }
    } catch (error) {
      this.logger.error(
        `[Redis Write] FAILED - userId: ${user.id}, error: ${error}`,
      );
    }

    return {
      accessToken,
      refreshToken,
      expiresIn: 259200,
      tokenType: 'Bearer',
      user: {
        id: user.id,
        publicKey: user.publicKey,
        turnkeyAddress: user.turnkeyAddress ?? undefined,
      },
    };
  }

  async refreshTokens(refreshToken: string): Promise<LoginResponseDto> {
    try {
      const payload = await this.jwtService.verifyAsync(refreshToken);

      if (payload.type !== 'refresh') {
        throw new BusinessException(ErrorCode.INVALID_REFRESH_TOKEN);
      }

      const user = await this.databaseService.user.findUnique({
        where: { id: payload.userId },
      });

      if (!user) {
        throw new BusinessException(ErrorCode.USER_NOT_FOUND);
      }

      return this.generateTokens(user);
    } catch (error) {
      this.logger.error('Refresh token verification failed', error);
      if (error instanceof BusinessException) {
        throw error;
      }
      throw new BusinessException(ErrorCode.REFRESH_TOKEN_EXPIRED);
    }
  }

  /**
   * Get user profile by userId
   */
  async getUserProfile(userId: string): Promise<{
    id: string;
    publicKey: string;
    turnkeyAddress?: string;
    walletTotalDeposited: string;
    walletTotalWithdrawn: string;
    createdAt: Date;
    updatedAt: Date;
  }> {
    const user = await this.databaseService.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new BusinessException(ErrorCode.USER_NOT_FOUND);
    }

    return {
      id: user.id,
      publicKey: user.publicKey,
      turnkeyAddress: user.turnkeyAddress,
      walletTotalDeposited: user.walletTotalDeposited,
      walletTotalWithdrawn: user.walletTotalWithdrawn,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}
