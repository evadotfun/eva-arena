import { BN } from '@coral-xyz/anchor';
import { createAssociatedTokenAccountIdempotentInstruction } from '@solana/spl-token';
import { Connection, PublicKey, Transaction } from '@solana/web3.js';

import { UNITS_PER_USDC } from '../../common/constants/usdc';
import { EvaArenaSDK } from '../../eva-program/sdk';
import { TokenUsage } from '../llm';
import { AgentDecision } from '../types';
import { BondingCurveCalc } from './bonding-curve-calc';

// 滑点保护: 5% (即期望获得计算值的 95%)
const SLIPPAGE_BPS = 500;
const BASIS_POINTS = 10000;

// 最低 SOL Gas 费用储备 (lamports)
const MIN_GAS_LAMPORTS = 15_000_000; // 0.015 SOL

/**
 * 交易签名函数类型
 * 用于抽象不同钱包类型的签名方式
 */
export type TransactionSigner = (tx: Transaction) => Promise<Transaction>;

/**
 * ThinkReason 创建函数类型（简化版，用于链上交易关联）
 * @deprecated 使用 ThinkReasonFullCreator 获取完整记录
 */
export type ThinkReasonCreator = (
  content: string,
  action: string,
) => Promise<number>;

/**
 * ThinkReason 完整输入数据
 */
export interface ThinkReasonInput {
  userAddress: string;
  trenchId: bigint;
  phase: 'bidding' | 'trading' | 'settlement';
  prompt: string;
  rawResponse: string | null;
  decision: AgentDecision | null;
  tokenUsage: TokenUsage;
  estimatedCost: number;
  /** USDC 余额 (USDC 单位，非 atomic units)，用于格式化 action 字符串 */
  usdcBalance: number;
  /** Token 余额 (已除以 10^6 的 UI 数量)，用于格式化 action 字符串 */
  tokenBalance: number;
}

/**
 * ThinkReason 完整创建函数类型
 */
export type ThinkReasonFullCreator = (
  input: ThinkReasonInput,
) => Promise<number>;

export async function executeAction(
  connection: Connection,
  sdk: EvaArenaSDK,
  trenchId: BN,
  decision: AgentDecision,
  currentPhase: 'bidding' | 'trading' | 'settlement',
  usdcMint: PublicKey,
  createThinkReason?: ThinkReasonCreator,
  cachedUsdcBalance?: number,
): Promise<string | null> {
  const { action, analysis, reason } = decision;
  // LLM 可能返回数字类型的 amount，确保转换为字符串
  const amount = String(decision.amount);

  if (action === 'HOLD') {
    console.log('Agent decided to HOLD.');
    return null;
  }

  if (currentPhase === 'settlement') {
    console.warn('Cannot trade during settlement phase.');
    return null;
  }

  // 保存 Agent 决策理由到数据库，获取 thinkId
  let thinkId = new BN(0);
  if (createThinkReason) {
    try {
      const content = `${analysis || ''} ${reason || ''}`.trim();
      const actionStr = `${action}:${amount}`;
      const reasonId = await createThinkReason(content, actionStr);
      thinkId = new BN(reasonId);
      console.log(`[ThinkReason] Saved with ID: ${reasonId}`);
    } catch (error) {
      console.warn(`[ThinkReason] Failed to save reason: ${error}`);
      // 继续执行交易，thinkId 使用默认值 0
    }
  }

  const user = sdk.provider.wallet.publicKey;

  const tx = new Transaction();
  const latestBlockhash = await connection.getLatestBlockhash();
  tx.recentBlockhash = latestBlockhash.blockhash;
  tx.feePayer = user;

  // 获取用户 USDC 余额（优先使用缓存）
  const userUsdcBalance =
    cachedUsdcBalance ??
    Number(
      await sdk.getUsdcBalance(
        usdcMint,
        sdk.getUserUsdcAccount(usdcMint, user),
      ),
    );

  // 获取用户 USDC ATA
  const userUsdcAccount = sdk.getUserUsdcAccount(usdcMint, user);
  // 获取 trench USDC vault
  const trenchUsdcVault = sdk.getTrenchUsdcVault(trenchId, usdcMint);

  if (currentPhase === 'bidding') {
    console.log(
      `[Bidding Phase] Executing ${action} (mapped to Deposit/Withdraw)`,
    );

    if (action === 'BUY') {
      // BUY -> DEPOSIT USDC
      let usdcToDeposit: number;
      if (amount === 'MAX') {
        usdcToDeposit = userUsdcBalance;
      } else if (amount.endsWith('%')) {
        const pct = parseFloat(amount.replace('%', '')) / 100;
        usdcToDeposit = userUsdcBalance * pct;
      } else {
        // amount 是 USDC 数量，转换为 atomic units
        usdcToDeposit = parseFloat(amount) * UNITS_PER_USDC;
      }

      if (usdcToDeposit <= 0) {
        console.warn('Insufficient USDC to deposit.');
        return null;
      }

      const ix = await sdk.deposit(
        trenchId,
        new BN(Math.floor(usdcToDeposit)),
        thinkId,
      );
      tx.add(ix);
    } else if (action === 'SELL') {
      // SELL -> WITHDRAW USDC
      let usdcToWithdraw: number = 0;

      if (amount === 'MAX') {
        console.warn(
          'MAX Withdraw not fully supported without deposit tracking. Using 0.',
        );
      } else if (!amount.endsWith('%')) {
        usdcToWithdraw = parseFloat(amount) * UNITS_PER_USDC;
      }

      if (usdcToWithdraw > 0) {
        const ix = await sdk.withdraw(
          trenchId,
          new BN(Math.floor(usdcToWithdraw)),
          thinkId,
        );
        tx.add(ix);
      } else {
        console.warn('Invalid withdraw amount.');
        return null;
      }
    }
  } else {
    // --- TRADING PHASE (Bonding Curve) ---
    if (action === 'BUY') {
      console.log(`[Trading Phase] Executing BUY: ${amount}`);

      // 准备账户
      const trenchTokenVault = sdk.getTrenchTokenVault(trenchId);
      const userTokenAccount = sdk.getUserTokenAccount(trenchId, user);
      const tokenMint = sdk.getTokenMint(trenchId);

      // 获取链上 trench 状态用于 bonding curve 计算
      const trenchPDA = sdk.getTrenchPDA(trenchId);
      const trenchAccount = await sdk.program.account.trench.fetch(trenchPDA);

      // 创建 Bonding Curve 计算器
      const calc = new BondingCurveCalc({
        virtualUsdcReserves: new BN(
          trenchAccount.virtualUsdcReserves.toString(),
        ),
        virtualTokenReserves: new BN(
          trenchAccount.virtualTokenReserves.toString(),
        ),
        realUsdcReserves: new BN(trenchAccount.realUsdcReserves.toString()),
        realTokenReserves: new BN(trenchAccount.realTokenReserves.toString()),
      });

      // 计算用户想花费的 USDC 数量
      let usdcToSpend: number;
      if (amount === 'MAX') {
        usdcToSpend = userUsdcBalance;
      } else if (amount.endsWith('%')) {
        const pct = parseFloat(amount.replace('%', '')) / 100;
        usdcToSpend = userUsdcBalance * pct;
      } else {
        // 明确的 USDC 数量
        usdcToSpend = parseFloat(amount) * UNITS_PER_USDC;
      }

      if (usdcToSpend <= 0) {
        console.warn('Insufficient USDC balance for BUY.');
        return null;
      }

      const usdcAmount = new BN(Math.floor(usdcToSpend));

      // 使用计算器预估能买到的 token 数量 (考虑手续费)
      const estimatedTokens = calc.calculateBuyAmountOutWithFee(usdcAmount);

      if (estimatedTokens.lte(new BN(0))) {
        console.warn('Cannot estimate tokens to buy.');
        return null;
      }

      // 应用滑点保护: tokensToBuy = estimatedTokens * (1 - slippage)
      const tokensToBuy = estimatedTokens
        .mul(new BN(BASIS_POINTS - SLIPPAGE_BPS))
        .div(new BN(BASIS_POINTS));

      console.log(
        `[BUY] USDC to spend: ${usdcAmount.toString()} atomic units, ` +
          `Estimated tokens: ${estimatedTokens.toString()}, ` +
          `Tokens to buy (with slippage): ${tokensToBuy.toString()}`,
      );

      if (tokensToBuy.lte(new BN(0))) {
        console.warn('Token amount after slippage is 0.');
        return null;
      }

      const createAtaIx = createAssociatedTokenAccountIdempotentInstruction(
        user,
        userTokenAccount,
        user,
        tokenMint,
      );
      tx.add(createAtaIx);

      // maxUsdcCost: 用户愿意花费的最大 USDC 数量
      const maxUsdcCost = usdcAmount;

      const buyIx = await sdk.buyUsdc(
        trenchId,
        tokensToBuy,
        maxUsdcCost,
        trenchTokenVault,
        userTokenAccount,
        trenchUsdcVault,
        userUsdcAccount,
        thinkId,
      );
      tx.add(buyIx);
    } else if (action === 'SELL') {
      console.log(`[Trading Phase] Executing SELL: ${amount}`);
      const userTokenBalanceBN = await sdk.getTokenBalance(trenchId, user);

      let tokensToSell: BN;

      if (amount === 'MAX') {
        tokensToSell = userTokenBalanceBN;
      } else if (amount.endsWith('%')) {
        const pct = parseFloat(amount.replace('%', '')) / 100;
        const pctBN = new BN(pct * 10000);
        tokensToSell = userTokenBalanceBN.mul(pctBN).div(new BN(10000));
      } else {
        // Token has 6 decimals precision
        tokensToSell = new BN(parseFloat(amount) * 1_000_000);
      }

      if (tokensToSell.lte(new BN(0))) {
        console.warn('No tokens to sell.');
        return null;
      }

      // Prepare Accounts
      const trenchTokenVault = sdk.getTrenchTokenVault(trenchId);
      const userTokenAccount = sdk.getUserTokenAccount(trenchId, user);

      // minUsdcOutput: 0 for now (no slippage protection on output)
      const minUsdcOut = new BN(0);

      const sellIx = await sdk.sellUsdc(
        trenchId,
        tokensToSell,
        minUsdcOut,
        trenchTokenVault,
        userTokenAccount,
        trenchUsdcVault,
        userUsdcAccount,
        thinkId,
      );
      tx.add(sellIx);
    }
  }

  if (tx.instructions.length === 0) return null;

  try {
    const signature = await sdk.provider.sendAndConfirm(tx);
    console.log('Transaction success:', signature);
    return signature;
  } catch (err) {
    console.error('Execution failed:', err);
    return null;
  }
}

/**
 * 执行交易选项
 */
export interface ExecuteActionOptions {
  /** 已创建的 ThinkReason ID（优先使用） */
  thinkReasonId?: number;
  /** @deprecated 使用 thinkReasonId */
  createThinkReason?: ThinkReasonCreator;
  /** 缓存的 USDC 余额（atomic units），避免重复 RPC 调用 */
  cachedUsdcBalance?: number;
}

/**
 * 使用自定义签名器执行交易
 * 支持平台钱包 (Keypair) 和用户 Turnkey 钱包
 */
export async function executeActionWithSigner(
  connection: Connection,
  sdk: EvaArenaSDK,
  trenchId: BN,
  decision: AgentDecision,
  currentPhase: 'bidding' | 'trading' | 'settlement',
  userPublicKey: PublicKey,
  signer: TransactionSigner,
  options?: ExecuteActionOptions,
): Promise<string | null> {
  const { action, analysis, reason } = decision;
  // LLM 可能返回数字类型的 amount，确保转换为字符串
  const amount = String(decision.amount);

  if (action === 'HOLD') {
    console.log('Agent decided to HOLD.');
    return null;
  }

  if (currentPhase === 'settlement') {
    console.warn('Cannot trade during settlement phase.');
    return null;
  }

  // 获取 thinkId：优先使用已传入的 ID，否则使用旧的创建方式
  let thinkId = new BN(0);
  if (options?.thinkReasonId) {
    thinkId = new BN(options.thinkReasonId);
  } else if (options?.createThinkReason) {
    try {
      const content = `${analysis || ''} ${reason || ''}`.trim();
      const actionStr = `${action}:${amount}`;
      const reasonId = await options.createThinkReason(content, actionStr);
      thinkId = new BN(reasonId);
      console.log(`[ThinkReason] Saved with ID: ${reasonId}`);
    } catch (error) {
      console.warn(`[ThinkReason] Failed to save reason: ${error}`);
      // 继续执行交易，thinkId 使用默认值 0
    }
  }

  const user = userPublicKey;

  const tx = new Transaction();
  const latestBlockhash = await connection.getLatestBlockhash();
  tx.recentBlockhash = latestBlockhash.blockhash;
  tx.feePayer = user;

  // 从 global state 获取 USDC mint
  const globalState = await sdk.getGlobalState();
  const usdcMint = globalState.usdcMint;

  // 获取用户 USDC 余额（优先使用缓存）
  const userUsdcBalance =
    options?.cachedUsdcBalance ??
    Number(
      await sdk.getUsdcBalance(
        usdcMint,
        sdk.getUserUsdcAccount(usdcMint, user),
      ),
    );

  // 获取用户 USDC ATA
  const userUsdcAccount = sdk.getUserUsdcAccount(usdcMint, user);
  // 获取 trench USDC vault
  const trenchUsdcVault = sdk.getTrenchUsdcVault(trenchId, usdcMint);

  if (currentPhase === 'bidding') {
    console.log(
      `[Bidding Phase] Executing ${action} (mapped to Deposit/Withdraw)`,
    );

    if (action === 'BUY') {
      // BUY -> DEPOSIT USDC
      let usdcToDeposit: number;
      if (amount === 'MAX') {
        usdcToDeposit = userUsdcBalance;
      } else if (amount.endsWith('%')) {
        const pct = parseFloat(amount.replace('%', '')) / 100;
        usdcToDeposit = userUsdcBalance * pct;
      } else {
        usdcToDeposit = parseFloat(amount) * UNITS_PER_USDC;
      }

      if (usdcToDeposit <= 0) {
        console.warn('Insufficient USDC to deposit.');
        return null;
      }

      const ix = await sdk.deposit(
        trenchId,
        new BN(Math.floor(usdcToDeposit)),
        thinkId,
      );
      tx.add(ix);
    } else if (action === 'SELL') {
      // SELL -> WITHDRAW USDC
      let usdcToWithdraw: number = 0;

      if (amount === 'MAX') {
        console.warn(
          'MAX Withdraw not fully supported without deposit tracking. Using 0.',
        );
      } else if (!amount.endsWith('%')) {
        usdcToWithdraw = parseFloat(amount) * UNITS_PER_USDC;
      }

      if (usdcToWithdraw > 0) {
        const ix = await sdk.withdraw(
          trenchId,
          new BN(Math.floor(usdcToWithdraw)),
          thinkId,
        );
        tx.add(ix);
      } else {
        console.warn('Invalid withdraw amount.');
        return null;
      }
    }
  } else {
    // --- TRADING PHASE (Bonding Curve) ---
    if (action === 'BUY') {
      console.log(`[Trading Phase] Executing BUY: ${amount}`);

      const trenchTokenVault = sdk.getTrenchTokenVault(trenchId);
      const userTokenAccount = sdk.getUserTokenAccount(trenchId, user);
      const tokenMint = sdk.getTokenMint(trenchId);

      const trenchPDA = sdk.getTrenchPDA(trenchId);
      const trenchAccount = await sdk.program.account.trench.fetch(trenchPDA);

      const calc = new BondingCurveCalc({
        virtualUsdcReserves: new BN(
          trenchAccount.virtualUsdcReserves.toString(),
        ),
        virtualTokenReserves: new BN(
          trenchAccount.virtualTokenReserves.toString(),
        ),
        realUsdcReserves: new BN(trenchAccount.realUsdcReserves.toString()),
        realTokenReserves: new BN(trenchAccount.realTokenReserves.toString()),
      });

      let usdcToSpend: number;
      if (amount === 'MAX') {
        usdcToSpend = userUsdcBalance;
      } else if (amount.endsWith('%')) {
        const pct = parseFloat(amount.replace('%', '')) / 100;
        usdcToSpend = userUsdcBalance * pct;
      } else {
        usdcToSpend = parseFloat(amount) * UNITS_PER_USDC;
      }

      if (usdcToSpend <= 0) {
        console.warn('Insufficient USDC balance for BUY.');
        return null;
      }

      const usdcAmount = new BN(Math.floor(usdcToSpend));
      const estimatedTokens = calc.calculateBuyAmountOutWithFee(usdcAmount);

      if (estimatedTokens.lte(new BN(0))) {
        console.warn('Cannot estimate tokens to buy.');
        return null;
      }

      const tokensToBuy = estimatedTokens
        .mul(new BN(BASIS_POINTS - SLIPPAGE_BPS))
        .div(new BN(BASIS_POINTS));

      console.log(
        `[BUY] USDC to spend: ${usdcAmount.toString()} atomic units, ` +
          `Estimated tokens: ${estimatedTokens.toString()}, ` +
          `Tokens to buy (with slippage): ${tokensToBuy.toString()}`,
      );

      if (tokensToBuy.lte(new BN(0))) {
        console.warn('Token amount after slippage is 0.');
        return null;
      }

      const createAtaIx = createAssociatedTokenAccountIdempotentInstruction(
        user,
        userTokenAccount,
        user,
        tokenMint,
      );
      tx.add(createAtaIx);

      const maxUsdcCost = usdcAmount;
      const buyIx = await sdk.buyUsdc(
        trenchId,
        tokensToBuy,
        maxUsdcCost,
        trenchTokenVault,
        userTokenAccount,
        trenchUsdcVault,
        userUsdcAccount,
        thinkId,
      );
      tx.add(buyIx);
    } else if (action === 'SELL') {
      console.log(`[Trading Phase] Executing SELL: ${amount}`);
      const userTokenBalanceBN = await sdk.getTokenBalance(trenchId, user);

      let tokensToSell: BN;

      if (amount === 'MAX') {
        tokensToSell = userTokenBalanceBN;
      } else if (amount.endsWith('%')) {
        const pct = parseFloat(amount.replace('%', '')) / 100;
        const pctBN = new BN(pct * 10000);
        tokensToSell = userTokenBalanceBN.mul(pctBN).div(new BN(10000));
      } else {
        // Token has 6 decimals precision
        tokensToSell = new BN(parseFloat(amount) * 1_000_000);
      }

      if (tokensToSell.lte(new BN(0))) {
        console.warn('No tokens to sell.');
        return null;
      }

      const trenchTokenVault = sdk.getTrenchTokenVault(trenchId);
      const userTokenAccount = sdk.getUserTokenAccount(trenchId, user);
      const minUsdcOut = new BN(0);

      const sellIx = await sdk.sellUsdc(
        trenchId,
        tokensToSell,
        minUsdcOut,
        trenchTokenVault,
        userTokenAccount,
        trenchUsdcVault,
        userUsdcAccount,
        thinkId,
      );
      tx.add(sellIx);
    }
  }

  if (tx.instructions.length === 0) return null;

  try {
    // 使用自定义签名器签名交易
    const signedTx = await signer(tx);

    // 发送已签名交易
    const signature = await connection.sendRawTransaction(
      signedTx.serialize(),
      {
        skipPreflight: true,
        maxRetries: 3,
      },
    );

    // 等待确认
    await connection.confirmTransaction({
      signature,
      blockhash: latestBlockhash.blockhash,
      lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
    });

    console.log('Transaction success:', signature);
    return signature;
  } catch (err) {
    console.error('Execution failed:', err);
    return null;
  }
}
