/**
 * WebSocket 客户端测试脚本
 *
 * 使用方法:
 *   pnpm ws:client              # 连接到生产服务器 (localhost:8080)
 *   pnpm ws:client --mock       # 连接到 Mock 服务器 (localhost:8081)
 *   pnpm ws:client --url http://example.com  # 指定服务器地址
 */

import { io, Socket } from 'socket.io-client';

// 解析命令行参数
const args = process.argv.slice(2);
const isMock = args.includes('--mock');
const urlIndex = args.indexOf('--url');
const customUrl = urlIndex !== -1 ? args[urlIndex + 1] : null;

// 配置
const BASE_URL =
  customUrl || (isMock ? 'http://localhost:8081' : 'http://localhost:8080');
const API_URL = BASE_URL;
const WS_URL = BASE_URL;
const NAMESPACE = '/trench';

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
    const response = await fetch(`${API_URL}/api/trenches/current`);
    const result = await response.json();
    if (result.code === 0 && result.data) return result.data;
    return null;
  } catch {
    return null;
  }
}

function createClient(trenchId: number): Socket {
  const url = `${WS_URL}${NAMESPACE}`;
  log(`Connecting to ${url}`);

  const socket = io(url, {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1000,
  });

  socket.on('connect', () => {
    log(`Connected: ${socket.id}`);
    socket.emit('subscribeTrench', { trenchId }, (response: any) => {
      log('Subscribed', response);
    });
  });

  socket.on('disconnect', (reason) => log(`Disconnected: ${reason}`));
  socket.on('connect_error', (err) => log(`Connect Error: ${err.message}`));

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

  return socket;
}

async function main() {
  console.log('');
  console.log('=== EVA WebSocket Client ===');
  console.log(`Server: ${BASE_URL}`);
  console.log(`Mode: ${isMock ? 'Mock' : 'Production'}`);
  console.log('');

  const currentTrench = await getCurrentTrench();
  if (!currentTrench) {
    log('ERROR: No active trench found');
    process.exit(1);
  }

  log('Found Trench', currentTrench);

  const socket = createClient(currentTrench.id);

  process.on('SIGINT', () => {
    log('Exiting...');
    socket.disconnect();
    process.exit(0);
  });

  await new Promise(() => {});
}

main().catch(console.error);
