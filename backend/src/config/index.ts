export type AppConfig = {
  isTestMode: boolean;
  jwt: {
    secret: string;
    accessTokenExpiry: string;
    refreshTokenExpiry: string;
  };
  pinata: {
    jwt: string;
    gateway: string;
  };
  redis: {
    url: string;
  };
  solana: {
    rpcEndpoint: string;
    wsEndpoint: string;
  };
  particle: {
    apiUrl: string;
    projectId: string;
    serverKey: string;
  };
  // Turnkey configuration for creating agent wallets
  // Reference: https://docs.turnkey.com/developer-reference/api-overview/intro
  turnkey: {
    apiBaseUrl: string;
    organizationId: string;
    apiPublicKey: string;
    apiPrivateKey: string;
  };
  // Agent 自动交易配置
  agentAuto: {
    /** 启用的钱包类型: 'platform', 'user', 或 'platform,user' */
    walletTypes: string[];
    /** 用户 Agent 列表刷新间隔（毫秒） */
    userAgentRefreshInterval: number;
    /** 默认 LLM 提供商: 'deepseek' 或 'azure-openai' */
    defaultLlmProvider: string;
  };
  // Azure OpenAI 配置
  azureOpenai: {
    endpoint: string;
    apiKey: string;
    deploymentName: string;
    apiVersion: string;
  };
  // AWS S3 配置 (用于上传 Agent 头像)
  s3: {
    accessKeyId: string;
    secretAccessKey: string;
    bucket: string;
    region: string;
    baseUrl: string;
  };
  // Agent 创建配置
  agent: {
    /** 创建手续费 (USDC) */
    creationFee: number;
    /** 手续费收款地址 */
    feeRecipient: string;
  };
  // 白名单配置
  whitelist: {
    /** 是否启用白名单验证（首次登录创建用户时验证） */
    enabled: boolean;
  };
  // LLM 评估配置 (deepeval-ts / Confident AI)
  evaluation: {
    /** 是否启用 LLM 评估功能 */
    enabled: boolean;
    /** Confident AI API Key */
    apiKey: string;
  };
  // 注册空投配置
  airdrop: {
    /** 是否启用空投功能 */
    enabled: boolean;
    /** 空投金额 (USDC) */
    amountUsdc: number;
    /** 空投源账号私钥 (Base58 格式) */
    sourcePrivateKey: string;
  };
  // USDC 配置
  usdc: {
    /** USDC Mint 地址 */
    mint: string;
    /** USDC 小数位数 */
    decimals: number;
  };
};

export default (): AppConfig => ({
  isTestMode: process.env.IS_TEST_MODE === 'true',
  jwt: {
    secret: process.env.JWT_SECRET || 'default-secret-change-in-production',
    accessTokenExpiry: process.env.JWT_ACCESS_EXPIRY || '3d',
    refreshTokenExpiry: process.env.JWT_REFRESH_EXPIRY || '3d',
  },
  pinata: {
    jwt: process.env.PINATA_JWT,
    gateway: process.env.PINATA_GATEWAY || 'gateway.pinata.cloud',
  },
  redis: {
    url: process.env.REDIS_URL,
  },
  solana: {
    rpcEndpoint: process.env.SOLANA_RPC_ENDPOINT,
    wsEndpoint: process.env.SOLANA_WS_ENDPOINT,
  },
  // Particle Network Universal Accounts configuration
  // Reference: https://developers.particle.network/universal-accounts/cha/overview
  particle: {
    apiUrl:
      process.env.PARTICLE_API_URL || 'https://universal-api.particle.network',
    projectId: process.env.PARTICLE_PROJECT_ID || '',
    serverKey: process.env.PARTICLE_SERVER_KEY || '',
  },
  // Turnkey configuration for creating agent wallets
  // Reference: https://docs.turnkey.com/developer-reference/api-overview/intro
  turnkey: {
    apiBaseUrl: process.env.TURNKEY_API_BASE_URL || 'https://api.turnkey.com',
    organizationId: process.env.TURNKEY_ORGANIZATION_ID || '',
    apiPublicKey: process.env.TURNKEY_PUBLICKEY || '',
    apiPrivateKey: process.env.TURNKEY_PRIVATEKEY || '',
  },
  // Agent 自动交易配置
  agentAuto: {
    // 启用的钱包类型: 'platform', 'user', 或 'platform,user'
    // 默认仅启用 platform 以保持向后兼容
    walletTypes: (process.env.AGENT_AUTO_WALLET_TYPES || 'platform')
      .split(',')
      .map((t) => t.trim())
      .filter((t) => ['platform', 'user'].includes(t)),
    // 用户 Agent 列表刷新间隔（默认 5 分钟）
    userAgentRefreshInterval: parseInt(
      process.env.AGENT_AUTO_USER_REFRESH_INTERVAL || '300000',
      10,
    ),
    // 默认 LLM 提供商: 'deepseek' 或 'azure-openai'
    defaultLlmProvider:
      process.env.AGENT_AUTO_DEFAULT_LLM_PROVIDER || 'deepseek',
  },
  // Azure OpenAI 配置
  // Reference: https://learn.microsoft.com/en-us/azure/ai-services/openai/reference
  azureOpenai: {
    endpoint: process.env.AZURE_OPENAI_ENDPOINT || '',
    apiKey: process.env.AZURE_OPENAI_API_KEY || '',
    deploymentName: process.env.AZURE_OPENAI_DEPLOYMENT_NAME || '',
    apiVersion: process.env.AZURE_OPENAI_API_VERSION || '2024-02-15-preview',
  },
  s3: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    bucket: process.env.AWS_S3_BUCKET || 'eva-agent',
    region: process.env.AWS_S3_REGION || 'ap-southeast-1',
    baseUrl:
      process.env.AWS_S3_BASE_URL ||
      'https://eva-agent.s3.ap-southeast-1.amazonaws.com/',
  },
  // Agent 创建配置
  agent: {
    // 创建手续费 (USDC)，默认 1.0 USDC
    creationFee: parseFloat(process.env.AGENT_CREATION_FEE || '1.0'),
    // 手续费收款地址
    feeRecipient: process.env.AGENT_FEE_RECIPIENT || '',
  },
  // 白名单配置
  whitelist: {
    // 是否启用白名单验证（首次登录创建用户时验证）
    // 开启后，只有在 whitelist 表中的钱包地址才能创建账户
    enabled: process.env.WHITELIST_ENABLED === 'true',
  },
  // LLM 评估配置 (deepeval-ts / Confident AI)
  // 用于评估 Agent 决策质量，推送数据集到 Confident AI 平台
  evaluation: {
    // 是否启用 LLM 评估功能
    // 启用后会记录 LLM 调用到内存缓存，并支持推送到 Confident AI
    enabled: process.env.LLM_EVALUATION_ENABLED === 'true',
    // Confident AI API Key
    apiKey: process.env.CONFIDENT_API_KEY || '',
  },
  airdrop: {
    enabled: process.env.AIRDROP_ENABLED === 'true',
    amountUsdc: parseFloat(process.env.AIRDROP_AMOUNT_USDC || '10'),
    sourcePrivateKey: process.env.AIRDROP_SOURCE_PRIVATE_KEY || '',
  },
  // USDC 配置
  usdc: {
    mint: process.env.USDC_MINT_ADDRESS || '',
    decimals: 6,
  },
});
