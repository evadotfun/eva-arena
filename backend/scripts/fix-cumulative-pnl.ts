/**
 * 修复累计 PNL 脚本
 *
 * 功能：
 * 1. 重新计算所有已结算 TrenchParticipant 的 cumulativePnlUsdc 值
 * 2. 更新关联 Agent 的 totalPnl 字段
 *
 * 逻辑：按用户地址分组，按时间顺序累加每条记录的 pnlUsdc
 *
 * 用法：npx ts-node scripts/fix-cumulative-pnl.ts
 */

import { PrismaClient } from '@prisma/client';
import BigNumber from 'bignumber.js';
import * as dotenv from 'dotenv';

// 加载环境变量
dotenv.config();

const prisma = new PrismaClient();

// 1 USDC = 10^6 atomic units
const UNITS_PER_USDC = 1e6;

async function main() {
  console.log('🚀 修复累计 PNL 脚本启动\n');

  // 1. 获取所有已结算的参与者记录，按用户地址和创建时间排序
  console.log('📊 查询所有已结算的 TrenchParticipant 记录...');
  const participants = await prisma.trenchParticipant.findMany({
    where: {
      isPrizeSettled: true,
    },
    orderBy: [
      { userAddress: 'asc' },
      { id: 'asc' }, // 按 id 排序保证顺序一致
    ],
    select: {
      id: true,
      userAddress: true,
      pnlUsdc: true,
      cumulativePnlUsdc: true,
    },
  });

  console.log(`✅ 找到 ${participants.length} 条已结算记录\n`);

  if (participants.length === 0) {
    console.log('ℹ️  没有需要处理的记录');
    return;
  }

  // 2. 按用户地址分组
  const userParticipantsMap = new Map<
    string,
    Array<{
      id: number;
      userAddress: string;
      pnlUsdc: string;
      cumulativePnlUsdc: string;
    }>
  >();

  for (const p of participants) {
    const list = userParticipantsMap.get(p.userAddress) || [];
    list.push({
      id: p.id,
      userAddress: p.userAddress,
      pnlUsdc: p.pnlUsdc,
      cumulativePnlUsdc: p.cumulativePnlUsdc,
    });
    userParticipantsMap.set(p.userAddress, list);
  }

  // 确保每个用户的记录按 id 升序排列（从第一条开始累加）
  for (const [userAddress, list] of userParticipantsMap) {
    list.sort((a, b) => a.id - b.id);
    userParticipantsMap.set(userAddress, list);
  }

  console.log(`👥 共 ${userParticipantsMap.size} 个用户需要处理\n`);

  // 2.5 预先查询 userAddress -> agentId 映射
  console.log('🔗 查询 userAddress -> Agent 映射...');
  const userAddresses = Array.from(userParticipantsMap.keys());
  const usersWithAgents = await prisma.user.findMany({
    where: {
      turnkeyAddress: { in: userAddresses },
    },
    select: {
      turnkeyAddress: true,
      agents: {
        where: { deletedAt: null },
        select: { id: true },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
  });

  const userAddressToAgentId = new Map<string, string>();
  for (const user of usersWithAgents) {
    if (user.turnkeyAddress && user.agents.length > 0) {
      userAddressToAgentId.set(user.turnkeyAddress, user.agents[0].id);
    }
  }
  console.log(`✅ 找到 ${userAddressToAgentId.size} 个用户有关联的 Agent\n`);

  // 3. 遍历每个用户，计算累计 PNL
  let updatedCount = 0;
  let skippedCount = 0;
  let userCount = 0;

  // 用于收集每个 Agent 的最终累计 PNL (lamports)
  const agentFinalPnlMap = new Map<string, BigNumber>();

  for (const [userAddress, userParticipants] of userParticipantsMap) {
    userCount++;
    let cumulativePnl = new BigNumber(0);

    for (const p of userParticipants) {
      cumulativePnl = cumulativePnl.plus(p.pnlUsdc || '0');
      const newCumulativePnlUsdc = cumulativePnl.toFixed(0);

      // 只有值不同时才更新
      if (p.cumulativePnlUsdc !== newCumulativePnlUsdc) {
        await prisma.trenchParticipant.update({
          where: { id: p.id },
          data: { cumulativePnlUsdc: newCumulativePnlUsdc },
        });
        updatedCount++;
      } else {
        skippedCount++;
      }
    }

    // 记录该用户关联 Agent 的最终累计 PNL
    const agentId = userAddressToAgentId.get(userAddress);
    if (agentId) {
      agentFinalPnlMap.set(agentId, cumulativePnl);
    }

    // 每处理 100 个用户输出一次进度
    if (userCount % 100 === 0) {
      console.log(
        `⏳ 已处理 ${userCount}/${userParticipantsMap.size} 个用户...`,
      );
    }
  }

  // 4. 更新 Agent 的 totalPnl
  console.log(`\n📊 更新 ${agentFinalPnlMap.size} 个 Agent 的 totalPnl...`);

  let agentUpdatedCount = 0;
  let agentSkippedCount = 0;

  for (const [agentId, cumulativePnlAtomic] of agentFinalPnlMap) {
    // 从 atomic units 转换为 USDC
    const totalPnlUsdc = cumulativePnlAtomic.dividedBy(UNITS_PER_USDC);

    // 获取当前 Agent 的 totalPnl
    const agent = await prisma.agent.findUnique({
      where: { id: agentId },
      select: { totalPnl: true, name: true },
    });

    if (!agent) {
      console.log(`⚠️  Agent ${agentId} 不存在，跳过`);
      continue;
    }

    const currentTotalPnl = new BigNumber(agent.totalPnl.toString());

    // 只有值不同时才更新（精度到小数点后 10 位）
    if (!currentTotalPnl.isEqualTo(totalPnlUsdc.decimalPlaces(10))) {
      await prisma.agent.update({
        where: { id: agentId },
        data: { totalPnl: totalPnlUsdc.toNumber() },
      });
      agentUpdatedCount++;
      console.log(
        `  ✅ ${agent.name}: ${currentTotalPnl.toFixed(6)} -> ${totalPnlUsdc.toFixed(6)} USDC`,
      );
    } else {
      agentSkippedCount++;
    }
  }

  // 5. 输出结果汇总
  console.log('\n========================================');
  console.log('📋 修复结果汇总');
  console.log('========================================');
  console.log(`总用户数量: ${userParticipantsMap.size}`);
  console.log(`总记录数量: ${participants.length}`);
  console.log(`✅ TrenchParticipant 已更新: ${updatedCount}`);
  console.log(`⏭️  TrenchParticipant 跳过 (值相同): ${skippedCount}`);
  console.log('----------------------------------------');
  console.log(`总 Agent 数量: ${agentFinalPnlMap.size}`);
  console.log(`✅ Agent totalPnl 已更新: ${agentUpdatedCount}`);
  console.log(`⏭️  Agent totalPnl 跳过 (值相同): ${agentSkippedCount}`);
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
