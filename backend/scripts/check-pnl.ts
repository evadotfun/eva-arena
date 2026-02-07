/**
 * PNL 一致性检查脚本
 *
 * 功能：查询 trenchParticipant 表中的数据，验证 pnlUsdc 是否与计算值一致
 *
 * PNL 计算公式：
 * pnlUsdc = totalWithdrawnUsdc + totalSellUsdc + prizeAmount - depositedUsdc - totalBuyUsdc
 *
 * 用法：npx ts-node scripts/check-pnl.ts
 *
 * 可选参数：
 *   --fix    自动修复不一致的 PNL 值
 *   --trench-id=<id>  仅检查指定 trench ID
 */

import { PrismaClient } from '@prisma/client';
import BigNumber from 'bignumber.js';

const prisma = new PrismaClient();

interface PnlCheckResult {
  participantId: number;
  trenchId: number;
  userAddress: string;
  storedPnl: string;
  calculatedPnl: string;
  difference: string;
  isMatch: boolean;
  // 用于调试的详细数据
  depositedUsdc: string;
  totalWithdrawnUsdc: string;
  totalBuyUsdc: string;
  totalSellUsdc: string;
  prizeAmount: string;
}

/**
 * 计算 PNL
 * 公式：pnlUsdc = totalWithdrawnUsdc + totalSellUsdc + prizeAmount - depositedUsdc - totalBuyUsdc
 */
function calculatePnl(participant: {
  depositedUsdc: string;
  totalWithdrawnUsdc: string;
  totalBuyUsdc: string;
  totalSellUsdc: string;
  prizeAmount: string;
}): string {
  const totalWithdrawnUsdc = new BigNumber(
    participant.totalWithdrawnUsdc || '0',
  );
  const totalSellUsdc = new BigNumber(participant.totalSellUsdc || '0');
  const prizeAmount = new BigNumber(participant.prizeAmount || '0');
  const depositedUsdc = new BigNumber(participant.depositedUsdc || '0');
  const totalBuyUsdc = new BigNumber(participant.totalBuyUsdc || '0');

  const pnlUsdc = totalWithdrawnUsdc
    .plus(totalSellUsdc)
    .plus(prizeAmount)
    .minus(depositedUsdc)
    .minus(totalBuyUsdc);

  return pnlUsdc.toFixed(0);
}

async function main() {
  const args = process.argv.slice(2);
  const shouldFix = args.includes('--fix');
  const trenchIdArg = args.find((arg) => arg.startsWith('--trench-id='));
  const specificTrenchId = trenchIdArg
    ? parseInt(trenchIdArg.split('=')[1], 10)
    : null;

  console.log('🔍 PNL 一致性检查脚本启动\n');

  if (shouldFix) {
    console.log('⚠️  修复模式已启用，将自动修复不一致的 PNL 值\n');
  }

  if (specificTrenchId !== null) {
    console.log(`📌 仅检查 Trench ID: ${specificTrenchId}\n`);
  }

  // 1. 查询所有 trenchParticipant 数据 (trenchId > 875)
  const whereClause =
    specificTrenchId !== null
      ? { trenchId: specificTrenchId }
      : { trenchId: { gt: 155 } };

  const participants = await prisma.trenchParticipant.findMany({
    where: whereClause,
    orderBy: [{ trenchId: 'asc' }, { id: 'asc' }],
    include: {
      trench: {
        select: {
          trenchId: true,
          isPrizeSettled: true,
        },
      },
    },
  });

  console.log(`📊 找到 ${participants.length} 条参与记录\n`);

  if (participants.length === 0) {
    console.log('✅ 没有需要检查的数据');
    return;
  }

  // 2. 检查每条记录的 PNL
  const results: PnlCheckResult[] = [];
  const mismatches: PnlCheckResult[] = [];

  for (const p of participants) {
    const calculatedPnl = calculatePnl({
      depositedUsdc: p.depositedUsdc,
      totalWithdrawnUsdc: p.totalWithdrawnUsdc,
      totalBuyUsdc: p.totalBuyUsdc,
      totalSellUsdc: p.totalSellUsdc,
      prizeAmount: p.prizeAmount,
    });

    const storedPnl = p.pnlUsdc || '0';
    const difference = new BigNumber(calculatedPnl).minus(storedPnl).toFixed(0);
    const isMatch = difference === '0';

    const result: PnlCheckResult = {
      participantId: p.id,
      trenchId: p.trenchId,
      userAddress: p.userAddress,
      storedPnl,
      calculatedPnl,
      difference,
      isMatch,
      depositedUsdc: p.depositedUsdc,
      totalWithdrawnUsdc: p.totalWithdrawnUsdc,
      totalBuyUsdc: p.totalBuyUsdc,
      totalSellUsdc: p.totalSellUsdc,
      prizeAmount: p.prizeAmount,
    };

    results.push(result);

    if (!isMatch) {
      mismatches.push(result);
    }
  }

  // 3. 输出结果
  const matchCount = results.length - mismatches.length;
  const mismatchCount = mismatches.length;

  console.log('========================================');
  console.log('📋 检查结果汇总');
  console.log('========================================');
  console.log(`总记录数: ${results.length}`);
  console.log(`✅ 一致: ${matchCount}`);
  console.log(`❌ 不一致: ${mismatchCount}`);
  console.log('========================================\n');

  if (mismatchCount === 0) {
    console.log('🎉 所有 PNL 值都正确!\n');
    return;
  }

  // 4. 输出不一致的详情
  console.log('⚠️  不一致记录详情:\n');
  console.log(
    '| Participant ID | Trench ID | User Address (前8位) | 存储值 | 计算值 | 差异 |',
  );
  console.log(
    '|----------------|-----------|----------------------|--------|--------|------|',
  );

  for (const m of mismatches) {
    const shortAddr = m.userAddress.substring(0, 8) + '...';
    const storedUsdc = new BigNumber(m.storedPnl).dividedBy(1e6).toFixed(4);
    const calcUsdc = new BigNumber(m.calculatedPnl).dividedBy(1e6).toFixed(4);
    const diffUsdc = new BigNumber(m.difference).dividedBy(1e6).toFixed(4);

    console.log(
      `| ${m.participantId.toString().padEnd(14)} | ${m.trenchId.toString().padEnd(9)} | ${shortAddr.padEnd(20)} | ${storedUsdc.padStart(6)} | ${calcUsdc.padStart(6)} | ${diffUsdc.padStart(4)} |`,
    );
  }

  // 5. 输出详细调试信息
  console.log('\n📝 不一致记录详细数据:\n');
  for (const m of mismatches) {
    console.log(`Participant #${m.participantId} (Trench ${m.trenchId}):`);
    console.log(`  用户地址: ${m.userAddress}`);
    console.log(
      `  depositedUsdc:      ${m.depositedUsdc} (${formatUsdc(m.depositedUsdc)} USDC)`,
    );
    console.log(
      `  totalWithdrawnUsdc: ${m.totalWithdrawnUsdc} (${formatUsdc(m.totalWithdrawnUsdc)} USDC)`,
    );
    console.log(
      `  totalBuyUsdc:       ${m.totalBuyUsdc} (${formatUsdc(m.totalBuyUsdc)} USDC)`,
    );
    console.log(
      `  totalSellUsdc:      ${m.totalSellUsdc} (${formatUsdc(m.totalSellUsdc)} USDC)`,
    );
    console.log(
      `  prizeAmount:        ${m.prizeAmount} (${formatUsdc(m.prizeAmount)} USDC)`,
    );
    console.log(`  ---`);
    console.log(
      `  存储 pnlUsdc:  ${m.storedPnl} (${formatUsdc(m.storedPnl)} USDC)`,
    );
    console.log(
      `  计算 pnlUsdc:  ${m.calculatedPnl} (${formatUsdc(m.calculatedPnl)} USDC)`,
    );
    console.log(
      `  差异:          ${m.difference} (${formatUsdc(m.difference)} USDC)`,
    );
    console.log('');
  }

  // 6. 修复不一致的数据
  if (shouldFix) {
    console.log('🔧 开始修复不一致的 PNL 值...\n');

    let fixedCount = 0;
    let failedCount = 0;

    for (const m of mismatches) {
      try {
        await prisma.trenchParticipant.update({
          where: { id: m.participantId },
          data: { pnlUsdc: m.calculatedPnl },
        });
        console.log(
          `✅ Participant #${m.participantId}: ${m.storedPnl} -> ${m.calculatedPnl}`,
        );
        fixedCount++;
      } catch (error: any) {
        console.error(
          `❌ Participant #${m.participantId} 修复失败: ${error.message}`,
        );
        failedCount++;
      }
    }

    console.log('\n========================================');
    console.log('📋 修复结果汇总');
    console.log('========================================');
    console.log(`✅ 成功修复: ${fixedCount}`);
    console.log(`❌ 修复失败: ${failedCount}`);
    console.log('========================================\n');
  } else {
    console.log('💡 提示: 使用 --fix 参数可自动修复不一致的 PNL 值');
    console.log('   例如: npx ts-node scripts/check-pnl.ts --fix\n');
  }

  console.log('🏁 脚本执行完成!');
}

function formatUsdc(atomicUnits: string): string {
  return new BigNumber(atomicUnits).dividedBy(1e6).toFixed(6);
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
