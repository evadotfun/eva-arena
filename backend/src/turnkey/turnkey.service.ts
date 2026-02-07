import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Turnkey } from '@turnkey/sdk-server';
import { TurnkeySigner } from '@turnkey/solana';

import { DatabaseService } from '../database/database.service';
import { MetricsAggregatorService } from '../metrics/metrics-aggregator.service';
import { MetricsService } from '../metrics/metrics.service';

/**
 * Turnkey 钱包创建响应
 */
export interface TurnkeyWalletResult {
  success: boolean;
  walletId?: string;
  walletAddress?: string;
  error?: string;
}

/**
 * Turnkey 签名结果
 */
export interface TurnkeySignResult {
  success: boolean;
  signature?: Uint8Array;
  error?: string;
}

/**
 * Turnkey 服务
 * 使用「主钱包 + createWalletAccounts」为每个用户派生子地址，突破单组织 100 个 HD 钱包限制。
 * Reference: https://docs.turnkey.com/api-reference/activities/create-wallet-accounts
 */
@Injectable()
export class TurnkeyService implements OnModuleInit {
  private readonly logger = new Logger(TurnkeyService.name);

  private turnkey: Turnkey | null = null;
  private signer: TurnkeySigner | null = null;
  private organizationId: string = '';
  private isConfigured = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    @Optional() private readonly metricsService?: MetricsService,
    @Optional() private readonly metricsAggregator?: MetricsAggregatorService,
  ) {}

  async onModuleInit() {
    const turnkeyConfig = this.configService.get('turnkey');

    const apiBaseUrl = turnkeyConfig?.apiBaseUrl || 'https://api.turnkey.com';
    this.organizationId = turnkeyConfig?.organizationId || '';
    const apiPublicKey = turnkeyConfig?.apiPublicKey || '';
    const apiPrivateKey = turnkeyConfig?.apiPrivateKey || '';

    if (this.organizationId && apiPublicKey && apiPrivateKey) {
      try {
        this.turnkey = new Turnkey({
          apiBaseUrl,
          apiPublicKey,
          apiPrivateKey,
          defaultOrganizationId: this.organizationId,
        });

        this.signer = new TurnkeySigner({
          organizationId: this.organizationId,
          client: this.turnkey.apiClient() as any,
        });

        this.isConfigured = true;
        this.logger.log('TurnkeyService initialized successfully with SDK');
        await this.ensureMasterWallet();
      } catch (error) {
        this.logger.error(`Failed to initialize Turnkey SDK: ${error.message}`);
      }
    } else {
      this.logger.warn(
        'TurnkeyService not fully configured. Missing organizationId, apiPublicKey, or apiPrivateKey',
      );
    }
  }

  /**
   * 确保存在主钱包（仅一个 HD 钱包），用于 createWalletAccounts 派生子地址。
   * 若 turnkey_master_wallet 表已有数据则直接使用，不创建新主钱包。
   */
  private async ensureMasterWallet(): Promise<void> {
    if (!this.turnkey) return;
    try {
      const existing =
        await this.databaseService.turnkeyMasterWallet.findUnique({
          where: { id: 1 },
        });
      if (existing) {
        this.logger.log(
          `Using existing Turnkey master wallet: ${existing.walletId}, nextAccountIndex=${existing.nextAccountIndex}`,
        );
        return;
      }

      const client = this.turnkey.apiClient();
      const result = await client.createWallet({
        walletName: `eva-master-${Date.now()}`,
        accounts: [
          {
            curve: 'CURVE_ED25519',
            pathFormat: 'PATH_FORMAT_BIP32',
            path: "m/44'/501'/0'/0'",
            addressFormat: 'ADDRESS_FORMAT_SOLANA',
          },
        ],
      });

      await this.databaseService.turnkeyMasterWallet.create({
        data: {
          id: 1,
          walletId: result.walletId,
          nextAccountIndex: 1,
        },
      });
      this.logger.log(
        `Turnkey master wallet created: ${result.walletId}, nextAccountIndex=1`,
      );
    } catch (error) {
      this.logger.warn(
        `Could not ensure Turnkey master wallet: ${error?.message}`,
      );
    }
  }

  /**
   * 检查服务是否已配置
   */
  isReady(): boolean {
    return this.isConfigured && this.turnkey !== null;
  }

  /**
   * 为用户创建 Solana 子地址（在首次登录时调用）
   * 从 turnkey_master_wallet 表取主钱包，通过 createWalletAccounts 派生新地址。
   * 该地址与独立 HD 钱包在 API 上等价：签名、提现、eva-agent 自动交易均按 turnkeyAddress 在根组织内签名，无需额外逻辑。
   * @param userId - 用户 ID
   * @returns 创建结果，包含钱包地址（及主钱包 id 供兼容）
   */
  async createWalletForUser(userId: string): Promise<TurnkeyWalletResult> {
    const startTime = Date.now();

    if (!this.isConfigured || !this.turnkey) {
      this.recordTurnkeyMetrics('createWallet', false, startTime);
      return {
        success: false,
        error: 'Turnkey service not configured',
      };
    }

    try {
      const master = await this.databaseService.turnkeyMasterWallet.findUnique({
        where: { id: 1 },
      });
      if (!master) {
        this.recordTurnkeyMetrics('createWallet', false, startTime);
        return {
          success: false,
          error: 'Turnkey master wallet not initialized',
        };
      }

      const updated = await this.databaseService.turnkeyMasterWallet.update({
        where: { id: 1 },
        data: { nextAccountIndex: { increment: 1 } },
        select: { walletId: true, nextAccountIndex: true },
      });
      const accountIndex = updated.nextAccountIndex - 1;
      const path = `m/44'/501'/0'/${accountIndex}'`;

      this.logger.log(
        `Creating Turnkey wallet account for user: ${userId}, path: ${path}`,
      );

      const client = this.turnkey.apiClient();
      const result = await client.createWalletAccounts({
        walletId: updated.walletId,
        accounts: [
          {
            curve: 'CURVE_ED25519',
            pathFormat: 'PATH_FORMAT_BIP32',
            path,
            addressFormat: 'ADDRESS_FORMAT_SOLANA',
          },
        ],
        persist: true,
      });

      const walletAddress = result.addresses?.[0];

      if (!walletAddress) {
        this.recordTurnkeyMetrics('createWallet', false, startTime);
        return {
          success: false,
          error: 'No wallet address returned from Turnkey createWalletAccounts',
        };
      }

      this.logger.log(
        `Created Turnkey wallet account for user: ${walletAddress} (index ${accountIndex})`,
      );
      this.recordTurnkeyMetrics('createWallet', true, startTime);
      return {
        success: true,
        walletId: updated.walletId,
        walletAddress,
      };
    } catch (error) {
      this.logger.error(`Failed to create Turnkey wallet: ${error.message}`);
      this.recordTurnkeyMetrics('createWallet', false, startTime);
      return {
        success: false,
        error: error.message,
      };
    }
  }

  /**
   * 为 Agent 创建 Solana 钱包
   * @deprecated 使用 createWalletForUser 代替，Turnkey 钱包现在在 User 级别创建
   * @param agentName - Agent 名称（用于钱包标识）
   * @param userId - 用户 ID
   * @returns 创建结果，包含钱包地址
   */
  async createWalletForAgent(
    agentName: string,
    userId: string,
  ): Promise<TurnkeyWalletResult> {
    // Redirect to createWalletForUser for backwards compatibility
    return this.createWalletForUser(userId);
  }

  /**
   * 使用 Turnkey 签名 Solana 交易
   * 支持独立钱包与主钱包派生子地址（createWalletAccounts）：均属同一组织，按 address 签名即可，eva-agent/提现等无需区分。
   * @param transaction - Solana Transaction 对象
   * @param walletAddress - 用于签名的钱包地址 (User.turnkeyAddress)
   * @returns 签名后的交易
   */
  async signTransaction(
    transaction: any, // Solana Transaction
    walletAddress: string,
  ): Promise<any> {
    const startTime = Date.now();

    if (!this.isConfigured || !this.signer) {
      this.recordTurnkeyMetrics('signTransaction', false, startTime);
      throw new Error('Turnkey service not configured');
    }

    try {
      this.logger.log(`Signing transaction with wallet: ${walletAddress}`);
      await this.signer.addSignature(transaction, walletAddress);
      this.logger.log('Transaction signed successfully');
      this.recordTurnkeyMetrics('signTransaction', true, startTime);
      return transaction;
    } catch (error) {
      this.logger.error(`Failed to sign transaction: ${error.message}`);
      this.recordTurnkeyMetrics('signTransaction', false, startTime);
      throw error;
    }
  }

  /**
   * 签名原始数据 (用于自定义签名场景)
   * 支持主钱包派生子地址，与 signTransaction 一致，按 address 在根组织内签名。
   * @param payload - 要签名的原始数据
   * @param walletAddress - 用于签名的钱包地址 (User.turnkeyAddress)
   * @returns 签名结果
   */
  async signRawPayload(
    payload: Uint8Array,
    walletAddress: string,
  ): Promise<TurnkeySignResult> {
    const startTime = Date.now();

    if (!this.isConfigured || !this.turnkey) {
      this.recordTurnkeyMetrics('signRawPayload', false, startTime);
      return {
        success: false,
        error: 'Turnkey service not configured',
      };
    }

    try {
      this.logger.log(`Signing raw payload with wallet: ${walletAddress}`);
      const payloadHex = Buffer.from(payload).toString('hex');

      const result = await this.turnkey.apiClient().signRawPayload({
        signWith: walletAddress,
        payload: payloadHex,
        encoding: 'PAYLOAD_ENCODING_HEXADECIMAL',
        hashFunction: 'HASH_FUNCTION_NOT_APPLICABLE',
      });

      const signatureHex = result.r + result.s;
      const signature = Uint8Array.from(Buffer.from(signatureHex, 'hex'));

      this.logger.log('Raw payload signed successfully');
      this.recordTurnkeyMetrics('signRawPayload', true, startTime);
      return {
        success: true,
        signature,
      };
    } catch (error) {
      this.logger.error(`Failed to sign raw payload: ${error.message}`);
      this.recordTurnkeyMetrics('signRawPayload', false, startTime);
      return {
        success: false,
        error: error.message,
      };
    }
  }

  /**
   * 获取 Turnkey Signer (用于高级用例)
   */
  getSigner(): TurnkeySigner | null {
    return this.signer;
  }

  /**
   * 获取根组织 ID（Turnkey API 的 organizationId）
   */
  getOrganizationId(): string {
    return this.organizationId;
  }

  /**
   * 记录 Turnkey 指标
   *
   * 支持两种模式：
   * - API 进程：使用 MetricsService 直接记录到 Prometheus
   * - Worker 进程：使用 MetricsAggregatorService 通过 Redis 聚合
   */
  private recordTurnkeyMetrics(
    operation: 'createWallet' | 'signTransaction' | 'signRawPayload',
    success: boolean,
    startTime: number,
  ): void {
    const durationMs = Date.now() - startTime;
    const durationSeconds = durationMs / 1000;

    // 优先使用 MetricsService（API 进程）
    if (this.metricsService) {
      this.metricsService.recordTurnkeyCall({
        operation,
        success,
        durationSeconds,
      });
      return;
    }

    // 降级使用 MetricsAggregatorService（Worker 进程）
    if (this.metricsAggregator) {
      this.metricsAggregator.recordTurnkeyCall({
        operation,
        success,
        durationMs,
      });
    }
  }
}
