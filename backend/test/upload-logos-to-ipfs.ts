/**
 * 批量上传 public 目录下的图片到 IPFS 脚本
 *
 * 使用方法:
 *   pnpm ipfs:upload
 *
 * 需要设置环境变量:
 *   PINATA_JWT - Pinata API JWT
 *   PINATA_GATEWAY - Pinata Gateway 域名
 */

import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { PinataSDK } from 'pinata';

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
  pinataJwt: process.env.PINATA_JWT || '',
  pinataGateway: process.env.PINATA_GATEWAY || 'gateway.pinata.cloud',
};

// 上传结果类型
interface UploadResult {
  fileName: string;
  cid: string;
  url: string;
  success: boolean;
  error?: string;
}

/**
 * 上传单个文件到 IPFS
 */
async function uploadFile(
  pinata: PinataSDK,
  filePath: string,
  gateway: string,
): Promise<UploadResult> {
  const fileName = path.basename(filePath);
  log(colors.cyan, 'UPLOAD', `Uploading: ${fileName}`);

  try {
    // 读取文件
    const fileBuffer = fs.readFileSync(filePath);
    const mimeType = 'image/png';

    // 创建 File 对象
    const file = new File([new Uint8Array(fileBuffer)], fileName, {
      type: mimeType,
    });

    // 上传到 Pinata
    const upload = await pinata.upload.public.file(file).name(fileName);

    const url = `https://${gateway}/ipfs/${upload.cid}`;
    log(colors.green, 'SUCCESS', `Uploaded ${fileName}: ${url}`);

    return {
      fileName,
      cid: upload.cid,
      url,
      success: true,
    };
  } catch (error: any) {
    log(colors.red, 'ERROR', `Failed to upload ${fileName}: ${error.message}`);
    return {
      fileName,
      cid: '',
      url: '',
      success: false,
      error: error.message,
    };
  }
}

/**
 * 生成常量文件内容
 */
function generateConstantsContent(results: UploadResult[]): string {
  const successfulUploads = results
    .filter((r) => r.success)
    .sort((a, b) => a.fileName.localeCompare(b.fileName));

  const lines: string[] = [
    '/**',
    ' * Agent Logo URLs uploaded to IPFS',
    ` * Generated at: ${new Date().toISOString()}`,
    ' */',
    '',
    'export const AGENT_LOGOS = [',
  ];

  successfulUploads.forEach((logo, index) => {
    const comma = index < successfulUploads.length - 1 ? ',' : '';
    lines.push(`  '${logo.url}'${comma} // ${logo.fileName}`);
  });

  lines.push('];');
  lines.push('');

  return lines.join('\n');
}

/**
 * 更新 constants 文件
 */
function updateConstantsFile(results: UploadResult[]) {
  const constantsPath = path.join(
    __dirname,
    '../src/common/constants/agent-logos.constant.ts',
  );

  const content = generateConstantsContent(results);

  fs.writeFileSync(constantsPath, content, 'utf-8');
  log(colors.green, 'FILE', `Constants file updated: ${constantsPath}`);
}

/**
 * 主函数
 */
async function main() {
  console.log('\n');
  log(colors.bright, 'IPFS', '='.repeat(50));
  log(colors.bright, 'IPFS', 'Batch Upload Images to IPFS');
  log(colors.bright, 'IPFS', '='.repeat(50));
  console.log('\n');

  // 检查配置
  log(colors.cyan, 'CONFIG', 'Checking configuration...');

  if (!config.pinataJwt) {
    log(colors.red, 'ERROR', 'PINATA_JWT is not set');
    process.exit(1);
  }

  if (!config.pinataGateway) {
    log(colors.red, 'ERROR', 'PINATA_GATEWAY is not set');
    process.exit(1);
  }

  log(colors.green, 'CONFIG', 'Configuration OK');
  log(colors.blue, 'CONFIG', `Gateway: ${config.pinataGateway}`);

  console.log('\n');

  // 初始化 Pinata SDK
  const pinata = new PinataSDK({
    pinataJwt: config.pinataJwt,
    pinataGateway: config.pinataGateway,
  });

  log(colors.green, 'SDK', 'Pinata SDK initialized');

  // 获取 public 目录下的所有图片
  const publicDir = path.join(__dirname, '../public');
  const files = fs.readdirSync(publicDir).filter((file) => {
    const ext = path.extname(file).toLowerCase();
    return ['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext);
  });

  log(colors.blue, 'FILES', `Found ${files.length} image files to upload`);
  console.log('\n');

  // 批量上传
  const results: UploadResult[] = [];

  for (const file of files) {
    const filePath = path.join(publicDir, file);
    const result = await uploadFile(pinata, filePath, config.pinataGateway);
    results.push(result);
  }

  console.log('\n');

  // 统计结果
  const successCount = results.filter((r) => r.success).length;
  const failCount = results.filter((r) => !r.success).length;

  log(colors.bright, 'SUMMARY', '='.repeat(50));
  log(colors.green, 'SUMMARY', `Successful uploads: ${successCount}`);
  if (failCount > 0) {
    log(colors.red, 'SUMMARY', `Failed uploads: ${failCount}`);
  }

  // 更新常量文件
  if (successCount > 0) {
    console.log('\n');
    log(colors.cyan, 'UPDATE', 'Updating constants file...');
    updateConstantsFile(results);
  }

  console.log('\n');

  // 输出结果
  log(colors.bright, 'RESULTS', '='.repeat(50));
  results.forEach((r) => {
    if (r.success) {
      log(colors.green, 'URL', `${r.fileName}: ${r.url}`);
    } else {
      log(colors.red, 'FAILED', `${r.fileName}: ${r.error}`);
    }
  });

  console.log('\n');

  // 输出可复制的数组格式
  log(colors.bright, 'EXPORT', '='.repeat(50));
  log(colors.cyan, 'EXPORT', 'Copy-paste ready array:');
  console.log('\n');

  const successfulUrls = results.filter((r) => r.success).map((r) => r.url);
  console.log('const agentLogos = [');
  successfulUrls.forEach((url, index) => {
    const comma = index < successfulUrls.length - 1 ? ',' : '';
    console.log(`  '${url}'${comma}`);
  });
  console.log('];');

  console.log('\n');
}

// 运行
main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
