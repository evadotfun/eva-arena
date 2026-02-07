/**
 * 批量上传 public 目录下的图片到 S3 脚本
 *
 * 使用方法:
 *   pnpm s3:upload
 *
 * 需要设置环境变量:
 *   AWS_ACCESS_KEY_ID - AWS Access Key ID
 *   AWS_SECRET_ACCESS_KEY - AWS Secret Access Key
 *   AWS_S3_BUCKET - S3 Bucket 名称
 *   AWS_S3_REGION - S3 Region
 *   AWS_S3_BASE_URL - S3 Base URL (可选)
 *
 * 目录结构:
 *   public/small/ - 小头像 (Avatar 1.png ~ Avatar 13.png) - 已上传，不重复上传
 *   public/large/ - 大头像 (Avatar Large 1.png ~ Avatar Large 13.png) - 待上传
 *
 * 生成结果:
 *   AGENT_LOGOS = { small: [...], large: [...] }
 *   small 和 large 数组下标一一对应
 */

import * as fs from 'fs';
import * as path from 'path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import * as dotenv from 'dotenv';

// 加载环境变量 - 使用和 NestJS 相同的方式
const envResult = dotenv.config();
if (envResult.error) {
  console.error('Failed to load .env file:', envResult.error);
}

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

// 直接从 process.env 读取，与 NestJS ConfigService 保持一致
const config = {
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  bucket: process.env.AWS_S3_BUCKET || 'eva-agent',
  region: process.env.AWS_S3_REGION || 'ap-southeast-1',
  baseUrl:
    process.env.AWS_S3_BASE_URL ||
    'https://eva-agent.s3.ap-southeast-1.amazonaws.com/',
};

// MIME 类型映射
const mimeTypes: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

// 上传结果类型
interface UploadResult {
  fileName: string;
  key: string;
  url: string;
  success: boolean;
  error?: string;
  avatarIndex: number; // 头像编号，用于排序和对应
}

// 头像对类型
interface AvatarPair {
  index: number;
  smallUrl: string;
  largeUrl: string;
}

/**
 * 从文件名中提取头像编号
 * "Avatar 1.png" -> 1
 * "Avatar Large 10.png" -> 10
 */
function extractAvatarIndex(fileName: string): number {
  const match = fileName.match(/(\d+)\.png$/i);
  return match ? parseInt(match[1], 10) : 0;
}

/**
 * 上传单个文件到 S3
 */
async function uploadFile(
  s3Client: S3Client,
  filePath: string,
  folder: string = 'avatars',
): Promise<UploadResult> {
  const fileName = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const avatarIndex = extractAvatarIndex(fileName);
  log(colors.cyan, 'UPLOAD', `Uploading: ${fileName} (index: ${avatarIndex})`);

  try {
    // 读取文件
    const fileBuffer = fs.readFileSync(filePath);
    const mimeType = mimeTypes[ext] || 'application/octet-stream';

    // 生成 S3 key (将空格替换为下划线，避免 URL 问题)
    const sanitizedFileName = fileName.replace(/\s+/g, '_');
    const key = `${folder}/${sanitizedFileName}`;

    const command = new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: fileBuffer,
      ContentType: mimeType,
      ACL: 'public-read', // 与 S3Service 保持一致
    });

    await s3Client.send(command);

    // 确保 baseUrl 以 / 结尾
    const baseUrl = config.baseUrl.endsWith('/')
      ? config.baseUrl
      : `${config.baseUrl}/`;
    const url = `${baseUrl}${key}`;

    log(colors.green, 'SUCCESS', `Uploaded ${fileName}: ${url}`);

    return {
      fileName,
      key,
      url,
      success: true,
      avatarIndex,
    };
  } catch (error: any) {
    log(colors.red, 'ERROR', `Failed to upload ${fileName}: ${error.message}`);
    return {
      fileName,
      key: '',
      url: '',
      success: false,
      error: error.message,
      avatarIndex,
    };
  }
}

/**
 * 获取目录下的所有图片文件
 */
function getImageFiles(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  return fs
    .readdirSync(dirPath)
    .filter((file) => {
      const ext = path.extname(file).toLowerCase();
      return ['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext);
    })
    .map((file) => path.join(dirPath, file));
}

/**
 * 生成 small 头像的 URL（已上传过，根据命名规则推导）
 */
function generateSmallAvatarUrl(avatarIndex: number): string {
  const baseUrl = config.baseUrl.endsWith('/')
    ? config.baseUrl
    : `${config.baseUrl}/`;
  return `${baseUrl}avatars/Avatar_${avatarIndex}.png`;
}

/**
 * 生成常量文件内容（对象格式 { small: [], large: [] }）
 */
function generateConstantsContent(avatarPairs: AvatarPair[]): string {
  // 按编号排序
  const sortedPairs = [...avatarPairs].sort((a, b) => a.index - b.index);

  const lines: string[] = [
    '/**',
    ' * Agent Logo URLs uploaded to S3',
    ` * Generated at: ${new Date().toISOString()}`,
    ' * ',
    ' * small 和 large 数组下标一一对应',
    ' * 例如: AGENT_LOGOS.small[0] 和 AGENT_LOGOS.large[0] 是同一个头像的小/大版本',
    ' */',
    '',
    'export const AGENT_LOGOS = {',
    '  small: [',
  ];

  sortedPairs.forEach((pair, idx) => {
    const comma = idx < sortedPairs.length - 1 ? ',' : '';
    lines.push(`    '${pair.smallUrl}'${comma}`);
  });

  lines.push('  ],');
  lines.push('  large: [');

  sortedPairs.forEach((pair, idx) => {
    const comma = idx < sortedPairs.length - 1 ? ',' : '';
    lines.push(`    '${pair.largeUrl}'${comma}`);
  });

  lines.push('  ],');
  lines.push('};');
  lines.push('');

  return lines.join('\n');
}

/**
 * 更新 constants 文件
 */
function updateConstantsFile(avatarPairs: AvatarPair[]) {
  const constantsPath = path.join(
    __dirname,
    '../src/common/constants/agent-logos.constant.ts',
  );

  const content = generateConstantsContent(avatarPairs);

  fs.writeFileSync(constantsPath, content, 'utf-8');
  log(colors.green, 'FILE', `Constants file updated: ${constantsPath}`);
}

/**
 * 主函数
 */
async function main() {
  console.log('\n');
  log(colors.bright, 'S3', '='.repeat(50));
  log(colors.bright, 'S3', 'Batch Upload Large Avatars to S3');
  log(colors.bright, 'S3', '='.repeat(50));
  console.log('\n');

  // 检查配置
  log(colors.cyan, 'CONFIG', 'Checking configuration...');

  if (!config.accessKeyId) {
    log(colors.red, 'ERROR', 'AWS_ACCESS_KEY_ID is not set');
    process.exit(1);
  }

  if (!config.secretAccessKey) {
    log(colors.red, 'ERROR', 'AWS_SECRET_ACCESS_KEY is not set');
    process.exit(1);
  }

  if (!config.bucket) {
    log(colors.red, 'ERROR', 'AWS_S3_BUCKET is not set');
    process.exit(1);
  }

  log(colors.green, 'CONFIG', 'Configuration OK');
  log(
    colors.blue,
    'CONFIG',
    `Access Key ID: ${config.accessKeyId?.slice(0, 4)}...${config.accessKeyId?.slice(-4)}`,
  );
  log(colors.blue, 'CONFIG', `Bucket: ${config.bucket}`);
  log(colors.blue, 'CONFIG', `Region: ${config.region}`);
  log(colors.blue, 'CONFIG', `Base URL: ${config.baseUrl}`);

  console.log('\n');

  // 初始化 S3 Client - 与 S3Service 完全一致
  const s3Client = new S3Client({
    region: config.region,
    credentials: {
      accessKeyId: config.accessKeyId || '',
      secretAccessKey: config.secretAccessKey || '',
    },
  });

  log(colors.green, 'SDK', 'S3 Client initialized');

  // 获取目录路径
  const publicDir = path.join(__dirname, '../public');
  const smallDir = path.join(publicDir, 'small');
  const largeDir = path.join(publicDir, 'large');

  // 获取 small 目录下的文件（用于获取头像编号列表）
  const smallFiles = getImageFiles(smallDir);
  log(
    colors.blue,
    'FILES',
    `Found ${smallFiles.length} small avatars (already uploaded)`,
  );

  // 获取 large 目录下的文件（需要上传）
  const largeFiles = getImageFiles(largeDir);
  log(
    colors.blue,
    'FILES',
    `Found ${largeFiles.length} large avatars to upload`,
  );

  console.log('\n');

  // 只上传 large 目录下的图片
  log(
    colors.yellow,
    'UPLOAD',
    'Uploading large avatars only (small already exists)...',
  );
  console.log('\n');

  const largeResults: UploadResult[] = [];

  for (const filePath of largeFiles) {
    const result = await uploadFile(s3Client, filePath, 'avatars');
    largeResults.push(result);
  }

  console.log('\n');

  // 统计上传结果
  const successCount = largeResults.filter((r) => r.success).length;
  const failCount = largeResults.filter((r) => !r.success).length;

  log(colors.bright, 'SUMMARY', '='.repeat(50));
  log(colors.green, 'SUMMARY', `Successful uploads: ${successCount}`);
  if (failCount > 0) {
    log(colors.red, 'SUMMARY', `Failed uploads: ${failCount}`);
  }

  // 构建头像对数组
  const avatarPairs: AvatarPair[] = [];

  // 从 small 文件列表中获取所有头像编号
  const avatarIndices = smallFiles
    .map((f) => extractAvatarIndex(path.basename(f)))
    .filter((idx) => idx > 0)
    .sort((a, b) => a - b);

  // 构建对应关系
  for (const index of avatarIndices) {
    const smallUrl = generateSmallAvatarUrl(index);

    // 查找对应的 large 上传结果
    const largeResult = largeResults.find(
      (r) => r.success && r.avatarIndex === index,
    );

    if (largeResult) {
      avatarPairs.push({
        index,
        smallUrl,
        largeUrl: largeResult.url,
      });
    } else {
      log(colors.yellow, 'WARN', `No matching large avatar for index ${index}`);
    }
  }

  // 更新常量文件
  if (avatarPairs.length > 0) {
    console.log('\n');
    log(colors.cyan, 'UPDATE', 'Updating constants file...');
    updateConstantsFile(avatarPairs);
  }

  console.log('\n');

  // 输出结果
  log(colors.bright, 'RESULTS', '='.repeat(50));
  log(colors.cyan, 'RESULTS', `Total avatar pairs: ${avatarPairs.length}`);
  avatarPairs.forEach((pair) => {
    log(colors.green, 'PAIR', `Avatar ${pair.index}:`);
    console.log(`       Small: ${pair.smallUrl}`);
    console.log(`       Large: ${pair.largeUrl}`);
  });

  console.log('\n');

  // 输出可复制的对象格式
  log(colors.bright, 'EXPORT', '='.repeat(50));
  log(colors.cyan, 'EXPORT', 'Copy-paste ready object:');
  console.log('\n');

  const sortedPairs = [...avatarPairs].sort((a, b) => a.index - b.index);

  console.log('export const AGENT_LOGOS = {');
  console.log('  small: [');
  sortedPairs.forEach((pair, idx) => {
    const comma = idx < sortedPairs.length - 1 ? ',' : '';
    console.log(`    '${pair.smallUrl}'${comma}`);
  });
  console.log('  ],');
  console.log('  large: [');
  sortedPairs.forEach((pair, idx) => {
    const comma = idx < sortedPairs.length - 1 ? ',' : '';
    console.log(`    '${pair.largeUrl}'${comma}`);
  });
  console.log('  ],');
  console.log('};');

  console.log('\n');
}

// 运行
main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
