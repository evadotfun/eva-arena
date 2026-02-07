/**
 * WebSocket Mock Server
 *
 * 模拟服务端事件推送，用于测试 WebSocket 客户端
 *
 * 使用方法:
 *   pnpm ws:mock-server
 */

import { createServer } from 'http';
import { Server, Socket } from 'socket.io';

// 配置
const PORT = 8081;
const NAMESPACE = '/trench';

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
const mockData = {
  trenchId: 1,
  trenchPda: 'MockTrenchPda123456789',

  generateTrenchUpdate() {
    return {
      trenchId: this.trenchId,
      trenchPda: this.trenchPda,
      totalDepositedSol: (Math.random() * 100).toFixed(9),
      prizePoolReserves: (Math.random() * 50 * 1e9).toFixed(0),
      tokenPriceSol: (Math.random() * 0.001).toFixed(12),
      tokenPriceUsd: (Math.random() * 0.2).toFixed(6),
    };
  },

  generatePriceUpdate() {
    return {
      trenchId: this.trenchId,
      trenchPda: this.trenchPda,
      timestamp: Date.now(),
      priceSol: (Math.random() * 0.001).toFixed(12),
      priceUsd: (Math.random() * 0.2).toFixed(6),
    };
  },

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
  },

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
  },
};

// 订阅管理
const subscriptions = new Map<string, Set<number>>();

function emitToSubscribers(
  io: Server,
  trenchId: number,
  event: string,
  data: any,
) {
  const room = `trench:${trenchId}`;
  io.of(NAMESPACE).to(room).emit(event, { data });
  log(colors.cyan, 'EMIT', `${event} -> room ${room}`);
}

// 定时发送 mock 事件
function startMockEventEmitter(io: Server) {
  // Trench Update - 每 5 秒
  setInterval(() => {
    const data = mockData.generateTrenchUpdate();
    emitToSubscribers(io, mockData.trenchId, 'trenchUpdate', data);
  }, 5000);

  // Price Update - 每 3 秒
  setInterval(() => {
    const data = mockData.generatePriceUpdate();
    emitToSubscribers(io, mockData.trenchId, 'priceUpdate', data);
  }, 3000);

  // Transaction - 每 4 秒
  setInterval(() => {
    const data = mockData.generateTransaction();
    emitToSubscribers(io, mockData.trenchId, 'transaction', data);
  }, 4000);

  // Leaderboard Update - 每 6 秒
  setInterval(() => {
    const data = mockData.generateLeaderboardUpdate();
    emitToSubscribers(io, mockData.trenchId, 'leaderboardUpdate', data);
  }, 6000);
}

// 创建服务器
function createMockServer() {
  const httpServer = createServer((req, res) => {
    // 简单的健康检查和 mock API
    if (req.url === '/api/trenches/current') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          code: 0,
          data: {
            id: mockData.trenchId,
            trenchId: '12345',
            status: 'TRADING',
          },
        }),
      );
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('EVA WebSocket Mock Server');
  });

  const io = new Server(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
  });

  // Trench namespace
  const trenchNamespace = io.of(NAMESPACE);

  trenchNamespace.on('connection', (socket: Socket) => {
    log(colors.green, 'CONNECT', `Client connected: ${socket.id}`);

    // 处理订阅请求
    socket.on('subscribeTrench', (data: { trenchId: number }, callback) => {
      const { trenchId } = data;
      const room = `trench:${trenchId}`;

      socket.join(room);
      log(colors.blue, 'SUBSCRIBE', `${socket.id} -> Trench ${trenchId}`);

      // 记录订阅
      if (!subscriptions.has(socket.id)) {
        subscriptions.set(socket.id, new Set());
      }
      subscriptions.get(socket.id)?.add(trenchId);

      if (callback) {
        callback({ success: true, trenchId });
      }

      // 立即发送一次初始数据
      socket.emit('trenchUpdate', { data: mockData.generateTrenchUpdate() });
      socket.emit('leaderboardUpdate', {
        data: mockData.generateLeaderboardUpdate(),
      });
    });

    // 处理取消订阅
    socket.on('unsubscribeTrench', (data: { trenchId: number }, callback) => {
      const { trenchId } = data;
      const room = `trench:${trenchId}`;

      socket.leave(room);
      subscriptions.get(socket.id)?.delete(trenchId);
      log(colors.yellow, 'UNSUBSCRIBE', `${socket.id} -> Trench ${trenchId}`);

      if (callback) {
        callback({ success: true });
      }
    });

    // 断开连接
    socket.on('disconnect', (reason) => {
      subscriptions.delete(socket.id);
      log(colors.yellow, 'DISCONNECT', `${socket.id} - ${reason}`);
    });
  });

  // 启动 mock 事件发送
  startMockEventEmitter(io);

  httpServer.listen(PORT, () => {
    console.log('');
    console.log(
      '╔════════════════════════════════════════════════════════════╗',
    );
    console.log(
      '║           EVA WebSocket Mock Server                        ║',
    );
    console.log(
      '╚════════════════════════════════════════════════════════════╝',
    );
    console.log('');
    log(colors.green, 'SERVER', `HTTP/WS Server running on port ${PORT}`);
    log(colors.blue, 'INFO', `WebSocket namespace: ${NAMESPACE}`);
    log(
      colors.blue,
      'INFO',
      `API endpoint: http://localhost:${PORT}/api/trenches/current`,
    );
    console.log('');
    log(colors.cyan, 'MOCK', 'Emitting mock events:');
    console.log('  - trenchUpdate     every 5s');
    console.log('  - priceUpdate      every 3s');
    console.log('  - transaction      every 4s');
    console.log('  - leaderboardUpdate every 6s');
    console.log('');
    log(colors.yellow, 'TIP', 'Run ws:client in another terminal to test');
    console.log('');
  });
}

createMockServer();
