/**
 * Turnkey 钱包创建测试脚本
 *
 * 使用方法:
 *   pnpm turnkey:test
 *
 * 需要设置环境变量:
 *   TURNKEY_API_BASE_URL - Turnkey API 地址 (默认: https://api.turnkey.com)
 *   TURNKEY_ORGANIZATION_ID - 组织 ID
 *   TURNKEY_PUBLICKEY - API 公钥
 *   TURNKEY_PRIVATEKEY - API 私钥
 */

import { Turnkey } from '@turnkey/sdk-server';
import * as dotenv from 'dotenv';

// 加载环境变量
dotenv.config();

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

function log(color: string, prefix: string, message: string, data?: any) {
  const timestamp = new Date().toISOString().slice(11, 23);
  console.log(
    `${colors.bright}[${timestamp}]${colors.reset} ${color}[${prefix}]${colors.reset} ${message}`,
  );
  if (data) {
    console.log(JSON.stringify(data, null, 2));
  }
}

// 配置
const config = {
  apiBaseUrl: process.env.TURNKEY_API_BASE_URL || 'https://api.turnkey.com',
  organizationId: process.env.TURNKEY_ORGANIZATION_ID || '',
  apiPublicKey: process.env.TURNKEY_PUBLICKEY || '',
  apiPrivateKey: process.env.TURNKEY_PRIVATEKEY || '',
};

/**
 * 使用官方 SDK 创建 Solana 钱包
 */
async function createSolanaWalletWithSDK(walletName: string): Promise<{
  success: boolean;
  walletId?: string;
  walletAddress?: string;
  error?: string;
}> {
  log(colors.cyan, 'CREATE', `Creating wallet with SDK: ${walletName}`);

  try {
    // 初始化 Turnkey SDK
    const turnkey = new Turnkey({
      apiBaseUrl: config.apiBaseUrl,
      apiPublicKey: config.apiPublicKey,
      apiPrivateKey: config.apiPrivateKey,
      defaultOrganizationId: config.organizationId,
    });

    log(colors.green, 'SDK', 'Turnkey SDK initialized');

    // 创建 API 客户端
    const client = turnkey.apiClient();

    // 创建钱包
    log(colors.blue, 'API', 'Calling createWallet...');

    const result = await client.createWallet({
      walletName,
      accounts: [
        {
          curve: 'CURVE_ED25519', // Solana 使用 Ed25519
          pathFormat: 'PATH_FORMAT_BIP32',
          path: "m/44'/501'/0'/0'", // Solana BIP44 路径
          addressFormat: 'ADDRESS_FORMAT_SOLANA',
        },
      ],
    });

    log(colors.green, 'RESPONSE', 'API response:', result);

    const walletId = result.walletId;
    const walletAddress = result.addresses?.[0];

    if (walletAddress) {
      return {
        success: true,
        walletId,
        walletAddress,
      };
    }

    return {
      success: false,
      error: 'No wallet address returned',
    };
  } catch (error: any) {
    log(colors.red, 'ERROR', `Failed to create wallet: ${error.message}`);
    if (error.response) {
      log(colors.red, 'ERROR', 'Response:', error.response);
    }
    return {
      success: false,
      error: error.message,
    };
  }
}

/**
 * 主函数
 */
async function main() {
  console.log('\n');
  log(colors.bright, 'TURNKEY', '='.repeat(50));
  log(colors.bright, 'TURNKEY', 'Turnkey Wallet Creation Test (SDK)');
  log(colors.bright, 'TURNKEY', '='.repeat(50));
  console.log('\n');

  // 检查配置
  log(colors.cyan, 'CONFIG', 'Checking configuration...');

  if (!config.organizationId) {
    log(colors.red, 'ERROR', 'TURNKEY_ORGANIZATION_ID is not set');
    process.exit(1);
  }

  if (!config.apiPublicKey) {
    log(colors.red, 'ERROR', 'TURNKEY_PUBLICKEY is not set');
    process.exit(1);
  }

  if (!config.apiPrivateKey) {
    log(colors.red, 'ERROR', 'TURNKEY_PRIVATEKEY is not set');
    process.exit(1);
  }

  log(colors.green, 'CONFIG', 'Configuration OK');
  log(colors.blue, 'CONFIG', `API Base URL: ${config.apiBaseUrl}`);
  log(colors.blue, 'CONFIG', `Organization ID: ${config.organizationId}`);
  log(
    colors.blue,
    'CONFIG',
    `API Public Key: ${config.apiPublicKey.substring(0, 20)}...`,
  );

  console.log('\n');

  // 创建测试钱包
  const walletName = `test-agent-${Date.now()}`;
  log(colors.cyan, 'TEST', `Creating test wallet: ${walletName}`);

  const result = await createSolanaWalletWithSDK(walletName);

  console.log('\n');

  if (result.success) {
    log(colors.green, 'SUCCESS', '='.repeat(50));
    log(colors.green, 'SUCCESS', 'Wallet created successfully!');
    log(colors.green, 'SUCCESS', `Wallet ID: ${result.walletId}`);
    log(colors.green, 'SUCCESS', `Wallet Address: ${result.walletAddress}`);
    log(colors.green, 'SUCCESS', '='.repeat(50));
  } else {
    log(colors.red, 'FAILED', '='.repeat(50));
    log(colors.red, 'FAILED', 'Wallet creation failed!');
    log(colors.red, 'FAILED', `Error: ${result.error}`);
    log(colors.red, 'FAILED', '='.repeat(50));
  }

  console.log('\n');
}

// 运行
main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
