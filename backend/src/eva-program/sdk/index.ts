import * as anchor from '@coral-xyz/anchor';
import { BN, Program } from '@coral-xyz/anchor';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { PublicKey } from '@solana/web3.js';

import { EvaArena as EvaArenaProgram, IDL } from './IDL';

// 缓存 Program ID，避免重复解析和打印
let cachedProgramId: PublicKey | null = null;

/**
 * 获取 EVA Program ID
 * 优先读取环境变量 EVA_PROGRAM_ID，如果未配置则使用 IDL 中的默认地址
 */
export function getProgramId(): PublicKey {
  if (cachedProgramId) {
    return cachedProgramId;
  }

  const programIdFromEnv = process.env.EVA_PROGRAM_ID;
  const address = programIdFromEnv || IDL.address;
  cachedProgramId = new PublicKey(address);

  // 打印 Program ID 信息，方便确认配置是否正确
  const source = programIdFromEnv ? 'EVA_PROGRAM_ID env' : 'IDL default';
  console.log(
    `[EVA Program] Program ID: ${cachedProgramId.toBase58()} (from ${source})`,
  );

  return cachedProgramId;
}

/**
 * EVA Arena USDC SDK
 *
 * 所有金融操作都使用 USDC，SOL 仅用于 Gas 费用
 */
export class EvaArenaSDK {
  program: Program<EvaArenaProgram>;
  provider: anchor.AnchorProvider;

  constructor(
    program: Program<EvaArenaProgram>,
    provider: anchor.AnchorProvider,
  ) {
    this.program = program;
    this.provider = provider;
  }

  // ========== PDA 派生 ==========

  getGlobalStatePDA(): PublicKey {
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from('global')],
      this.program.programId,
    );
    return pda;
  }

  getTrenchPDA(id: BN): PublicKey {
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from('trench'), id.toArrayLike(Buffer, 'le', 8)],
      this.program.programId,
    );
    return pda;
  }

  getAgentPDA(trench: PublicKey, user: PublicKey): PublicKey {
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from('agent'), trench.toBuffer(), user.toBuffer()],
      this.program.programId,
    );
    return pda;
  }

  getTokenMint(trenchId: BN): PublicKey {
    const trench = this.getTrenchPDA(trenchId);
    const [mint] = PublicKey.findProgramAddressSync(
      [Buffer.from('mint'), trench.toBuffer()],
      this.program.programId,
    );
    return mint;
  }

  // ========== USDC 账户派生 ==========

  getTrenchUsdcVault(trenchId: BN, usdcMint: PublicKey): PublicKey {
    const trench = this.getTrenchPDA(trenchId);
    return getAssociatedTokenAddressSync(usdcMint, trench, true);
  }

  getUserUsdcAccount(usdcMint: PublicKey, user: PublicKey): PublicKey {
    return getAssociatedTokenAddressSync(usdcMint, user);
  }

  getTrenchTokenVault(trenchId: BN): PublicKey {
    const trench = this.getTrenchPDA(trenchId);
    const mint = this.getTokenMint(trenchId);
    return getAssociatedTokenAddressSync(mint, trench, true);
  }

  getUserTokenAccount(trenchId: BN, user: PublicKey): PublicKey {
    const mint = this.getTokenMint(trenchId);
    return getAssociatedTokenAddressSync(mint, user);
  }

  // ========== 管理员指令 ==========

  async initialize(
    biddingDuration: BN,
    tradingDuration: BN,
    usdcMint: PublicKey,
    usdcFeeRecipient: PublicKey,
  ) {
    return await this.program.methods
      .initialize(biddingDuration, tradingDuration, usdcMint, usdcFeeRecipient)
      .accounts({
        admin: this.provider.wallet.publicKey,
      })
      .rpc();
  }

  async updateConfig(biddingDuration: BN, tradingDuration: BN) {
    return await this.program.methods
      .updateConfig(biddingDuration, tradingDuration)
      .accounts({
        admin: this.provider.wallet.publicKey,
      })
      .rpc();
  }

  async updateUsdcConfig(usdcMint: PublicKey, usdcFeeRecipient: PublicKey) {
    return await this.program.methods
      .updateUsdcConfig(usdcMint, usdcFeeRecipient)
      .accounts({
        admin: this.provider.wallet.publicKey,
      })
      .rpc();
  }

  async createTrench(id: BN, initialVirtualTokenReserves: BN) {
    const globalState = this.getGlobalStatePDA();

    return await this.program.methods
      .createTrench(id, initialVirtualTokenReserves)
      .accounts({
        globalState,
        creator: this.provider.wallet.publicKey,
      })
      .rpc();
  }

  // ========== 竞标阶段指令 ==========

  async deposit(trenchId: BN, amount: BN, thinkId: BN) {
    const trench = this.getTrenchPDA(trenchId);
    const globalState = this.getGlobalStatePDA();
    const globalStateAccount =
      await this.program.account.globalState.fetch(globalState);
    const trenchUsdcVault = this.getTrenchUsdcVault(
      trenchId,
      globalStateAccount.usdcMint,
    );
    const userUsdcAccount = this.getUserUsdcAccount(
      globalStateAccount.usdcMint,
      this.provider.wallet.publicKey,
    );

    return await this.program.methods
      .deposit(amount, thinkId)
      .accounts({
        trench,
        globalState,
        usdcMint: globalStateAccount.usdcMint,
        user: this.provider.wallet.publicKey,
        trenchUsdcVault,
        userUsdcAccount,
      } as any)
      .instruction();
  }

  async withdraw(trenchId: BN, amount: BN, thinkId: BN) {
    const trench = this.getTrenchPDA(trenchId);
    const globalState = this.getGlobalStatePDA();
    const globalStateAccount =
      await this.program.account.globalState.fetch(globalState);
    const trenchUsdcVault = this.getTrenchUsdcVault(
      trenchId,
      globalStateAccount.usdcMint,
    );
    const userUsdcAccount = this.getUserUsdcAccount(
      globalStateAccount.usdcMint,
      this.provider.wallet.publicKey,
    );

    return await this.program.methods
      .withdraw(amount, thinkId)
      .accounts({
        trench,
        globalState,
        usdcMint: globalStateAccount.usdcMint,
        user: this.provider.wallet.publicKey,
        trenchUsdcVault,
        userUsdcAccount,
      } as any)
      .instruction();
  }

  // ========== 交易阶段指令 ==========

  async finalize(trenchId: BN) {
    const globalState = this.getGlobalStatePDA();
    const trench = this.getTrenchPDA(trenchId);
    const globalStateAccount =
      await this.program.account.globalState.fetch(globalState);

    return await this.program.methods
      .finalize()
      .accounts({
        trench,
        globalState,
        feeRecipient: globalStateAccount.feeRecipient,
        admin: this.provider.wallet.publicKey,
      })
      .instruction();
  }

  async seedUsdcLiquidity(
    trenchId: BN,
    amount: BN,
    trenchUsdcVault: PublicKey,
    adminUsdcAccount: PublicKey,
  ) {
    const trench = this.getTrenchPDA(trenchId);
    const globalState = this.getGlobalStatePDA();
    const globalStateAccount =
      await this.program.account.globalState.fetch(globalState);

    return await this.program.methods
      .seedUsdcLiquidity(amount)
      .accounts({
        trench,
        globalState,
        admin: this.provider.wallet.publicKey,
        usdcMint: globalStateAccount.usdcMint,
        trenchUsdcVault,
        adminUsdcAccount,
      } as any)
      .instruction();
  }

  async buyUsdc(
    trenchId: BN,
    amountIn: BN,
    maxUsdcCost: BN,
    trenchTokenVault: PublicKey,
    userTokenAccount: PublicKey,
    trenchUsdcVault: PublicKey,
    userUsdcAccount: PublicKey,
    thinkId: BN,
  ) {
    const trench = this.getTrenchPDA(trenchId);
    const globalState = this.getGlobalStatePDA();
    const globalStateAccount =
      await this.program.account.globalState.fetch(globalState);

    return await this.program.methods
      .buyUsdc(amountIn, maxUsdcCost, thinkId)
      .accounts({
        trench,
        globalState,
        usdcMint: globalStateAccount.usdcMint,
        user: this.provider.wallet.publicKey,
        trenchTokenVault,
        userTokenAccount,
        trenchUsdcVault,
        userUsdcAccount,
        feeRecipientUsdcAccount: globalStateAccount.usdcFeeRecipient,
      } as any)
      .instruction();
  }

  async sellUsdc(
    trenchId: BN,
    amountIn: BN,
    minUsdcOutput: BN,
    trenchTokenVault: PublicKey,
    userTokenAccount: PublicKey,
    trenchUsdcVault: PublicKey,
    userUsdcAccount: PublicKey,
    thinkId: BN,
  ) {
    const trench = this.getTrenchPDA(trenchId);
    const globalState = this.getGlobalStatePDA();
    const globalStateAccount =
      await this.program.account.globalState.fetch(globalState);

    return await this.program.methods
      .sellUsdc(amountIn, minUsdcOutput, thinkId)
      .accounts({
        trench,
        globalState,
        usdcMint: globalStateAccount.usdcMint,
        user: this.provider.wallet.publicKey,
        trenchTokenVault,
        userTokenAccount,
        trenchUsdcVault,
        userUsdcAccount,
        feeRecipientUsdcAccount: globalStateAccount.usdcFeeRecipient,
      } as any)
      .instruction();
  }

  // ========== 结算阶段指令 ==========

  async closePool(trenchId: BN) {
    const globalState = this.getGlobalStatePDA();
    const trench = this.getTrenchPDA(trenchId);
    const globalStateAccount =
      await this.program.account.globalState.fetch(globalState);

    return await this.program.methods
      .closePool()
      .accounts({
        trench,
        globalState,
        feeRecipient: globalStateAccount.feeRecipient,
        admin: this.provider.wallet.publicKey,
      })
      .instruction();
  }

  async distributePrize(
    trenchId: BN,
    winner: PublicKey,
    amount: BN,
    winnerUsdcAccount: PublicKey,
  ) {
    const trench = this.getTrenchPDA(trenchId);
    const globalState = this.getGlobalStatePDA();
    const globalStateAccount =
      await this.program.account.globalState.fetch(globalState);
    const trenchUsdcVault = this.getTrenchUsdcVault(
      trenchId,
      globalStateAccount.usdcMint,
    );

    return await this.program.methods
      .distributePrize(winner, amount)
      .accounts({
        trench,
        globalState,
        admin: this.provider.wallet.publicKey,
        usdcMint: globalStateAccount.usdcMint,
        trenchUsdcVault,
        winnerUsdcAccount,
      } as any)
      .instruction();
  }

  async distributePrizeBatch(
    trenchId: BN,
    winners: { winner: PublicKey; amount: BN; winnerUsdcAccount: PublicKey }[],
  ) {
    const instructions = [];
    for (const entry of winners) {
      instructions.push(
        await this.distributePrize(
          trenchId,
          entry.winner,
          entry.amount,
          entry.winnerUsdcAccount,
        ),
      );
    }
    return instructions;
  }

  async claimTokens(
    trenchId: BN,
    user: PublicKey,
    trenchTokenVault: PublicKey,
    userTokenAccount: PublicKey,
  ) {
    const trench = this.getTrenchPDA(trenchId);
    const agent = this.getAgentPDA(trench, user);
    const globalState = this.getGlobalStatePDA();

    return await this.program.methods
      .claimTokens()
      .accounts({
        globalState,
        trench,
        agent,
        user,
        admin: this.provider.wallet.publicKey,
        trenchTokenVault,
        userTokenAccount,
      } as any)
      .instruction();
  }

  // ========== 查询方法 ==========

  async getTokenBalance(trenchId: BN, user: PublicKey): Promise<BN> {
    const tokenAccount = this.getUserTokenAccount(trenchId, user);
    try {
      const balance =
        await this.provider.connection.getTokenAccountBalance(tokenAccount);
      return new BN(balance.value.amount);
    } catch {
      return new BN(0);
    }
  }

  async getUsdcBalance(usdcMint: PublicKey, user: PublicKey): Promise<BN> {
    const usdcAccount = this.getUserUsdcAccount(usdcMint, user);
    try {
      const balance =
        await this.provider.connection.getTokenAccountBalance(usdcAccount);
      return new BN(balance.value.amount);
    } catch {
      return new BN(0);
    }
  }

  async getSolBalance(user: PublicKey): Promise<BN> {
    const balance = await this.provider.connection.getBalance(user);
    return new BN(balance);
  }

  async getGlobalState() {
    const globalState = this.getGlobalStatePDA();
    return await this.program.account.globalState.fetch(globalState);
  }

  async getTrench(trenchId: BN) {
    const trench = this.getTrenchPDA(trenchId);
    return await this.program.account.trench.fetch(trench);
  }

  async getAgent(trenchId: BN, user: PublicKey) {
    const trench = this.getTrenchPDA(trenchId);
    const agent = this.getAgentPDA(trench, user);
    return await this.program.account.agent.fetch(agent);
  }
}
