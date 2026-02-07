/**
 * EVA Agent LLM 评估脚本
 *
 * 使用 deepeval-ts 创建评估数据集并推送到 Confident AI
 *
 * 用法:
 *   npx ts-node scripts/run-evaluation.ts --action push --alias eva-agent-dataset --limit 100
 *   npx ts-node scripts/run-evaluation.ts --action evaluate --collection my-collection
 *
 * 环境变量:
 *   CONFIDENT_API_KEY - Confident AI API Key
 *   DATABASE_URL - 数据库连接字符串
 */

import { PrismaClient } from '@prisma/client';
// @ts-expect-error - deepeval-ts module resolution requires node16/bundler
import { evaluate, EvaluationDataset, Golden, LLMTestCase } from 'deepeval-ts';

// 解析命令行参数
const args = process.argv.slice(2);
const getArg = (name: string): string | undefined => {
  const index = args.indexOf(`--${name}`);
  return index !== -1 ? args[index + 1] : undefined;
};

const action = getArg('action') || 'push'; // push | pull | evaluate
const alias = getArg('alias') || 'eva-agent-dataset';
const limit = parseInt(getArg('limit') || '100', 10);
const agentId = getArg('agent-id');
const phase = getArg('phase') as 'bidding' | 'trading' | undefined;
const metricCollection = getArg('collection') || 'eva-agent-metrics';

const prisma = new PrismaClient();

/**
 * 从 ThinkReason 表创建 Goldens
 */
async function createGoldensFromThinkReasons(): Promise<Golden[]> {
  console.log(`\n📊 从 ThinkReason 表加载数据 (limit=${limit})`);

  const where: any = {
    rawResponse: { not: null },
  };

  if (agentId) {
    where.userAddress = agentId;
    console.log(`  过滤 Agent: ${agentId}`);
  }

  if (phase) {
    where.phase = phase;
    console.log(`  过滤阶段: ${phase}`);
  }

  const thinkReasons = await prisma.thinkReason.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      userAddress: true,
      trenchId: true,
      phase: true,
      prompt: true,
      rawResponse: true,
      content: true,
      action: true,
      promptTokens: true,
      completionTokens: true,
      totalTokens: true,
      estimatedCost: true,
      createdAt: true,
    },
  });

  console.log(`  找到 ${thinkReasons.length} 条记录`);

  const goldens: Golden[] = thinkReasons.map((tr) => {
    return new Golden({
      input: tr.prompt || '',
      context: [
        `Phase: ${tr.phase}`,
        `Action: ${tr.action}`,
        `ThinkReason ID: ${tr.id}`,
      ],
      additionalMetadata: {
        thinkReasonId: tr.id,
        userAddress: tr.userAddress,
        trenchId: tr.trenchId?.toString(),
        phase: tr.phase,
        action: tr.action,
        tokenUsage: {
          promptTokens: tr.promptTokens,
          completionTokens: tr.completionTokens,
          totalTokens: tr.totalTokens,
        },
        estimatedCost: tr.estimatedCost,
        createdAt: tr.createdAt?.toISOString(),
      },
    });
  });

  return goldens;
}

/**
 * 推送数据集到 Confident AI
 */
async function pushDataset(): Promise<void> {
  console.log('\n🚀 推送数据集到 Confident AI');
  console.log(`  Alias: ${alias}`);

  const goldens = await createGoldensFromThinkReasons();

  if (goldens.length === 0) {
    console.log('❌ 没有数据可推送');
    return;
  }

  const dataset = new EvaluationDataset({ goldens });

  console.log(`\n📤 正在推送 ${goldens.length} 条记录...`);
  await dataset.push({ alias });

  console.log(`\n✅ 数据集已成功推送到 Confident AI`);
  console.log(`   访问 https://app.confident-ai.com 查看数据集`);
}

/**
 * 从 Confident AI 拉取数据集
 */
async function pullDataset(): Promise<void> {
  console.log('\n📥 从 Confident AI 拉取数据集');
  console.log(`  Alias: ${alias}`);

  const dataset = new EvaluationDataset();
  await dataset.pull({ alias });

  console.log(`\n✅ 数据集拉取成功`);
  console.log(`   Goldens 数量: ${dataset.goldens?.length || 0}`);

  if (dataset.goldens && dataset.goldens.length > 0) {
    console.log('\n📋 前 3 条记录预览:');
    dataset.goldens.slice(0, 3).forEach((golden, i) => {
      console.log(`\n--- Golden ${i + 1} ---`);
      console.log(`Input (前 200 字符): ${golden.input.substring(0, 200)}...`);
      console.log(`Context: ${JSON.stringify(golden.context)}`);
    });
  }
}

/**
 * 运行评估
 */
async function runEvaluation(): Promise<void> {
  console.log('\n🔍 运行 LLM 评估');
  console.log(`  Metric Collection: ${metricCollection}`);

  // 从数据库创建 test cases
  const thinkReasons = await prisma.thinkReason.findMany({
    where: {
      rawResponse: { not: null },
      ...(agentId && { userAddress: agentId }),
      ...(phase && { phase }),
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      prompt: true,
      rawResponse: true,
      phase: true,
      action: true,
    },
  });

  console.log(`  加载了 ${thinkReasons.length} 条测试用例`);

  if (thinkReasons.length === 0) {
    console.log('❌ 没有测试用例可评估');
    return;
  }

  const testCases: LLMTestCase[] = thinkReasons.map((tr) => {
    return new LLMTestCase({
      input: tr.prompt || '',
      actualOutput: tr.rawResponse || '',
      context: [`Phase: ${tr.phase}`, `Expected action type: ${tr.action}`],
    });
  });

  console.log(`\n⏳ 正在运行评估...`);

  try {
    const results = await evaluate({
      llmTestCases: testCases,
      metricCollection,
    });

    // 输出结果
    console.log('\n' + '='.repeat(60));
    console.log('📊 评估结果');
    console.log('='.repeat(60));

    // 远程评估是异步的，结果可能不会立即返回
    // 检查是否有本地结果
    if (results && results.testResults && results.testResults.length > 0) {
      const passedCount = results.testResults.filter(
        (r: any) => r.success,
      ).length;
      const totalCount = testCases.length;
      const passRate = totalCount > 0 ? (passedCount / totalCount) * 100 : 0;

      console.log(`\n总计: ${totalCount} 个测试用例`);
      console.log(`通过: ${passedCount}`);
      console.log(`失败: ${totalCount - passedCount}`);
      console.log(`通过率: ${passRate.toFixed(1)}%`);

      // 按 metric 统计
      const metricScores: Record<string, number[]> = {};

      for (const testResult of results.testResults) {
        if ((testResult as any).metricsData) {
          for (const metricData of (testResult as any).metricsData) {
            if (!metricScores[metricData.name]) {
              metricScores[metricData.name] = [];
            }
            metricScores[metricData.name].push(metricData.score || 0);
          }
        }
      }

      if (Object.keys(metricScores).length > 0) {
        console.log('\n📈 各指标平均分:');
        for (const [name, scores] of Object.entries(metricScores)) {
          const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
          const min = Math.min(...scores);
          const max = Math.max(...scores);
          console.log(
            `  ${name}: avg=${avg.toFixed(3)}, min=${min.toFixed(3)}, max=${max.toFixed(3)}`,
          );
        }
      }
    } else {
      // 远程评估 - 结果将在平台上显示
      console.log(`\n📤 已发送 ${testCases.length} 个测试用例到 Confident AI`);
      console.log('   评估正在后台运行，结果将在平台上显示');
    }

    console.log(
      `\n✅ 评估完成！访问 https://app.confident-ai.com 查看详细报告`,
    );
  } catch (error) {
    console.error(`\n❌ 评估失败: ${error}`);
    console.log(
      '\n💡 提示: 请确保已在 Confident AI 平台创建了 Metric Collection',
    );
    console.log('   1. 访问 https://app.confident-ai.com');
    console.log('   2. 进入 Project > Metrics > Collections');
    console.log(`   3. 创建名为 "${metricCollection}" 的 Collection`);
  }
}

/**
 * 显示帮助信息
 */
function showHelp(): void {
  console.log(`
EVA Agent LLM 评估脚本

用法:
  npx ts-node scripts/run-evaluation.ts [options]

选项:
  --action <action>     操作类型: push | pull | evaluate (默认: push)
  --alias <alias>       数据集别名 (默认: eva-agent-dataset)
  --limit <number>      记录数量限制 (默认: 100)
  --agent-id <id>       按 Agent ID 过滤
  --phase <phase>       按阶段过滤: bidding | trading
  --collection <name>   Metric Collection 名称 (默认: eva-agent-metrics)
  --help                显示帮助信息

示例:
  # 推送最近 100 条记录到 Confident AI
  npx ts-node scripts/run-evaluation.ts --action push --alias my-dataset --limit 100

  # 拉取数据集
  npx ts-node scripts/run-evaluation.ts --action pull --alias my-dataset

  # 运行评估
  npx ts-node scripts/run-evaluation.ts --action evaluate --collection my-collection --limit 50

环境变量:
  CONFIDENT_API_KEY    Confident AI API Key
  DATABASE_URL         数据库连接字符串
`);
}

/**
 * 主函数
 */
async function main(): Promise<void> {
  console.log('='.repeat(60));
  console.log('🤖 EVA Agent LLM 评估工具');
  console.log('='.repeat(60));

  // 检查帮助
  if (args.includes('--help') || args.includes('-h')) {
    showHelp();
    return;
  }

  // 检查环境变量
  if (!process.env.CONFIDENT_API_KEY) {
    console.error('\n❌ 错误: 未设置 CONFIDENT_API_KEY 环境变量');
    console.log('   请在 .env 文件中添加: CONFIDENT_API_KEY="your-api-key"');
    process.exit(1);
  }

  if (!process.env.DATABASE_URL) {
    console.error('\n❌ 错误: 未设置 DATABASE_URL 环境变量');
    process.exit(1);
  }

  console.log(`\n📌 操作: ${action}`);

  try {
    switch (action) {
      case 'push':
        await pushDataset();
        break;
      case 'pull':
        await pullDataset();
        break;
      case 'evaluate':
        await runEvaluation();
        break;
      default:
        console.error(`\n❌ 未知操作: ${action}`);
        showHelp();
        process.exit(1);
    }
  } catch (error) {
    console.error(`\n❌ 执行失败: ${error}`);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

// 执行主函数
main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
