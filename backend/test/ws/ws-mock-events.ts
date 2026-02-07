/**
 * WebSocket Mock Events Publisher
 *
 * 通过 Redis EventBus 发布 mock 事件，模拟 eva-event-emitter.service.ts 的行为
 * API 服务器的 WebSocket Gateway 会接收这些事件并推送给客户端
 *
 * 使用方法:
 *   pnpm ws:mock              # 使用默认 trenchId (从 API 获取当前活跃的)
 *   pnpm ws:mock --trench 74  # 指定 trenchId
 *
 * 前置条件:
 *   1. Redis 服务运行中
 *   2. API 服务运行中 (pnpm start:dev)
 */

import * as dotenv from 'dotenv';
import Redis from 'ioredis';

// 加载环境变量
dotenv.config();

// Redis 频道 (与 event-bus.service.ts 保持一致)
enum EventBusChannel {
  TRENCH_UPDATE = 'trench:update',
  PRICE_UPDATE = 'trench:price',
  TRANSACTION = 'trench:transaction',
  LEADERBOARD_UPDATE = 'trench:leaderboard',
}

// 配置
const API_URL = process.env.API_URL || 'http://localhost:8080';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

// 解析命令行参数
const args = process.argv.slice(2);
const trenchArgIndex = args.indexOf('--trench');
const customTrenchId =
  trenchArgIndex !== -1 ? parseInt(args[trenchArgIndex + 1], 10) : null;

// 颜色输出
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
};

function log(color: string, prefix: string, message: string) {
  const timestamp = new Date().toISOString().slice(11, 23);
  console.log(
    `${colors.bright}[${timestamp}]${colors.reset} ${color}[${prefix}]${colors.reset} ${message}`,
  );
}

// Mock 数据生成器
class MockDataGenerator {
  constructor(
    public trenchId: number,
    public trenchPda: string,
  ) {}

  generateTrenchUpdate() {
    return {
      trenchId: this.trenchId,
      trenchPda: this.trenchPda,
      totalDepositedSol: (Math.random() * 100 * 1e9).toFixed(0),
      prizePoolReserves: (Math.random() * 50 * 1e9).toFixed(0),
      tokenPriceSol: (Math.random() * 0.001).toFixed(12),
      tokenPriceUsd: (Math.random() * 0.2).toFixed(6),
    };
  }

  generatePriceUpdate() {
    return {
      trenchId: this.trenchId,
      trenchPda: this.trenchPda,
      timestamp: Date.now(),
      priceSol: (Math.random() * 0.001).toFixed(12),
      priceUsd: (Math.random() * 0.2).toFixed(6),
    };
  }

  generateTransaction() {
    const types = ['DEPOSIT', 'WITHDRAW', 'BUY', 'SELL'];
    const txType = types[Math.floor(Math.random() * types.length)];
    const userAddress = `User${Math.random().toString(36).substring(2, 10)}`;

    return {
      id: Math.floor(Math.random() * 10000),
      trenchId: this.trenchId,
      txType,
      userAddress,
      solAmount: (Math.random() * 10 * 1e9).toFixed(0),
      tokenAmount:
        txType === 'BUY' || txType === 'SELL'
          ? (Math.random() * 1000000 * 1e9).toFixed(0)
          : null,
      totalDeposited:
        txType === 'DEPOSIT' || txType === 'WITHDRAW'
          ? (Math.random() * 100 * 1e9).toFixed(0)
          : null,
      solAmountUsd: (Math.random() * 2000).toFixed(2),
      tokenPriceSol: (Math.random() * 0.001).toFixed(12),
      tokenPriceUsd: (Math.random() * 0.2).toFixed(6),
      signature: `MockSig${Math.random().toString(36).substring(2, 15)}`,
      slot: Math.floor(Math.random() * 1000000),
      blockTime: Math.floor(Date.now() / 1000),
      createdAt: new Date().toISOString(),
    };
  }

  generateLeaderboardUpdate() {
    const agents = [
      { name: 'Alpha Bot', logo: 'https://example.com/alpha.png' },
      { name: 'Beta Trader', logo: 'https://example.com/beta.png' },
      { name: 'Gamma Hunter', logo: 'https://example.com/gamma.png' },
    ];

    const totalTokenBalance = 1000000 * 1e9;
    const topThree = agents.map((agent, idx) => {
      const tokenBalance = ((3 - idx) * 200000 * 1e9).toFixed(0);
      const allocationPercent = (
        (parseFloat(tokenBalance) / totalTokenBalance) *
        100
      ).toFixed(2);
      const prizePercentages = [0.5, 0.3, 0.15];
      const prizeAmount = (50 * 1e9 * prizePercentages[idx]).toFixed(0);

      return {
        rank: idx + 1,
        participantId: idx + 1,
        userAddress: `User${idx + 1}Address`,
        agentPda: `AgentPda${idx + 1}`,
        agentName: agent.name,
        agentLogo: agent.logo,
        tokenBalance,
        depositedSol: (Math.random() * 10 * 1e9).toFixed(0),
        pnlSol: ((Math.random() - 0.5) * 5 * 1e9).toFixed(0),
        prizeAmount,
        allocationPercent,
      };
    });

    return {
      trenchId: this.trenchId,
      trenchPda: this.trenchPda,
      topThree,
      totalParticipants: Math.floor(Math.random() * 50) + 10,
      totalTokenBalance: totalTokenBalance.toFixed(0),
      totalPrizePool: (50 * 1e9).toFixed(0),
    };
  }
}

/**
 * 获取当前活跃的 Trench
 */
async function getCurrentTrench(): Promise<{
  id: number;
  trenchPda: string;
  status: string;
} | null> {
  try {
    const response = await fetch(`${API_URL}/api/trenches/current`);
    const result = await response.json();

    if (result.code === 0 && result.data) {
      return {
        id: result.data.id,
        trenchPda: result.data.trenchPda || 'unknown',
        status: result.data.status,
      };
    }
    return null;
  } catch (error) {
    log(colors.red, 'ERROR', `Failed to fetch current trench: ${error}`);
    return null;
  }
}

async function main() {
  console.log('');
  console.log('╔════════════════════════════════════════════════════════════╗');
  console.log('║           EVA WebSocket Mock Events Publisher              ║');
  console.log('╚════════════════════════════════════════════════════════════╝');
  console.log('');

  // 获取 trenchId
  let trenchId: number;
  let trenchPda: string;

  if (customTrenchId) {
    trenchId = customTrenchId;
    trenchPda = `CustomTrenchPda${customTrenchId}`;
    log(colors.blue, 'CONFIG', `Using custom trenchId: ${trenchId}`);
  } else {
    log(colors.blue, 'INFO', 'Fetching current active trench...');
    const currentTrench = await getCurrentTrench();

    if (!currentTrench) {
      log(
        colors.red,
        'ERROR',
        'No active trench found. Make sure the API server is running.',
      );
      log(colors.yellow, 'TIP', 'Run `pnpm start:dev` first');
      log(
        colors.yellow,
        'TIP',
        'Or use `pnpm ws:mock --trench <id>` to specify trenchId',
      );
      process.exit(1);
    }

    trenchId = currentTrench.id;
    trenchPda = currentTrench.trenchPda;
    log(
      colors.green,
      'FOUND',
      `Active Trench: ID=${trenchId}, Status=${currentTrench.status}`,
    );
  }

  // 连接 Redis
  log(colors.blue, 'INFO', `Connecting to Redis: ${REDIS_URL}`);
  const redis = new Redis(REDIS_URL, {
    maxRetriesPerRequest: 3,
    lazyConnect: true,
  });

  try {
    await redis.connect();
    log(colors.green, 'CONNECTED', 'Redis connected');
  } catch (error) {
    log(colors.red, 'ERROR', `Failed to connect to Redis: ${error}`);
    process.exit(1);
  }

  // 创建 mock 数据生成器
  const mockData = new MockDataGenerator(trenchId, trenchPda);

  // 发布事件函数
  async function publish(channel: EventBusChannel, data: any) {
    const message = JSON.stringify({ trenchId, data });
    await redis.publish(channel, message);
    log(colors.cyan, 'PUBLISH', `${channel} -> trench:${trenchId}`);
  }

  console.log('');
  log(colors.cyan, 'MOCK', 'Publishing mock events:');
  console.log('  - trenchUpdate     every 5s');
  console.log('  - priceUpdate      every 3s');
  console.log('  - transaction      every 4s');
  console.log('  - leaderboardUpdate every 6s');
  console.log('');
  log(
    colors.yellow,
    'TIP',
    'Run `pnpm ws:client` in another terminal to receive events',
  );
  console.log('');

  // 定时发送事件
  setInterval(() => {
    publish(EventBusChannel.TRENCH_UPDATE, mockData.generateTrenchUpdate());
  }, 5000);

  setInterval(() => {
    publish(EventBusChannel.PRICE_UPDATE, mockData.generatePriceUpdate());
  }, 3000);

  setInterval(() => {
    publish(EventBusChannel.TRANSACTION, mockData.generateTransaction());
  }, 4000);

  setInterval(() => {
    publish(
      EventBusChannel.LEADERBOARD_UPDATE,
      mockData.generateLeaderboardUpdate(),
    );
  }, 6000);

  // 立即发送一次
  publish(EventBusChannel.TRENCH_UPDATE, mockData.generateTrenchUpdate());
  publish(
    EventBusChannel.LEADERBOARD_UPDATE,
    mockData.generateLeaderboardUpdate(),
  );

  // 优雅退出
  process.on('SIGINT', async () => {
    console.log('');
    log(colors.yellow, 'EXIT', 'Disconnecting from Redis...');
    redis.disconnect();
    process.exit(0);
  });

  // 保持进程运行
  await new Promise(() => {});
}

main().catch(console.error);
