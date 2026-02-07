import { Public } from '@/common/decorators/public.decorators';
import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import { AuthService } from './auth.service';
import { AuthUser, CurrentUser } from './decorators';
import { LoginDto, LoginResponseDto, RefreshTokenDto } from './dto';

class UserProfileDto {
  @ApiProperty({ description: '用户ID' })
  id: string;

  @ApiProperty({ description: '钱包公钥' })
  publicKey: string;

  @ApiProperty({ description: 'Turnkey 钱包地址', required: false })
  turnkeyAddress?: string;

  @ApiProperty({ description: '总充值金额 (lamports)' })
  walletTotalDeposited: string;

  @ApiProperty({ description: '总提现金额 (lamports)' })
  walletTotalWithdrawn: string;

  @ApiProperty({ description: '创建时间' })
  createdAt: Date;

  @ApiProperty({ description: '更新时间' })
  updatedAt: Date;
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: '钱包签名登录' })
  @ApiResponse({ status: 200, type: LoginResponseDto })
  async login(@Body() loginDto: LoginDto): Promise<LoginResponseDto> {
    return this.authService.login(loginDto);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ summary: '刷新访问令牌' })
  @ApiResponse({ status: 200, type: LoginResponseDto })
  async refresh(@Body() dto: RefreshTokenDto): Promise<LoginResponseDto> {
    return this.authService.refreshTokens(dto.refreshToken);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取当前登录用户信息' })
  @ApiResponse({
    status: 200,
    type: UserProfileDto,
    description: '当前用户信息',
  })
  @ApiResponse({ status: 401, description: '未授权' })
  async getCurrentUser(@CurrentUser() user: AuthUser): Promise<UserProfileDto> {
    return this.authService.getUserProfile(user.userId);
  }
}
