import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { Connection, PublicKey } from '@solana/web3.js';

import { MetricsService } from '../../metrics/metrics.service';
import { UNITS_PER_USDC } from '../constants/usdc';

@Injectable()
export class SolanaRpcService implements OnModuleInit {
  private readonly logger = new Logger(SolanaRpcService.name);
  private connection: Connection;
  private usdcMint: PublicKey | null = null;

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly metricsService?: MetricsService,
  ) {}

  async onModuleInit() {
    const rpcUrl =
      this.configService.get<string>('SOLANA_RPC_URL') ||
      this.configService.get<string>('solana.rpcEndpoint') ||
      'https://api.devnet.solana.com';

    this.connection = new Connection(rpcUrl, 'confirmed');

    // Initialize USDC mint
    const usdcMintAddress = this.configService.get<string>('usdc.mint');
    if (usdcMintAddress) {
      this.usdcMint = new PublicKey(usdcMintAddress);
      this.logger.log(`USDC Mint initialized: ${usdcMintAddress}`);
    }

    this.logger.log(`SolanaRpcService initialized with RPC: ${rpcUrl}`);
  }

  /**
   * Get SOL balance for a wallet address
   * @param address Wallet address (base58 string)
   * @returns Balance in SOL (not lamports)
   */
  async getSolBalance(address: string): Promise<number> {
    const startTime = Date.now();
    try {
      const publicKey = new PublicKey(address);
      const balanceLamports = await this.connection.getBalance(publicKey);
      const balanceSol = balanceLamports / 1e9;
      this.recordRpcMetrics('getBalance', startTime);
      return balanceSol;
    } catch (error) {
      this.logger.error(`Failed to get SOL balance for ${address}:`, error);
      this.recordRpcError('getBalance', error);
      return 0;
    }
  }

  /**
   * Get SOL balance in lamports for a wallet address
   * @param address Wallet address (base58 string)
   * @returns Balance in lamports
   */
  async getSolBalanceLamports(address: string): Promise<bigint> {
    const startTime = Date.now();
    try {
      const publicKey = new PublicKey(address);
      const balanceLamports = await this.connection.getBalance(publicKey);
      this.recordRpcMetrics('getBalance', startTime);
      return BigInt(balanceLamports);
    } catch (error) {
      this.logger.error(
        `Failed to get SOL balance (lamports) for ${address}:`,
        error,
      );
      this.recordRpcError('getBalance', error);
      return BigInt(0);
    }
  }

  /**
   * Get SOL balances for multiple wallet addresses
   * @param addresses Array of wallet addresses (base58 strings)
   * @returns Map of address to balance in SOL
   */
  async getSolBalances(addresses: string[]): Promise<Map<string, number>> {
    const balanceMap = new Map<string, number>();

    await Promise.all(
      addresses.map(async (address) => {
        const balance = await this.getSolBalance(address);
        balanceMap.set(address, balance);
      }),
    );

    return balanceMap;
  }

  /**
   * Get USDC balance for a wallet address (human readable)
   * @param address Wallet address (base58 string)
   * @returns Balance in USDC (human readable, 6 decimal places)
   */
  async getUsdcBalance(address: string): Promise<number> {
    const startTime = Date.now();
    try {
      if (!this.usdcMint) {
        this.logger.warn('USDC mint not configured');
        return 0;
      }

      const publicKey = new PublicKey(address);
      const ata = getAssociatedTokenAddressSync(this.usdcMint, publicKey);

      const balance = await this.connection.getTokenAccountBalance(ata);
      this.recordRpcMetrics('getTokenAccountBalance', startTime);
      return parseFloat(balance.value.uiAmountString || '0');
    } catch (error) {
      // Token account may not exist
      this.logger.debug(`Failed to get USDC balance for ${address}: ${error}`);
      return 0;
    }
  }

  /**
   * Get USDC balance in atomic units (6 decimals)
   * @param address Wallet address (base58 string)
   * @returns Balance in atomic units (1 USDC = 1,000,000)
   */
  async getUsdcBalanceAtomic(address: string): Promise<bigint> {
    const startTime = Date.now();
    try {
      if (!this.usdcMint) {
        this.logger.warn('USDC mint not configured');
        return BigInt(0);
      }

      const publicKey = new PublicKey(address);
      const ata = getAssociatedTokenAddressSync(this.usdcMint, publicKey);

      const balance = await this.connection.getTokenAccountBalance(ata);
      this.recordRpcMetrics('getTokenAccountBalance', startTime);
      return BigInt(balance.value.amount);
    } catch (error) {
      // Token account may not exist
      this.logger.debug(
        `Failed to get USDC balance (atomic) for ${address}: ${error}`,
      );
      return BigInt(0);
    }
  }

  /**
   * Get the Connection instance for advanced operations
   */
  getConnection(): Connection {
    return this.connection;
  }

  /**
   * 记录 RPC 调用指标
   */
  private recordRpcMetrics(method: string, startTime: number): void {
    if (!this.metricsService) return;

    const durationSeconds = (Date.now() - startTime) / 1000;
    this.metricsService.recordRpcCall({
      method,
      module: 'api',
      durationSeconds,
    });
  }

  /**
   * 记录 RPC 错误指标
   */
  private recordRpcError(method: string, error: any): void {
    if (!this.metricsService) return;

    let errorType: 'timeout' | 'connection' | 'rpc_error' | 'unknown' =
      'unknown';

    const errorMessage = error?.message?.toLowerCase() || '';
    if (
      errorMessage.includes('timeout') ||
      errorMessage.includes('timed out')
    ) {
      errorType = 'timeout';
    } else if (
      errorMessage.includes('econnrefused') ||
      errorMessage.includes('enotfound') ||
      errorMessage.includes('network')
    ) {
      errorType = 'connection';
    } else if (errorMessage.includes('rpc') || error?.code !== undefined) {
      errorType = 'rpc_error';
    }

    this.metricsService.recordRpcError({
      method,
      module: 'api',
      errorType,
    });
  }
}
