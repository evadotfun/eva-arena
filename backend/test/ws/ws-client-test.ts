/**
 * WebSocket 客户端测试脚本 - 测试环境
 *
 * 使用方法:
 *   pnpm ws:client:test   # 连接到测试服务器，自动订阅当前 trench
 *
 * 环境变量:
 *   TURNKEY_ADDRESS - 订阅用户房间以接收 agentThinkReason 事件
 */

import { io, Socket } from 'socket.io-client';

// 测试环境配置
const BASE_URL = 'https://eva-backend-production-e089.up.railway.app';
const API_URL = BASE_URL;
const WS_URL = 'wss://eva-backend-production-e089.up.railway.app';
const NAMESPACE = '/trench';

// 用户订阅配置（用于接收 Agent 思考事件）
const TURNKEY_ADDRESS = 'HWkWNiQaYkdPMYVbpWqTaoZibor6HPt3Qh6vboJN6eHF';

const ts = () => new Date().toISOString().slice(11, 23);

function log(event: string, data?: any) {
  console.log(`[${ts()}] ${event}`);
  if (data !== undefined) {
    console.log(JSON.stringify(data, null, 2));
    console.log('');
  }
}

async function getCurrentTrench(): Promise<{
  id: number;
  trenchId: string;
  status: string;
} | null> {
  try {
    log(`Fetching current trench from ${API_URL}/api/trenches/current`);
    const response = await fetch(`${API_URL}/api/trenches/current`);
    const result = await response.json();
    if (result.code === 0 && result.data) return result.data;
    log('API Response', result);
    return null;
  } catch (err) {
    log('Fetch Error', { error: (err as Error).message });
    return null;
  }
}

function createClient(trenchId: number, turnkeyAddress?: string): Socket {
  const url = `${WS_URL}${NAMESPACE}`;
  log(`Connecting to ${url}`);

  const socket = io(url, {
    transports: ['websocket'],
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 2000,
    timeout: 20000,
  });

  socket.on('connect', () => {
    log(`Connected: ${socket.id}`);

    // 订阅 Trench 房间
    log(`Subscribing to trenchId: ${trenchId}`);
    socket.emit('subscribeTrench', { trenchId }, (response: any) => {
      log('Subscribed to trench', response);
    });

    // 订阅用户房间（接收 Agent 思考事件）
    if (turnkeyAddress) {
      log(`Subscribing to user room: ${turnkeyAddress.slice(0, 8)}...`);
      socket.emit('subscribeUser', { turnkeyAddress }, (response: any) => {
        log('Subscribed to user room', response);
      });
    }
  });

  socket.on('disconnect', (reason) => log(`Disconnected: ${reason}`));
  socket.on('connect_error', (err) => {
    log(`Connect Error: ${err.message}`);
    console.log('  Full error:', err);
  });
  socket.on('reconnect', (attemptNumber) =>
    log(`Reconnected after ${attemptNumber} attempts`),
  );
  socket.on('reconnect_attempt', (attemptNumber) =>
    log(`Reconnecting... attempt ${attemptNumber}`),
  );
  socket.on('reconnect_error', (err) => log(`Reconnect Error: ${err.message}`));
  socket.on('reconnect_failed', () => log('Reconnect Failed'));

  // 业务事件 - 直接打印原始数据
  socket.on('trenchUpdate', (msg) => {
    if (msg?.data?.isNew) {
      log('🆕 trenchUpdate (新一轮开始!)', msg);
    } else {
      log('trenchUpdate', msg);
    }
  });
  socket.on('priceUpdate', (msg) => log('priceUpdate', msg));
  socket.on('transaction', (msg) => log('transaction', msg));
  socket.on('leaderboardUpdate', (msg) => log('leaderboardUpdate', msg));
  socket.on('error', (msg) => log('error', msg));

  // Agent 思考过程事件
  socket.on('agentThinkReason', (msg) => {
    const status = msg?.data?.status;
    if (status === 'thinking') {
      log('🤔 agentThinkReason (Agent 正在思考...)', msg);
    } else if (status === 'action') {
      log('✅ agentThinkReason (决策: 执行交易)', msg);
    } else if (status === 'inaction') {
      log('⏸️ agentThinkReason (决策: HOLD)', msg);
    } else {
      log('agentThinkReason', msg);
    }
  });

  return socket;
}

async function main() {
  console.log('');
  console.log('=== EVA WebSocket Client (Test Environment) ===');
  console.log(`API Server: ${API_URL}`);
  console.log(`WS Server: ${WS_URL}`);
  if (TURNKEY_ADDRESS) {
    console.log(`Turnkey Address: ${TURNKEY_ADDRESS.slice(0, 8)}...`);
  } else {
    console.log('Turnkey Address: (not set - agentThinkReason events disabled)');
    console.log('  Tip: Set TURNKEY_ADDRESS env var to receive Agent thinking events');
  }
  console.log('');

  const currentTrench = await getCurrentTrench();
  if (!currentTrench) {
    log('ERROR: No active trench found');
    process.exit(1);
  }
  log('Found Trench', currentTrench);

  // 使用链上 trenchId 订阅 (与服务端 emit 的房间一致)
  const onChainTrenchId = Number(currentTrench.trenchId);
  log(`Subscribing with on-chain trenchId=${onChainTrenchId}`);
  const socket = createClient(
    onChainTrenchId,
    TURNKEY_ADDRESS || undefined,
  );

  process.on('SIGINT', () => {
    log('Exiting...');
    socket.disconnect();
    process.exit(0);
  });

  await new Promise(() => {});
}

main().catch(console.error);
