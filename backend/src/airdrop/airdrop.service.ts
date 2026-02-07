import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import {
  Connection,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
  Transaction,
} from '@solana/web3.js';

import { UNITS_PER_USDC } from '../common/constants/usdc';

// 重试配置
const RETRY_CONFIG = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 5000,
};

/**
 * 空投结果
 */
export interface AirdropResult {
  success: boolean;
  signature?: string;
  error?: string;
  retryCount?: number;
}

/**
 * 空投服务
 * 用于向新用户发送 USDC 注册空投
 * 支持 RPC 调用失败时的自动重试（最多 3 次，指数退避）
 */
@Injectable()
export class AirdropService implements OnModuleInit {
  private readonly logger = new Logger(AirdropService.name);

  private connection: Connection | null = null;
  private sourceKeypair: Keypair | null = null;
  private amountAtomicUnits: bigint = BigInt(0);
  private usdcMint: PublicKey | null = null;
  private isConfigured = false;

  constructor(private readonly configService: ConfigService) {}

  onModuleInit() {
    const airdropConfig = this.configService.get('airdrop');
    const solanaConfig = this.configService.get('solana');
    const usdcConfig = this.configService.get('usdc');

    // 检查是否启用
    if (!airdropConfig?.enabled) {
      return;
    }

    // 检查私钥配置
    const privateKey = airdropConfig?.sourcePrivateKey;
    if (!privateKey) {
      this.logger.warn(
        'Airdrop enabled but AIRDROP_SOURCE_PRIVATE_KEY not configured, airdrop will be skipped',
      );
      return;
    }

    // 检查 RPC 配置
    const rpcEndpoint = solanaConfig?.rpcEndpoint;
    if (!rpcEndpoint) {
      this.logger.warn(
        'Airdrop enabled but SOLANA_RPC_ENDPOINT not configured, airdrop will be skipped',
      );
      return;
    }

    // 检查 USDC Mint 配置
    const usdcMintAddress = usdcConfig?.mint;
    if (!usdcMintAddress) {
      this.logger.warn(
        'Airdrop enabled but USDC_MINT_ADDRESS not configured, airdrop will be skipped',
      );
      return;
    }

    try {
      const secretKey = this.decodeBase58(privateKey);
      this.sourceKeypair = Keypair.fromSecretKey(secretKey);

      this.connection = new Connection(rpcEndpoint, 'confirmed');
      this.usdcMint = new PublicKey(usdcMintAddress);

      const amountUsdc = airdropConfig?.amountUsdc || 3;
      this.amountAtomicUnits = BigInt(Math.floor(amountUsdc * UNITS_PER_USDC));

      this.isConfigured = true;
      this.logger.log(
        `Airdrop service initialized: ${amountUsdc} USDC from ${this.sourceKeypair.publicKey.toBase58()}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to initialize airdrop service: ${error.message}`,
      );
    }
  }

  /**
   * 检查服务是否就绪
   */
  isReady(): boolean {
    return (
      this.isConfigured &&
      this.sourceKeypair !== null &&
      this.connection !== null &&
      this.usdcMint !== null
    );
  }

  /**
   * 获取空投金额 (USDC)
   */
  getAmountUsdc(): number {
    return Number(this.amountAtomicUnits) / UNITS_PER_USDC;
  }

  /**
   * 发送空投（带重试机制）
   * @param recipientAddress 接收地址
   * @returns 空投结果
   */
  async sendAirdropWithRetry(recipientAddress: string): Promise<AirdropResult> {
    if (!this.isReady()) {
      return {
        success: false,
        error: 'Airdrop service not configured',
      };
    }

    let lastError: Error | null = null;
    let retryCount = 0;

    for (let attempt = 0; attempt <= RETRY_CONFIG.maxRetries; attempt++) {
      try {
        const result = await this.executeTransfer(recipientAddress);
        return {
          ...result,
          retryCount,
        };
      } catch (error) {
        lastError = error;
        retryCount = attempt;

        // 检查是否是不应重试的业务错误（如余额不足）
        if (this.isNonRetryableError(error)) {
          this.logger.error(`Airdrop failed (non-retryable): ${error.message}`);
          break;
        }

        // 如果还有重试机会，等待后重试
        if (attempt < RETRY_CONFIG.maxRetries) {
          const delay = Math.min(
            RETRY_CONFIG.baseDelayMs * Math.pow(2, attempt),
            RETRY_CONFIG.maxDelayMs,
          );
          this.logger.warn(
            `Airdrop attempt ${attempt + 1} failed for ${recipientAddress}, retrying in ${delay}ms: ${error.message}`,
          );
          await this.delay(delay);
        }
      }
    }

    this.logger.error(
      `Airdrop failed after ${retryCount + 1} attempts for ${recipientAddress}: ${lastError?.message}`,
    );

    return {
      success: false,
      error: lastError?.message || 'Unknown error',
      retryCount,
    };
  }

  /**
   * 执行实际的 USDC 转账操作
   */
  private async executeTransfer(
    recipientAddress: string,
  ): Promise<AirdropResult> {
    const recipient = new PublicKey(recipientAddress);
    const sourcePubkey = this.sourceKeypair!.publicKey;

    this.logger.log(
      `Sending USDC airdrop: ${this.getAmountUsdc()} USDC to ${recipientAddress}`,
    );

    // 获取源和目标 ATA
    const sourceAta = getAssociatedTokenAddressSync(
      this.usdcMint!,
      sourcePubkey,
    );
    const destAta = getAssociatedTokenAddressSync(this.usdcMint!, recipient);

    // 创建 USDC 转账交易
    const transaction = new Transaction();

    // 确保目标 ATA 存在
    transaction.add(
      createAssociatedTokenAccountIdempotentInstruction(
        sourcePubkey, // payer
        destAta, // ata
        recipient, // owner
        this.usdcMint!, // mint
      ),
    );

    // 添加转账指令
    transaction.add(
      createTransferInstruction(
        sourceAta,
        destAta,
        sourcePubkey,
        this.amountAtomicUnits,
      ),
    );

    // 获取最新 blockhash
    const { blockhash } = await this.connection!.getLatestBlockhash();
    transaction.recentBlockhash = blockhash;
    transaction.feePayer = sourcePubkey;

    // 签名并发送
    const signature = await sendAndConfirmTransaction(
      this.connection!,
      transaction,
      [this.sourceKeypair!],
      { commitment: 'confirmed' },
    );

    this.logger.log(
      `USDC airdrop successful: ${this.getAmountUsdc()} USDC to ${recipientAddress}, signature: ${signature}`,
    );

    return {
      success: true,
      signature,
    };
  }

  /**
   * 判断是否为不应重试的错误
   */
  private isNonRetryableError(error: Error): boolean {
    const message = error.message?.toLowerCase() || '';
    // 余额不足等业务错误不应重试
    return (
      message.includes('insufficient') ||
      message.includes('invalid public key') ||
      message.includes('account not found')
    );
  }

  /**
   * 延迟工具函数
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Base58 解码
   * Solana 私钥通常以 Base58 格式存储
   */
  private decodeBase58(str: string): Uint8Array {
    const ALPHABET =
      '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    const ALPHABET_MAP = new Map<string, number>();
    for (let i = 0; i < ALPHABET.length; i++) {
      ALPHABET_MAP.set(ALPHABET[i], i);
    }

    const bytes: number[] = [0];
    for (const char of str) {
      const value = ALPHABET_MAP.get(char);
      if (value === undefined) {
        throw new Error(`Invalid Base58 character: ${char}`);
      }

      let carry = value;
      for (let i = 0; i < bytes.length; i++) {
        carry += bytes[i] * 58;
        bytes[i] = carry & 0xff;
        carry >>= 8;
      }
      while (carry > 0) {
        bytes.push(carry & 0xff);
        carry >>= 8;
      }
    }

    // Handle leading zeros
    for (const char of str) {
      if (char !== '1') break;
      bytes.push(0);
    }

    return new Uint8Array(bytes.reverse());
  }

  /**
   * 获取源账号 USDC 余额 (用于监控)
   */
  async getSourceBalance(): Promise<number | null> {
    if (!this.isReady()) {
      return null;
    }

    try {
      const sourceAta = getAssociatedTokenAddressSync(
        this.usdcMint!,
        this.sourceKeypair!.publicKey,
      );
      const accountInfo =
        await this.connection!.getTokenAccountBalance(sourceAta);
      return Number(accountInfo.value.uiAmount || 0);
    } catch (error) {
      this.logger.error(`Failed to get source USDC balance: ${error.message}`);
      return null;
    }
  }
}
