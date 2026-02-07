/**
 * Business error code enumeration
 * 1000+ for business error codes
 */
export enum ErrorCode {
  // Common errors 1000-1099
  UNKNOWN_ERROR = 1000,
  INVALID_PARAMS = 1001,
  INVALID_REQUEST = 1002,
  INVALID_CHAIN_TYPE = 1003,
  INVALID_CALCULATION_TYPE = 1004,

  // Authentication errors 1100-1199
  MISSING_AUTH_HEADERS = 1100,
  INVALID_SIGNATURE = 1101,
  INVALID_TOKEN = 1102,
  TOKEN_EXPIRED = 1103,
  INVALID_REFRESH_TOKEN = 1104,
  REFRESH_TOKEN_EXPIRED = 1105,
  MESSAGE_TIMESTAMP_INVALID = 1106,
  UNSUPPORTED_CHAIN_TYPE = 1107,

  // User errors 1200-1299
  USER_NOT_FOUND = 1200,

  // Resource errors 1300-1399
  RESOURCE_NOT_FOUND = 1300,
  RESOURCE_ALREADY_EXISTS = 1301,

  // Token errors 1400-1499
  TOKEN_NOT_FOUND = 1400,

  // IPFS/File errors 1500-1599
  FILE_NOT_PROVIDED = 1500,
  FILE_SIZE_EXCEEDED = 1501,
  FILE_UPLOAD_FAILED = 1502,
  FILE_NOT_FOUND = 1503,
  INVALID_FILE_TYPE = 1504,

  // Agent errors 1600-1699
  AGENT_NOT_FOUND = 1600,
  AGENT_ALREADY_EXISTS = 1601,
  AGENT_GET_FAILED = 1602,
  AGENT_CREATE_FAILED = 1603,
  AGENT_UPDATE_FAILED = 1604,
  AGENT_DELETE_FAILED = 1605,
  AGENT_ROUND_NOT_FOUND = 1606,
  AGENT_TRENCH_NOT_FOUND = 1610,
  AGENT_DEPOSIT_FAILED = 1607,
  AGENT_WITHDRAW_FAILED = 1608,
  AGENT_INSUFFICIENT_BALANCE = 1609,
  AGENT_LIMIT_EXCEEDED = 1611, // 用户已有 Agent，不能再创建
  OPERATION_LOCKED = 1612, // 操作被锁定（并发控制）
  AGENT_INSUFFICIENT_WALLET_BALANCE = 1613, // Turnkey 钱包余额不足
  AGENT_FEE_TRANSFER_FAILED = 1614, // 手续费转账失败
  AGENT_NO_TURNKEY_WALLET = 1615, // 用户没有 Turnkey 钱包

  // Strategy errors 1700-1799
  STRATEGY_NOT_FOUND = 1700,
  STRATEGY_GET_FAILED = 1701,
  STRATEGY_CREATE_FAILED = 1702,
  STRATEGY_UPDATE_FAILED = 1703,
  STRATEGY_DELETE_FAILED = 1704,

  // Whitelist errors 1800-1899
  WHITELIST_WALLET_NOT_FOUND = 1800,

  // WaitingList errors 1850-1859
  WAITING_LIST_ADDRESS_EXISTS = 1850,
  WAITING_LIST_EMAIL_EXISTS = 1851,

  // Trench errors 1800-1899 (repurposed from Whitelist)
  TRENCH_NOT_FOUND = 1810,
  TRENCH_GET_FAILED = 1811,
  TRANSACTION_NOT_FOUND = 1812,

  // Price errors 1820-1829
  PRICE_NOT_AVAILABLE = 1820,

  // External API errors 1900-1999
  EXTERNAL_API_ERROR = 1900,
  PARTICLE_API_ERROR = 1901,
}

/**
 * Error message mapping
 */
export const ErrorMessage: Record<ErrorCode, string> = {
  // Common errors
  [ErrorCode.UNKNOWN_ERROR]: 'Unknown error',
  [ErrorCode.INVALID_PARAMS]: 'Invalid parameters',
  [ErrorCode.INVALID_REQUEST]: 'Invalid request',
  [ErrorCode.INVALID_CHAIN_TYPE]: 'Invalid chain type',
  [ErrorCode.INVALID_CALCULATION_TYPE]: 'Invalid calculation type',

  // Authentication errors
  [ErrorCode.MISSING_AUTH_HEADERS]: 'Missing authentication headers',
  [ErrorCode.INVALID_SIGNATURE]: 'Invalid signature',
  [ErrorCode.INVALID_TOKEN]: 'Invalid access token',
  [ErrorCode.TOKEN_EXPIRED]: 'Access token expired',
  [ErrorCode.INVALID_REFRESH_TOKEN]: 'Invalid refresh token',
  [ErrorCode.REFRESH_TOKEN_EXPIRED]: 'Refresh token expired',
  [ErrorCode.MESSAGE_TIMESTAMP_INVALID]:
    'Message timestamp is invalid or expired',
  [ErrorCode.UNSUPPORTED_CHAIN_TYPE]: 'Unsupported chain type',

  // User errors
  [ErrorCode.USER_NOT_FOUND]: 'User not found',

  // Resource errors
  [ErrorCode.RESOURCE_NOT_FOUND]: 'Resource not found',
  [ErrorCode.RESOURCE_ALREADY_EXISTS]: 'Resource already exists',

  // Token errors
  [ErrorCode.TOKEN_NOT_FOUND]: 'Token not found',

  // IPFS/File errors
  [ErrorCode.FILE_NOT_PROVIDED]: 'No file provided',
  [ErrorCode.FILE_SIZE_EXCEEDED]: 'File size must be less than 10MB',
  [ErrorCode.FILE_UPLOAD_FAILED]: 'Failed to upload file to IPFS',
  [ErrorCode.FILE_NOT_FOUND]: 'File not found',
  [ErrorCode.INVALID_FILE_TYPE]: 'Invalid file type',

  // Agent errors
  [ErrorCode.AGENT_NOT_FOUND]: 'Agent not found',
  [ErrorCode.AGENT_ALREADY_EXISTS]: 'Agent with this address already exists',
  [ErrorCode.AGENT_GET_FAILED]: 'Failed to get agent',
  [ErrorCode.AGENT_CREATE_FAILED]: 'Failed to create agent',
  [ErrorCode.AGENT_UPDATE_FAILED]: 'Failed to update agent',
  [ErrorCode.AGENT_DELETE_FAILED]: 'Failed to delete agent',
  [ErrorCode.AGENT_ROUND_NOT_FOUND]: 'Agent round not found',
  [ErrorCode.AGENT_TRENCH_NOT_FOUND]: 'Agent trench participation not found',
  [ErrorCode.AGENT_DEPOSIT_FAILED]: 'Failed to process agent deposit',
  [ErrorCode.AGENT_WITHDRAW_FAILED]: 'Failed to process agent withdrawal',
  [ErrorCode.AGENT_INSUFFICIENT_BALANCE]: 'Insufficient agent balance',
  [ErrorCode.AGENT_LIMIT_EXCEEDED]:
    'User already has an agent, only one agent per user is allowed',
  [ErrorCode.OPERATION_LOCKED]:
    'Operation is currently locked, please try again later',
  [ErrorCode.AGENT_INSUFFICIENT_WALLET_BALANCE]:
    'Insufficient wallet balance for agent creation fee',
  [ErrorCode.AGENT_FEE_TRANSFER_FAILED]:
    'Failed to transfer agent creation fee',
  [ErrorCode.AGENT_NO_TURNKEY_WALLET]:
    'User does not have a Turnkey wallet, please deposit first',

  // Strategy errors
  [ErrorCode.STRATEGY_NOT_FOUND]: 'Strategy not found',
  [ErrorCode.STRATEGY_GET_FAILED]: 'Failed to get strategy',
  [ErrorCode.STRATEGY_CREATE_FAILED]: 'Failed to create strategy',
  [ErrorCode.STRATEGY_UPDATE_FAILED]: 'Failed to update strategy',
  [ErrorCode.STRATEGY_DELETE_FAILED]: 'Failed to delete strategy',

  // Whitelist errors
  [ErrorCode.WHITELIST_WALLET_NOT_FOUND]: 'Wallet not found in whitelist',

  // WaitingList errors
  [ErrorCode.WAITING_LIST_ADDRESS_EXISTS]: 'Address already exists in waiting list',
  [ErrorCode.WAITING_LIST_EMAIL_EXISTS]: 'Email already exists in waiting list',

  // Trench errors
  [ErrorCode.TRENCH_NOT_FOUND]: 'Trench not found',
  [ErrorCode.TRENCH_GET_FAILED]: 'Failed to get trench data',
  [ErrorCode.TRANSACTION_NOT_FOUND]: 'Transaction not found',

  // Price errors
  [ErrorCode.PRICE_NOT_AVAILABLE]: 'Price data not available',

  // External API errors
  [ErrorCode.EXTERNAL_API_ERROR]: 'External API error',
  [ErrorCode.PARTICLE_API_ERROR]: 'Particle Network API error',
};
