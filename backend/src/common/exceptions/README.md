# 统一错误处理说明

## 设计原则

所有业务错误统一返回 **HTTP 200**，通过 `code` 码区分错误类型，遵循前后端分离的标准实践。

## 使用方式

### 1. 抛出业务异常

使用 `BusinessException` 类抛出业务错误：

```typescript
import { BusinessException } from 'src/common/exceptions';
import { ErrorCode } from 'src/common/constants/error-code.constant';

// 基本用法
throw new BusinessException(ErrorCode.TOKEN_NOT_FOUND);

// 自定义错误消息
throw new BusinessException(
  ErrorCode.FILE_UPLOAD_FAILED,
  `Failed to upload file: ${error.message}`
);
```

### 2. 添加新错误码

在 `src/common/constants/error-code.constant.ts` 中添加：

```typescript
export enum ErrorCode {
  // 现有错误码...
  
  // 新增错误分类 XXXX-XXXX
  YOUR_NEW_ERROR = 1900,
}

export const ErrorMessage: Record<ErrorCode, string> = {
  // 现有错误消息...
  
  [ErrorCode.YOUR_NEW_ERROR]: 'Your error message',
};
```

### 3. 错误码规范

错误码按模块分段管理：

- **1000-1099**: 通用错误
- **1100-1199**: 认证错误
- **1200-1299**: 用户错误
- **1300-1399**: 资源错误
- **1400-1499**: Token 错误
- **1500-1599**: IPFS/文件错误
- **1600-1699**: Agent 错误
- **1700-1799**: Strategy 错误
- **1800-1899**: Whitelist 错误
- **1900+**: 扩展使用

### 4. 响应格式

**成功响应：**
```json
{
  "success": true,
  "message": "操作成功",
  "data": {...}
}
```

**业务错误响应（HTTP 200）：**
```json
{
  "code": 1400,
  "msg": "Token not found",
  "data": null
}
```

### 5. Swagger 文档

在 Controller 中只保留两种状态码：

```typescript
@ApiResponse({
  status: 200,
  description: '成功或业务错误',
  type: YourDto,
})
@ApiResponse({ 
  status: 500, 
  description: '系统内部错误' 
})
```

**注意：** 不要使用 400、404 等状态码，业务错误统一返回 200。

## 示例

### IPFS 上传

```typescript
async uploadFile(file: Express.Multer.File) {
  if (!file) {
    throw new BusinessException(ErrorCode.FILE_NOT_PROVIDED);
  }

  if (file.size > maxSize) {
    throw new BusinessException(ErrorCode.FILE_SIZE_EXCEEDED);
  }

  try {
    // 上传逻辑
  } catch (error) {
    throw new BusinessException(
      ErrorCode.FILE_UPLOAD_FAILED,
      `Failed to upload: ${error.message}`
    );
  }
}
```

### Token 查询

```typescript
async getToken(address: string) {
  const token = await this.db.token.findFirst({
    where: { contractAddress: address }
  });

  if (!token) {
    throw new BusinessException(ErrorCode.TOKEN_NOT_FOUND);
  }

  return token;
}
```

### Agent 操作

```typescript
async getAgentById(id: string, userId: string) {
  try {
    const agent = await this.db.agent.findFirst({
      where: { id, deletedAt: null }
    });

    if (!agent) {
      throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
    }

    if (agent.userId !== userId) {
      throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
    }

    return agent;
  } catch (error) {
    // 如果是 BusinessException，直接往上抛
    if (error instanceof BusinessException) {
      throw error;
    }
    // 其他未知错误，包装成通用错误
    throw new BusinessException(ErrorCode.AGENT_GET_FAILED);
  }
}
```

## 注意事项

1. **所有业务错误都使用 BusinessException**，不要使用 NestJS 原生的 `BadRequestException`、`NotFoundException` 等
2. **错误码必须在 ErrorCode 枚举中定义**，不要使用硬编码的数字
3. **自定义错误消息是可选的**，默认使用 ErrorMessage 中定义的消息
4. **catch 块中判断 BusinessException**，让业务错误正常往上传递
5. **Swagger 文档只保留 200 和 500**，移除 400、404 等状态码

