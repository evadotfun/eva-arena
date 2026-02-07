import { CurrentUser } from '@/auth/decorators';
import { ApiOkCommonResponse } from '@/common/decorators/common-response.decorator';
import { Public } from '@/common/decorators/public.decorators';
import { EvaProgramService } from '@/eva-program/eva-program.service';
import {
  BadRequestException,
  Controller,
  Get,
  Logger,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  LeaderboardResponseDto,
  PriceCurveQueryDto,
  PriceCurveResponseDto,
  PriceUnit,
  TransactionDetailDto,
  TransactionType,
  TrenchDetailDto,
  TrenchHistoryQueryDto,
  TrenchHistoryResponseDto,
  TrenchListQueryDto,
  TrenchListResponseDto,
  TrenchStatus,
  UserPnlTimelineResponseDto,
  UserTransactionListResponseDto,
  UserTransactionQueryDto,
  UserTrenchSummaryDto,
} from './dto';
import { TrenchService } from './trench.service';

@ApiTags('Trenches')
@ApiBearerAuth()
@Controller('trenches')
export class TrenchController {
  private readonly logger = new Logger(TrenchController.name);

  constructor(
    private readonly trenchService: TrenchService,
    private readonly evaProgramService: EvaProgramService,
  ) {}

  /**
   * 获取 Trench 列表（按时间倒序）
   */
  @Get()
  @Public() // 公开接口，无需登录
  @ApiOperation({
    summary: '获取 Trench 列表',
    description:
      '获取所有 Trench 轮次列表，按创建时间倒序排列，支持状态筛选和分页',
  })
  @ApiQuery({
    name: 'status',
    enum: TrenchStatus,
    required: false,
    description: '状态筛选 (BIDDING/TRADING/ENDED)',
  })
  @ApiQuery({
    name: 'page',
    type: 'number',
    required: false,
    description: '页码',
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    type: 'number',
    required: false,
    description: '每页数量',
    example: 20,
  })
  @ApiOkCommonResponse(TrenchListResponseDto, 'Trench 列表')
  async getTrenchList(
    @Query() query: TrenchListQueryDto,
  ): Promise<TrenchListResponseDto> {
    this.logger.log(`Getting trench list, status: ${query.status ?? 'all'}`);
    return this.trenchService.getTrenchList(query);
  }

  /**
   * 获取当前活跃的 Trench
   */
  @Get('current')
  @Public() // 公开接口，无需登录
  @ApiOperation({
    summary: '获取当前活跃 Trench',
    description:
      '获取当前正在进行的 Trench（BIDDING 或 TRADING 状态），如果没有则返回 null。如果用户已登录，会返回用户的 PNL 和 Token 余额',
  })
  @ApiOkCommonResponse(TrenchDetailDto, '当前 Trench 详情')
  async getCurrentTrench(
    @CurrentUser('userId') userId?: string,
  ): Promise<TrenchDetailDto | null> {
    this.logger.log(
      `Getting current active trench, userId: ${userId || 'anonymous'}`,
    );
    return this.trenchService.getCurrentTrench(userId);
  }

  /**
   * 获取我的 Trench 参与历史
   */
  @Get('history')
  @ApiOperation({
    summary: '获取我的 Trench 参与历史',
    description:
      '获取当前登录用户的 Trench 参与历史记录，通过 turnkey 地址查询 TrenchParticipant 表',
  })
  @ApiQuery({
    name: 'page',
    type: 'number',
    required: false,
    description: '页码',
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    type: 'number',
    required: false,
    description: '每页数量',
    example: 20,
  })
  @ApiOkCommonResponse(TrenchHistoryResponseDto, 'Trench 参与历史')
  @ApiResponse({ status: 401, description: '未授权' })
  async getMyTrenchHistory(
    @CurrentUser('userId') userId: string,
    @Query() query: TrenchHistoryQueryDto,
  ): Promise<TrenchHistoryResponseDto> {
    this.logger.log(`Getting trench history for user: ${userId}`);
    return this.trenchService.getUserTrenchHistory(userId, query);
  }

  /**
   * 获取 Trench 详情
   */
  @Get(':trenchId')
  @Public() // 公开接口，无需登录
  @ApiOperation({
    summary: '获取 Trench 详情',
    description:
      '根据 trenchId 获取 Trench 详细信息，包括 Token 信息、储备量、统计数据等',
  })
  @ApiParam({
    name: 'trenchId',
    type: 'number',
    description: 'Trench ID（数据库 ID 或链上 ID）',
    example: 1,
  })
  @ApiOkCommonResponse(TrenchDetailDto, 'Trench 详情')
  @ApiResponse({ status: 404, description: 'Trench 未找到' })
  async getTrenchDetail(
    @Param('trenchId', ParseIntPipe) trenchId: number,
    @CurrentUser('userId') userId?: string,
  ): Promise<TrenchDetailDto> {
    this.logger.log(
      `Getting trench detail for id: ${trenchId}, userId: ${userId || 'anonymous'}`,
    );
    return this.trenchService.getTrenchDetail(trenchId, userId);
  }

  /**
   * 获取 Trench 价格曲线
   */
  @Get(':trenchId/price-curve')
  @Public()
  @ApiOperation({
    summary: '获取价格曲线',
    description:
      '根据 trenchId 获取价格历史数据，基于 BUY/SELL 交易计算，支持 USDC 单位',
  })
  @ApiParam({
    name: 'trenchId',
    type: 'number',
    description: 'Trench ID',
    example: 1,
  })
  @ApiQuery({
    name: 'unit',
    enum: PriceUnit,
    required: false,
    description: '价格单位 (USDC)',
    example: PriceUnit.USDC,
  })
  @ApiOkCommonResponse(PriceCurveResponseDto, '价格曲线数据')
  @ApiResponse({ status: 404, description: 'Trench 未找到' })
  async getPriceCurve(
    @Param('trenchId', ParseIntPipe) trenchId: number,
    @Query() query: PriceCurveQueryDto,
  ): Promise<PriceCurveResponseDto> {
    this.logger.log(
      `Getting price curve for trench: ${trenchId}, unit: ${query.unit ?? 'USDC'}`,
    );
    return this.trenchService.getPriceCurve(trenchId, query);
  }

  /**
   * 获取 Trench 的交易记录
   */
  @Get(':trenchId/transactions')
  @Public() // 公开接口，无需登录
  @ApiOperation({
    summary: '获取交易记录',
    description:
      '获取指定 Trench 的交易记录，包括充值、提现、买卖等，支持 tx_type 筛选。不传 userAddress 则返回全部交易',
  })
  @ApiParam({
    name: 'trenchId',
    type: 'number',
    description: 'Trench ID',
    example: 1,
  })
  @ApiQuery({
    name: 'userAddress',
    type: 'string',
    required: false,
    description: '用户turnkey钱包地址 (不传则返回全部交易)',
    example: 'So11111111111111111111111111111111111111112',
  })
  @ApiQuery({
    name: 'txType',
    enum: TransactionType,
    isArray: true,
    required: false,
    description: '交易类型筛选 (可多选)',
    example: ['DEPOSIT', 'WITHDRAW'],
  })
  @ApiQuery({
    name: 'page',
    type: 'number',
    required: false,
    description: '页码',
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    type: 'number',
    required: false,
    description: '每页数量',
    example: 20,
  })
  @ApiOkCommonResponse(UserTransactionListResponseDto, '交易记录列表')
  @ApiResponse({ status: 404, description: 'Trench 未找到' })
  async getTransactions(
    @Param('trenchId', ParseIntPipe) trenchId: number,
    @Query() query: UserTransactionQueryDto,
  ): Promise<UserTransactionListResponseDto> {
    const userAddress = query.userAddress || null;
    this.logger.log(
      `Getting transactions for trench: ${trenchId}, user: ${userAddress || 'all'}`,
    );
    return this.trenchService.getUserTransactions(trenchId, userAddress, query);
  }

  /**
   * 获取交易详情
   */
  @Get('transactions/:transactionId')
  @Public()
  @ApiOperation({
    summary: '获取交易详情',
    description:
      '获取单笔交易的详细信息，如果交易关联了 AI 思考原因（ThinkReason），会一并返回',
  })
  @ApiParam({
    name: 'transactionId',
    type: 'number',
    description: '交易 ID',
    example: 1,
  })
  @ApiOkCommonResponse(TransactionDetailDto, '交易详情')
  @ApiResponse({ status: 404, description: '交易未找到' })
  async getTransactionDetail(
    @Param('transactionId', ParseIntPipe) transactionId: number,
  ): Promise<TransactionDetailDto> {
    this.logger.log(`Getting transaction detail for id: ${transactionId}`);
    return this.trenchService.getTransactionDetail(transactionId);
  }

  /**
   * 获取用户在 Trench 的统计摘要
   */
  @Get(':trenchId/summary')
  @ApiOperation({
    summary: '获取用户统计摘要',
    description:
      '获取用户在指定 Trench 的交易统计摘要。不传 userAddress 则使用当前登录用户',
  })
  @ApiParam({
    name: 'trenchId',
    type: 'number',
    description: 'Trench ID',
    example: 1,
  })
  @ApiQuery({
    name: 'userAddress',
    type: 'string',
    required: false,
    description: '用户钱包地址 (不传则使用当前登录用户)',
    example: 'So11111111111111111111111111111111111111112',
  })
  @ApiOkCommonResponse(UserTrenchSummaryDto, '用户统计摘要')
  @ApiResponse({ status: 404, description: 'Trench 未找到' })
  @ApiResponse({ status: 401, description: '未授权' })
  async getSummary(
    @CurrentUser('publicKey') currentUserAddress: string,
    @Param('trenchId', ParseIntPipe) trenchId: number,
    @Query('userAddress') userAddress?: string,
  ): Promise<UserTrenchSummaryDto> {
    const targetAddress = userAddress || currentUserAddress;
    this.logger.log(
      `Getting summary for trench: ${trenchId}, user: ${targetAddress}`,
    );
    return this.trenchService.getUserTrenchSummary(trenchId, targetAddress);
  }

  /**
   * 获取 Trench 排行榜
   */
  @Get(':trenchId/leaderboard')
  @Public() // 公开接口，无需登录
  @ApiOperation({
    summary: '获取排行榜',
    description:
      '获取 Trench 排行榜，根据 tokenBalance 从大到小排序。返回前三名、当前用户排名（myRank）以及排名详情（currentUser，仅排名 > 3 时返回）。myRank 字段：已登录且参与了该 Trench 时返回排名数字，否则为 null',
  })
  @ApiParam({
    name: 'trenchId',
    type: 'number',
    description: 'Trench ID',
    example: 1,
  })
  @ApiOkCommonResponse(LeaderboardResponseDto, '排行榜数据')
  @ApiResponse({ status: 404, description: 'Trench 未找到' })
  async getLeaderboard(
    @CurrentUser('publicKey') currentUserAddress: string | null,
    @Param('trenchId', ParseIntPipe) trenchId: number,
  ): Promise<LeaderboardResponseDto> {
    this.logger.log(
      `Getting leaderboard for trench: ${trenchId}, user: ${currentUserAddress || 'anonymous'}`,
    );
    return this.trenchService.getLeaderboard(trenchId, currentUserAddress);
  }

  /**
   * 手动分发奖励（管理员接口）
   */
  @Post(':trenchId/distribute-prize')
  @Public() // 公开接口，使用密码验证
  @ApiOperation({
    summary: '手动分发奖励',
    description:
      '管理员手动触发奖励分发。仅当 Trench 状态为 ENDED 且尚未分发过奖励时可执行。需要提供正确的密码。',
  })
  @ApiParam({
    name: 'trenchId',
    type: 'number',
    description: 'Trench 的链上 ID',
    example: 1,
  })
  @ApiQuery({
    name: 'password',
    type: 'string',
    required: true,
    description: '管理员密码',
    example: '123456',
  })
  @ApiResponse({
    status: 200,
    description: '分发成功',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        message: {
          type: 'string',
          example: 'Successfully distributed prizes for Trench 1',
        },
        winnersCount: { type: 'number', example: 5 },
        totalPrizePool: { type: 'string', example: '1000000000' },
      },
    },
  })
  @ApiResponse({ status: 400, description: '分发失败（已分发过或状态不对）' })
  @ApiResponse({ status: 403, description: '密码错误' })
  async distributePrize(
    @Param('trenchId', ParseIntPipe) trenchId: number,
    @Query('password') password: string,
  ): Promise<{
    success: boolean;
    message: string;
    winnersCount?: number;
    totalPrizePool?: string;
  }> {
    // 验证密码
    if (password !== '123456') {
      throw new BadRequestException('Invalid password');
    }

    this.logger.log(
      `Manual prize distribution triggered for Trench ${trenchId}`,
    );

    const result = await this.evaProgramService.manualDistributePrize(trenchId);

    if (!result.success) {
      throw new BadRequestException(result.message);
    }

    return result;
  }

  /**
   * 获取用户 PNL 时间线
   */
  @Get('pnl/timeline')
  @ApiOperation({
    summary: '获取用户 PNL 时间线',
    description:
      '获取当前登录用户的 PNL 时间线数据，按时间升序排列。仅包含已结算的轮次。PNL = 总提现 + 总卖出 + 分发SOL - 总充值 - 总买入',
  })
  @ApiOkCommonResponse(UserPnlTimelineResponseDto, '用户 PNL 时间线')
  @ApiResponse({ status: 401, description: '未授权' })
  async getUserPnlTimeline(
    @CurrentUser('userId') userId: string,
  ): Promise<UserPnlTimelineResponseDto> {
    this.logger.log(`Getting PNL timeline for user: ${userId}`);
    return this.trenchService.getUserPnlTimeline(userId);
  }
}
