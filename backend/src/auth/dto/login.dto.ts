import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ChainType } from '@/common/types/enum';

export class LoginDto {
  @ApiProperty({ description: '钱包公钥' })
  @IsString()
  @IsNotEmpty()
  publicKey: string;

  @ApiProperty({ description: 'Base64编码的消息' })
  @IsString()
  @IsNotEmpty()
  message: string;

  @ApiProperty({ description: 'Base64编码的签名' })
  @IsString()
  @IsNotEmpty()
  signature: string;

  @ApiProperty({
    description: '链类型',
    example: 'solana',
    required: false,
    default: 'solana',
  })
  @IsString()
  @IsOptional()
  chainType?: ChainType;
}

export class LoginResponseDto {
  @ApiProperty({ description: '访问令牌' })
  accessToken: string;

  @ApiProperty({ description: '刷新令牌' })
  refreshToken: string;

  @ApiProperty({ description: '访问令牌过期时间（秒）' })
  expiresIn: number;

  @ApiProperty({ description: '令牌类型' })
  tokenType: string;

  @ApiProperty({ description: '用户信息' })
  user: {
    id: string;
    publicKey: string;
    turnkeyAddress?: string;
  };
}
