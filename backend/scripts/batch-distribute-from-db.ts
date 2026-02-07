/**
 * 批量分发脚本 - 按比例分发奖励
 *
 * 功能：
 * 1. 查询 transaction 表，找出没有 PRIZE 类型记录的 trench_id（未分发过的）
 * 2. 查询这些 trench 在链上的 prizePoolReserves
 * 3. 按照正常比例分发奖励给获胜者：
 *    - Top 1: 50%
 *    - Top 2: 30%
 *    - Top 3: 15%
 *    - 剩余 holders: 5% (按持有量比例)
 *
 * 用法：npx ts-node scripts/batch-distribute-from-db.ts
 */

import * as anchor from '@coral-xyz/anchor';
import { BN } from '@coral-xyz/anchor';
import { PrismaClient } from '@prisma/client';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import {
  Connection,
  Keypair,
  PublicKey,
  SendTransactionError,
} from '@solana/web3.js';
import BigNumber from 'bignumber.js';
import bs58 from 'bs58';
import * as dotenv from 'dotenv';

import { calculatePrizeDistributionUtil } from '../src/common/utils/prize.util';
import { EvaArenaSDK } from '../src/eva-program/sdk';
import { EvaArena as EvaArenaProgram, IDL } from '../src/eva-program/sdk/IDL';

// 加载环境变量
dotenv.config();

// ============== 可配置参数 ==============
// 从这个 trenchId 开始检查（包含），设置为 0 表示从头开始
const START_TRENCH_ID = 3000;

// 每次分发后的延迟（毫秒）
const DELAY_MS = 500;
// ========================================

const prisma = new PrismaClient();

interface DistributeDetail {
  trenchId: number;
  trenchPda: string;
  onChainBalance: string;
  winnersCount: number;
  status: 'distributed' | 'skipped' | 'failed';
  signature?: string;
  error?: string;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log('🚀 批量分发脚本启动 (按比例分发奖励)');
  console.log('📊 奖励分配规则: Top1=50%, Top2=30%, Top3=15%, 其他=5%');
  console.log(`📍 起始 TrenchId: ${START_TRENCH_ID}\n`);

  // 1. 初始化 Solana 连接
  const rpcUrl = process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com';
  console.log(`🔗 RPC: ${rpcUrl}`);
  const connection = new Connection(rpcUrl, 'confirmed');

  // 2. 加载 Admin 钱包（从环境变量）
  const adminPrivateKey = process.env.EVA_ADMIN_PRIVATE_KEY;
  if (!adminPrivateKey) {
    throw new Error('EVA_ADMIN_PRIVATE_KEY is required in .env');
  }
  let keypair: Keypair;
  if (adminPrivateKey.startsWith('[')) {
    // JSON 数组格式
    const secretKey = Uint8Array.from(JSON.parse(adminPrivateKey));
    keypair = Keypair.fromSecretKey(secretKey);
  } else {
    // Base58 编码格式
    const secretKey = bs58.decode(adminPrivateKey);
    keypair = Keypair.fromSecretKey(secretKey);
  }
  const wallet = new anchor.Wallet(keypair);
  console.log(`👛 Admin 钱包: ${wallet.publicKey.toBase58()}\n`);

  // 3. 初始化 Provider 和 SDK
  const provider = new anchor.AnchorProvider(connection, wallet, {
    commitment: 'confirmed',
  });
  anchor.setProvider(provider);

  const program = new anchor.Program(
    IDL as any,
    provider,
  ) as unknown as anchor.Program<EvaArenaProgram>;

  const sdk = new EvaArenaSDK(program, provider);

  // 获取 global state 用于 USDC mint
  const globalState = await sdk.getGlobalState();

  // 4. 查询已经有 PRIZE 记录的 trenchId 列表
  console.log('📊 查询已分发过的 Trench（有 PRIZE 记录）...');
  const distributedTrenchIds = await prisma.transaction.findMany({
    where: { txType: 'PRIZE' },
    select: { trenchId: true },
    distinct: ['trenchId'],
  });
  const distributedIdSet = new Set(distributedTrenchIds.map((t) => t.trenchId));
  console.log(`✅ 已分发过的 Trench 数量: ${distributedIdSet.size}`);

  // 5. 查询所有 trench，过滤掉已分发的，并从 START_TRENCH_ID 开始
  console.log('📊 查询未分发的 Trench...');
  const allTrenches = await prisma.trench.findMany({
    where: {
      trenchId: { gte: START_TRENCH_ID },
    },
    orderBy: { trenchId: 'asc' },
    select: { id: true, trenchId: true },
  });

  const trenches = allTrenches.filter((t) => !distributedIdSet.has(t.id));
  console.log(
    `✅ 从 TrenchId >= ${START_TRENCH_ID} 开始, 共 ${allTrenches.length} 个, 未分发: ${trenches.length}, 已有PRIZE记录: ${allTrenches.length - trenches.length}\n`,
  );

  const details: DistributeDetail[] = [];
  let distributedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  // 6. 遍历每个未分发的 trench 进行分发
  for (const trench of trenches) {
    const trenchIdRaw = Number(trench.trenchId);
    const trenchDbId = trench.id;
    const trenchBN = new BN(trenchIdRaw);
    const trenchPDA = sdk.getTrenchPDA(trenchBN);
    const trenchPdaStr = trenchPDA.toBase58();

    try {
      // 从链上获取 trench 账户数据
      let trenchAccount;
      try {
        trenchAccount = await sdk.program.account.trench.fetch(trenchPDA);
      } catch {
        console.log(`⏭️  Trench ${trenchIdRaw}: 无法获取链上账户, 跳过`);
        details.push({
          trenchId: trenchIdRaw,
          trenchPda: trenchPdaStr,
          onChainBalance: '0',
          winnersCount: 0,
          status: 'skipped',
          error: 'Account not found on chain',
        });
        skippedCount++;
        continue;
      }

      // 获取链上 prizePoolReserves
      const prizePoolReserves: BN = trenchAccount.prizePoolReserves;
      const totalPrizePool = prizePoolReserves.toString();

      // 如果余额为 0，跳过
      if (prizePoolReserves.isZero()) {
        console.log(`⏭️  Trench ${trenchIdRaw}: 链上余额为 0, 跳过`);
        details.push({
          trenchId: trenchIdRaw,
          trenchPda: trenchPdaStr,
          onChainBalance: '0',
          winnersCount: 0,
          status: 'skipped',
        });
        skippedCount++;
        continue;
      }

      const solAmount = new BigNumber(totalPrizePool).dividedBy(1e9).toFixed(9);
      console.log(
        `💰 Trench ${trenchIdRaw}: 链上 prizePoolReserves = ${totalPrizePool} lamports (${solAmount} SOL)`,
      );

      // 查询该 trench 的所有参与者，按 tokenBalance 降序排列
      const participants = await prisma.trenchParticipant.findMany({
        where: { trenchId: trenchDbId },
        orderBy: { tokenBalance: 'desc' },
        select: {
          id: true,
          userAddress: true,
          tokenBalance: true,
        },
      });

      if (participants.length === 0) {
        console.log(`⏭️  Trench ${trenchIdRaw}: 无参与者, 跳过`);
        details.push({
          trenchId: trenchIdRaw,
          trenchPda: trenchPdaStr,
          onChainBalance: totalPrizePool,
          winnersCount: 0,
          status: 'skipped',
          error: 'No participants',
        });
        skippedCount++;
        continue;
      }

      // 计算奖励分配
      const { prizeMap } = calculatePrizeDistributionUtil(
        totalPrizePool,
        participants.map((p) => ({
          id: p.id,
          tokenBalance: p.tokenBalance,
        })),
      );

      if (prizeMap.size === 0) {
        console.log(`⏭️  Trench ${trenchIdRaw}: 无有效奖励分配, 跳过`);
        details.push({
          trenchId: trenchIdRaw,
          trenchPda: trenchPdaStr,
          onChainBalance: totalPrizePool,
          winnersCount: 0,
          status: 'skipped',
          error: 'No valid prize distribution',
        });
        skippedCount++;
        continue;
      }

      // 构建 winners 和 amounts 数组
      const winners: PublicKey[] = [];
      const amounts: BN[] = [];

      // 创建 participantId -> userAddress 的映射
      const participantMap = new Map(
        participants.map((p) => [p.id, p.userAddress]),
      );

      for (const [participantId, prizeAmount] of prizeMap) {
        const userAddress = participantMap.get(participantId);
        if (userAddress) {
          winners.push(new PublicKey(userAddress));
          amounts.push(new BN(prizeAmount));
        }
      }

      console.log(`  📤 分发给 ${winners.length} 个获奖者:`);
      for (let i = 0; i < Math.min(3, winners.length); i++) {
        const usdcPrize = new BigNumber(amounts[i].toString())
          .dividedBy(1e6)
          .toFixed(6);
        console.log(
          `     Top ${i + 1}: ${winners[i].toBase58().slice(0, 8)}... -> ${usdcPrize} USDC`,
        );
      }
      if (winners.length > 3) {
        console.log(`     ... 和其他 ${winners.length - 3} 个 holders`);
      }

      // 构建 winners 数组并调用 distributePrizeBatch
      const winnersWithAccounts = winners.map((winner, idx) => ({
        winner,
        amount: amounts[idx],
        winnerUsdcAccount: getAssociatedTokenAddressSync(
          globalState.usdcMint,
          winner,
        ),
      }));
      const instructions = await sdk.distributePrizeBatch(
        trenchBN,
        winnersWithAccounts,
      );

      const tx = new anchor.web3.Transaction().add(...instructions);
      const signature = await connection.sendTransaction(tx, [wallet.payer]);

      // 等待确认
      await connection.confirmTransaction(signature, 'confirmed');

      console.log(`✅ Trench ${trenchIdRaw} 分发成功: ${signature}`);
      details.push({
        trenchId: trenchIdRaw,
        trenchPda: trenchPdaStr,
        onChainBalance: totalPrizePool,
        winnersCount: winners.length,
        status: 'distributed',
        signature,
      });
      distributedCount++;

      // 延迟避免 RPC 限制
      await delay(DELAY_MS);
    } catch (error: any) {
      let errorMessage = error.message;

      // 处理 SendTransactionError，获取详细日志
      if (error instanceof SendTransactionError) {
        try {
          const logs = await error.getLogs(connection);
          if (logs && logs.length > 0) {
            errorMessage = `${error.message}\nLogs: ${logs.join('\n')}`;
            console.error(`❌ Trench ${trenchIdRaw} 分发失败:`);
            console.error(`   Message: ${error.message}`);
            console.error(`   Logs:`);
            logs.forEach((log) => console.error(`     ${log}`));
          }
        } catch {
          // 无法获取日志，使用原始错误信息
        }
      } else {
        console.error(`❌ Trench ${trenchIdRaw} 分发失败: ${errorMessage}`);
      }

      details.push({
        trenchId: trenchIdRaw,
        trenchPda: trenchPdaStr,
        onChainBalance: '0',
        winnersCount: 0,
        status: 'failed',
        error: errorMessage,
      });
      failedCount++;
    }
  }

  // 7. 输出结果汇总
  console.log('\n========================================');
  console.log('📋 分发结果汇总');
  console.log('========================================');
  console.log(`数据库总 Trench 数量: ${allTrenches.length}`);
  console.log(`📌 已有 PRIZE 记录（跳过）: ${distributedIdSet.size}`);
  console.log(`📊 本次处理 Trench 数量: ${trenches.length}`);
  console.log(`   ✅ 成功分发: ${distributedCount}`);
  console.log(`   ⏭️  跳过（无余额/无账户/无参与者）: ${skippedCount}`);
  console.log(`   ❌ 失败: ${failedCount}`);
  console.log('========================================\n');

  // 8. 输出详细结果
  if (distributedCount > 0) {
    console.log('📝 分发详情:');
    for (const detail of details.filter((d) => d.status === 'distributed')) {
      const solAmount = new BigNumber(detail.onChainBalance)
        .dividedBy(1e9)
        .toFixed(6);
      console.log(
        `  - Trench ${detail.trenchId}: ${solAmount} SOL -> ${detail.winnersCount} 获奖者 | ${detail.signature}`,
      );
    }
  }

  if (failedCount > 0) {
    console.log('\n⚠️  失败详情:');
    for (const detail of details.filter((d) => d.status === 'failed')) {
      console.log(`  - Trench ${detail.trenchId}: ${detail.error}`);
    }
  }

  console.log('\n🎉 脚本执行完成!');
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (e) => {
    console.error('❌ 脚本执行失败:', e);
    await prisma.$disconnect();
    process.exit(1);
  });
