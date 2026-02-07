/**
 * 批量提现脚本 - 将所有用户 Turnkey 钱包的资金提现到指定地址
 *
 * 功能：
 * 1. 查询所有有 turnkeyAddress 的用户
 * 2. 检查每个用户的 Turnkey 钱包余额
 * 3. 将余额（扣除交易费后）全部转账到指定地址
 *
 * 用法：npx ts-node scripts/withdraw-all-turnkey-funds.ts
 *
 * 需要设置环境变量:
 *   SOLANA_RPC_URL - Solana RPC 地址
 *   TURNKEY_API_BASE_URL - Turnkey API 地址 (默认: https://api.turnkey.com)
 *   TURNKEY_ORGANIZATION_ID - 组织 ID
 *   TURNKEY_PUBLICKEY - API 公钥
 *   TURNKEY_PRIVATEKEY - API 私钥
 */

import { PrismaClient } from '@prisma/client';
import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
} from '@solana/web3.js';
import { Turnkey } from '@turnkey/sdk-server';
import { TurnkeySigner } from '@turnkey/solana';
import BigNumber from 'bignumber.js';
import * as dotenv from 'dotenv';

// 加载环境变量
dotenv.config();

// ============== 可配置参数 ==============
// 提现目标地址
const WITHDRAW_TO_ADDRESS = 'FAgn1jnBB7PSR8Jt3uynUAdk7noKks9rvLc4qk8rAFtb';

// 每次转账后的延迟（毫秒）
const DELAY_MS = 500;

// 最小提现金额（lamports），低于此金额不提现
const MIN_WITHDRAW_LAMPORTS = 10000; // 0.00001 SOL

// 预留交易费（lamports）
const TX_FEE_LAMPORTS = 5000; // 0.000005 SOL
// ========================================

const prisma = new PrismaClient();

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

interface WithdrawDetail {
  userId: string;
  turnkeyAddress: string;
  balanceLamports: string;
  withdrawLamports: string;
  status: 'success' | 'skipped' | 'failed';
  signature?: string;
  error?: string;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log('\n');
  log(colors.bright, 'WITHDRAW', '='.repeat(60));
  log(
    colors.bright,
    'WITHDRAW',
    '批量提现脚本 - 将 Turnkey 钱包资金提现到指定地址',
  );
  log(colors.bright, 'WITHDRAW', '='.repeat(60));
  console.log('\n');

  // 1. 检查 Turnkey 配置
  const turnkeyConfig = {
    apiBaseUrl: process.env.TURNKEY_API_BASE_URL || 'https://api.turnkey.com',
    organizationId: process.env.TURNKEY_ORGANIZATION_ID || '',
    apiPublicKey: process.env.TURNKEY_PUBLICKEY || '',
    apiPrivateKey: process.env.TURNKEY_PRIVATEKEY || '',
  };

  log(colors.cyan, 'CONFIG', '检查 Turnkey 配置...');

  if (!turnkeyConfig.organizationId) {
    log(colors.red, 'ERROR', 'TURNKEY_ORGANIZATION_ID 未设置');
    process.exit(1);
  }

  if (!turnkeyConfig.apiPublicKey) {
    log(colors.red, 'ERROR', 'TURNKEY_PUBLICKEY 未设置');
    process.exit(1);
  }

  if (!turnkeyConfig.apiPrivateKey) {
    log(colors.red, 'ERROR', 'TURNKEY_PRIVATEKEY 未设置');
    process.exit(1);
  }

  log(colors.green, 'CONFIG', 'Turnkey 配置 OK');

  // 2. 初始化 Solana 连接
  const rpcUrl = process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com';
  log(colors.blue, 'SOLANA', `RPC: ${rpcUrl}`);
  const connection = new Connection(rpcUrl, 'confirmed');

  // 3. 初始化 Turnkey SDK 和 Signer
  log(colors.cyan, 'TURNKEY', '初始化 Turnkey SDK...');
  const turnkey = new Turnkey({
    apiBaseUrl: turnkeyConfig.apiBaseUrl,
    apiPublicKey: turnkeyConfig.apiPublicKey,
    apiPrivateKey: turnkeyConfig.apiPrivateKey,
    defaultOrganizationId: turnkeyConfig.organizationId,
  });

  const signer = new TurnkeySigner({
    organizationId: turnkeyConfig.organizationId,
    client: turnkey.apiClient() as any,
  });

  log(colors.green, 'TURNKEY', 'Turnkey SDK 初始化成功');

  // 4. 显示提现目标地址
  log(colors.magenta, 'TARGET', `提现目标地址: ${WITHDRAW_TO_ADDRESS}`);
  const toPubkey = new PublicKey(WITHDRAW_TO_ADDRESS);
  console.log('\n');

  // 5. 查询所有有 turnkeyAddress 的用户
  log(colors.cyan, 'DB', '查询所有有 Turnkey 钱包的用户...');
  const users = await prisma.user.findMany({
    where: {
      turnkeyAddress: {
        not: null,
      },
    },
    select: {
      id: true,
      turnkeyAddress: true,
      publicKey: true,
    },
  });

  if (users.length === 0) {
    log(colors.yellow, 'INFO', '没有找到有 Turnkey 钱包的用户');
    return;
  }

  log(colors.green, 'DB', `找到 ${users.length} 个用户有 Turnkey 钱包`);
  console.log('\n');

  const details: WithdrawDetail[] = [];
  let successCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let totalWithdrawn = BigInt(0);

  // 6. 遍历每个用户进行提现
  for (let i = 0; i < users.length; i++) {
    const user = users[i];
    const turnkeyAddress = user.turnkeyAddress!;

    log(
      colors.cyan,
      'PROCESS',
      `[${i + 1}/${users.length}] 处理用户 ${user.id.slice(0, 8)}... | Turnkey: ${turnkeyAddress.slice(0, 8)}...`,
    );

    try {
      // 获取钱包余额
      const fromPubkey = new PublicKey(turnkeyAddress);
      const balanceLamports = await connection.getBalance(fromPubkey);

      const balanceSol = new BigNumber(balanceLamports)
        .dividedBy(1e9)
        .toFixed(9);
      log(
        colors.blue,
        'BALANCE',
        `余额: ${balanceLamports} lamports (${balanceSol} SOL)`,
      );

      // 检查余额是否足够
      if (balanceLamports <= MIN_WITHDRAW_LAMPORTS) {
        log(colors.yellow, 'SKIP', `余额过低，跳过`);
        details.push({
          userId: user.id,
          turnkeyAddress,
          balanceLamports: balanceLamports.toString(),
          withdrawLamports: '0',
          status: 'skipped',
          error: 'Balance too low',
        });
        skippedCount++;
        continue;
      }

      // 计算可提现金额（余额 - 交易费）
      const withdrawLamports = balanceLamports - TX_FEE_LAMPORTS;

      if (withdrawLamports <= 0) {
        log(colors.yellow, 'SKIP', `扣除手续费后余额不足，跳过`);
        details.push({
          userId: user.id,
          turnkeyAddress,
          balanceLamports: balanceLamports.toString(),
          withdrawLamports: '0',
          status: 'skipped',
          error: 'Insufficient balance after fee',
        });
        skippedCount++;
        continue;
      }

      const withdrawSol = new BigNumber(withdrawLamports)
        .dividedBy(1e9)
        .toFixed(9);
      log(
        colors.magenta,
        'WITHDRAW',
        `提现金额: ${withdrawLamports} lamports (${withdrawSol} SOL)`,
      );

      // 构建交易
      const transaction = new Transaction();
      const latestBlockhash = await connection.getLatestBlockhash();
      transaction.recentBlockhash = latestBlockhash.blockhash;
      transaction.feePayer = fromPubkey;

      transaction.add(
        SystemProgram.transfer({
          fromPubkey,
          toPubkey,
          lamports: withdrawLamports,
        }),
      );

      // 使用 Turnkey 签名
      log(colors.cyan, 'SIGN', '使用 Turnkey 签名交易...');
      await signer.addSignature(transaction, turnkeyAddress);

      // 发送交易
      log(colors.cyan, 'SEND', '发送交易...');
      const txHash = await connection.sendRawTransaction(
        transaction.serialize(),
      );

      // 等待确认
      log(colors.cyan, 'CONFIRM', '等待交易确认...');
      await connection.confirmTransaction({
        signature: txHash,
        blockhash: latestBlockhash.blockhash,
        lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
      });

      log(colors.green, 'SUCCESS', `提现成功: ${txHash}`);
      details.push({
        userId: user.id,
        turnkeyAddress,
        balanceLamports: balanceLamports.toString(),
        withdrawLamports: withdrawLamports.toString(),
        status: 'success',
        signature: txHash,
      });
      successCount++;
      totalWithdrawn += BigInt(withdrawLamports);

      // 延迟避免 RPC 限制
      await delay(DELAY_MS);
    } catch (error: any) {
      log(colors.red, 'ERROR', `提现失败: ${error.message}`);
      details.push({
        userId: user.id,
        turnkeyAddress,
        balanceLamports: '0',
        withdrawLamports: '0',
        status: 'failed',
        error: error.message,
      });
      failedCount++;
    }

    console.log('');
  }

  // 7. 输出结果汇总
  console.log('\n');
  log(colors.bright, 'SUMMARY', '='.repeat(60));
  log(colors.bright, 'SUMMARY', '提现结果汇总');
  log(colors.bright, 'SUMMARY', '='.repeat(60));
  console.log('');

  const totalWithdrawnSol = new BigNumber(totalWithdrawn.toString())
    .dividedBy(1e9)
    .toFixed(9);

  log(colors.blue, 'STATS', `总用户数: ${users.length}`);
  log(colors.green, 'STATS', `成功提现: ${successCount}`);
  log(colors.yellow, 'STATS', `跳过（余额不足）: ${skippedCount}`);
  log(colors.red, 'STATS', `失败: ${failedCount}`);
  log(
    colors.magenta,
    'STATS',
    `总提现金额: ${totalWithdrawn} lamports (${totalWithdrawnSol} SOL)`,
  );
  log(colors.magenta, 'STATS', `提现目标地址: ${WITHDRAW_TO_ADDRESS}`);

  console.log('');

  // 8. 输出详细结果
  if (successCount > 0) {
    log(colors.green, 'DETAIL', '成功提现详情:');
    for (const detail of details.filter((d) => d.status === 'success')) {
      const solAmount = new BigNumber(detail.withdrawLamports)
        .dividedBy(1e9)
        .toFixed(6);
      console.log(
        `  - ${detail.turnkeyAddress.slice(0, 12)}...: ${solAmount} SOL | ${detail.signature}`,
      );
    }
  }

  if (failedCount > 0) {
    console.log('');
    log(colors.red, 'DETAIL', '失败详情:');
    for (const detail of details.filter((d) => d.status === 'failed')) {
      console.log(
        `  - ${detail.turnkeyAddress.slice(0, 12)}...: ${detail.error}`,
      );
    }
  }

  console.log('\n');
  log(colors.bright, 'DONE', '🎉 脚本执行完成!');
  console.log('\n');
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
