/**
 * 回填 Agent 排行榜统计数据脚本
 *
 * 功能：计算并更新所有 Agent 的 combatCount, transactionCount, winCount 字段
 * - combatCount: Agent 参与的已结算轮次数
 * - transactionCount: Agent 的交易数 (BUY + SELL)
 * - winCount: Agent 胜利的轮次数 (PNL > 0)
 *
 * 用法：npx ts-node scripts/backfill-agent-leaderboard-stats.ts
 */

import { PrismaClient } from '@prisma/client';
import BigNumber from 'bignumber.js';
import * as dotenv from 'dotenv';

// 加载环境变量
dotenv.config();

const prisma = new PrismaClient();

async function main() {
  console.log('🚀 回填 Agent 排行榜统计数据脚本启动\n');

  // 1. 获取所有 Agent 及其关联的 User.turnkeyAddress
  console.log('📊 查询所有 Agent...');
  const agents = await prisma.agent.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      name: true,
      combatCount: true,
      transactionCount: true,
      winCount: true,
      user: {
        select: {
          turnkeyAddress: true,
        },
      },
    },
  });

  console.log(`✅ 找到 ${agents.length} 个 Agent\n`);

  if (agents.length === 0) {
    console.log('ℹ️  没有需要处理的 Agent');
    return;
  }

  let updatedCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < agents.length; i++) {
    const agent = agents[i];
    const userAddress = agent.user?.turnkeyAddress;

    // 如果没有关联的 userAddress，跳过
    if (!userAddress) {
      console.log(
        `⚠️  [${i + 1}/${agents.length}] ${agent.name}: 没有关联的 userAddress，跳过`,
      );
      skippedCount++;
      continue;
    }

    // 2. 计算 combatCount: 参与的已结算轮次数 (通过 userAddress 查询)
    const combatCount = await prisma.trenchParticipant.count({
      where: {
        userAddress,
        isPrizeSettled: true,
        trench: {
          status: 'ENDED',
        },
      },
    });

    // 3. 计算 transactionCount: DEPOSIT + WITHDRAW + BUY + SELL 交易数 (通过 userAddress 查询)
    const transactionCount = await prisma.transaction.count({
      where: {
        userAddress,
        txType: { in: ['DEPOSIT', 'WITHDRAW', 'BUY', 'SELL'] },
      },
    });

    // 4. 计算 winCount: PNL > 0 的已结算轮次数 (通过 userAddress 查询)
    const winningParticipants = await prisma.trenchParticipant.findMany({
      where: {
        userAddress,
        isPrizeSettled: true,
        trench: {
          status: 'ENDED',
        },
      },
      select: {
        pnlUsdc: true,
      },
    });

    const winCount = winningParticipants.filter((p) => {
      const pnl = new BigNumber(p.pnlUsdc || '0');
      return pnl.isGreaterThan(0);
    }).length;

    // 5. 检查是否需要更新
    const needsUpdate =
      agent.combatCount !== combatCount ||
      agent.transactionCount !== transactionCount ||
      agent.winCount !== winCount;

    if (needsUpdate) {
      await prisma.agent.update({
        where: { id: agent.id },
        data: {
          combatCount,
          transactionCount,
          winCount,
        },
      });
      updatedCount++;

      console.log(
        `✅ [${i + 1}/${agents.length}] ${agent.name}: combat=${combatCount}, tx=${transactionCount}, win=${winCount}`,
      );
    } else {
      skippedCount++;
    }

    // 每处理 50 个输出一次进度
    if ((i + 1) % 50 === 0) {
      console.log(`⏳ 已处理 ${i + 1}/${agents.length} 个 Agent...`);
    }
  }

  // 6. 输出结果汇总
  console.log('\n========================================');
  console.log('📋 回填结果汇总');
  console.log('========================================');
  console.log(`总 Agent 数量: ${agents.length}`);
  console.log(`✅ 已更新: ${updatedCount}`);
  console.log(`⏭️  跳过 (值相同): ${skippedCount}`);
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
