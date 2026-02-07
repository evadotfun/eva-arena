/**
 * 修复用户钱包累计充提金额脚本
 *
 * 功能：从 UserWalletTransaction 表重新计算所有用户的累计充值和累计提现金额
 * - walletTotalDeposited: 累计充值 (lamports)
 * - walletTotalWithdrawn: 累计提现 (lamports)
 *
 * 用法：npx ts-node scripts/fix-user-wallet-totals.ts
 */

import { PrismaClient, WalletTransactionType } from '@prisma/client';
import * as dotenv from 'dotenv';

// 加载环境变量
dotenv.config();

const prisma = new PrismaClient();

async function main() {
  console.log('🚀 修复用户钱包累计充提金额脚本启动\n');

  // 1. 获取所有有 Turnkey 钱包的用户
  console.log('📊 查询所有有 Turnkey 钱包的用户...');
  const users = await prisma.user.findMany({
    where: {
      turnkeyAddress: { not: null },
    },
    select: {
      id: true,
      publicKey: true,
      turnkeyAddress: true,
      walletTotalDeposited: true,
      walletTotalWithdrawn: true,
    },
  });

  console.log(`✅ 找到 ${users.length} 个用户\n`);

  if (users.length === 0) {
    console.log('ℹ️  没有需要处理的用户');
    return;
  }

  // 2. 使用 SQL 聚合查询所有用户的充提统计
  console.log('📊 从交易记录表聚合统计数据...');

  const aggregatedStats = await prisma.$queryRaw<
    Array<{
      user_id: string;
      tx_type: string;
      total_amount: bigint;
    }>
  >`
    SELECT 
      user_id,
      tx_type,
      COALESCE(SUM(CAST(amount AS BIGINT)), 0) as total_amount
    FROM user_wallet_transaction
    WHERE status = 'SUCCESS'
    GROUP BY user_id, tx_type
  `;

  // 3. 构建用户统计 Map
  const userStatsMap = new Map<
    string,
    { totalDeposited: bigint; totalWithdrawn: bigint }
  >();

  for (const stat of aggregatedStats) {
    const existing = userStatsMap.get(stat.user_id) || {
      totalDeposited: BigInt(0),
      totalWithdrawn: BigInt(0),
    };

    // 确保转换为 BigInt（Prisma $queryRaw 返回的可能不是真正的 BigInt）
    const amount = BigInt(String(stat.total_amount || 0));

    if (stat.tx_type === WalletTransactionType.DEPOSIT) {
      existing.totalDeposited = amount;
    } else if (stat.tx_type === WalletTransactionType.WITHDRAW) {
      existing.totalWithdrawn = amount;
    }

    userStatsMap.set(stat.user_id, existing);
  }

  console.log(`✅ 统计完成，共 ${userStatsMap.size} 个用户有交易记录\n`);

  // 4. 遍历用户，对比并更新
  let updatedCount = 0;
  let skippedCount = 0;
  let noRecordsCount = 0;

  for (let i = 0; i < users.length; i++) {
    const user = users[i];
    const stats = userStatsMap.get(user.id);

    // 如果用户没有交易记录，检查是否需要重置为 0
    if (!stats) {
      if (
        user.walletTotalDeposited !== '0' ||
        user.walletTotalWithdrawn !== '0'
      ) {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            walletTotalDeposited: '0',
            walletTotalWithdrawn: '0',
          },
        });
        updatedCount++;
        console.log(
          `🔄 用户 ${user.publicKey.slice(0, 8)}...: 重置为 0 (无交易记录)`,
        );
      } else {
        noRecordsCount++;
      }
      continue;
    }

    const newTotalDeposited = stats.totalDeposited.toString();
    const newTotalWithdrawn = stats.totalWithdrawn.toString();

    // 检查是否需要更新
    const needsUpdate =
      user.walletTotalDeposited !== newTotalDeposited ||
      user.walletTotalWithdrawn !== newTotalWithdrawn;

    if (needsUpdate) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          walletTotalDeposited: newTotalDeposited,
          walletTotalWithdrawn: newTotalWithdrawn,
        },
      });
      updatedCount++;

      // 格式化输出（转换为 SOL 便于阅读）
      const LAMPORTS_PER_SOL = 1000000000n;
      const oldDepositSol = (
        BigInt(user.walletTotalDeposited || '0') / LAMPORTS_PER_SOL
      ).toString();
      const newDepositSol = (
        BigInt(String(stats.totalDeposited)) / LAMPORTS_PER_SOL
      ).toString();
      const oldWithdrawSol = (
        BigInt(user.walletTotalWithdrawn || '0') / LAMPORTS_PER_SOL
      ).toString();
      const newWithdrawSol = (
        BigInt(String(stats.totalWithdrawn)) / LAMPORTS_PER_SOL
      ).toString();

      console.log(
        `✅ [${i + 1}/${users.length}] ${user.publicKey.slice(0, 8)}...: ` +
          `充值 ${oldDepositSol} -> ${newDepositSol} SOL, ` +
          `提现 ${oldWithdrawSol} -> ${newWithdrawSol} SOL`,
      );
    } else {
      skippedCount++;
    }

    // 每处理 100 个用户输出一次进度
    if ((i + 1) % 100 === 0) {
      console.log(`⏳ 已处理 ${i + 1}/${users.length} 个用户...`);
    }
  }

  // 5. 输出结果汇总
  console.log('\n========================================');
  console.log('📋 修复结果汇总');
  console.log('========================================');
  console.log(`总用户数量: ${users.length}`);
  console.log(`有交易记录的用户: ${userStatsMap.size}`);
  console.log(`✅ 已更新: ${updatedCount}`);
  console.log(`⏭️  跳过 (值相同): ${skippedCount}`);
  console.log(`ℹ️  无交易记录: ${noRecordsCount}`);
  console.log('========================================\n');

  console.log('🎉 脚本执行完成!');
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
