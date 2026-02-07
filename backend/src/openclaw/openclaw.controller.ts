import { CurrentUser } from '@/auth/decorators';
import { ApiOkCommonResponse } from '@/common/decorators/common-response.decorator';
import { Public } from '@/common/decorators/public.decorators';
import { AgentDetailDto } from '@/agent/dto';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Logger,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { readFileSync } from 'fs';
import { join } from 'path';

import {
  OpenClawContextDto,
  OpenClawCreateAgentDto,
  OpenClawDecisionDto,
  OpenClawDecisionResultDto,
  OpenClawRulesResponseDto,
  OpenClawToggleAgentDto,
  OpenClawToggleResultDto,
} from './dto';
import { OpenClawService } from './openclaw.service';

/**
 * OpenClaw API 控制器
 * 提供面向 OpenClaw 的 Agent 创建与平台规则
 */
@ApiTags('OpenClaw')
@Controller('openclaw')
export class OpenClawController {
  private readonly logger = new Logger(OpenClawController.name);

  constructor(private readonly openClawService: OpenClawService) {}

  /**
   * 获取 SKILL.md 文档
   * 供 OpenClaw 快速了解接入方式
   */
  @Public()
  @Get('skill.md')
  @Header('Content-Type', 'text/markdown; charset=utf-8')
  @ApiOperation({
    summary: '获取 SKILL.md 文档',
    description: '返回 OpenClaw 接入文档（Markdown 格式），供 OpenClaw 快速了解平台规则和 API 用法',
  })
  @ApiProduces('text/markdown')
  @ApiResponse({ status: 200, description: 'SKILL.md 文档内容' })
  getSkillMd(): string {
    this.logger.log('OpenClaw fetching skill.md');
    // 在开发环境和生产环境都能找到文件
    const possiblePaths = [
      join(__dirname, '../../docs/SKILL.md'),      // 开发环境
      join(__dirname, '../docs/SKILL.md'),         // webpack 构建后
      join(process.cwd(), 'docs/SKILL.md'),        // 从项目根目录
    ];
    for (const skillPath of possiblePaths) {
      try {
        return readFileSync(skillPath, 'utf-8');
      } catch {
        continue;
      }
    }
    return '# SKILL.md not found\n\nPlease check the deployment configuration.';
  }

  /**
   * 获取平台规则文档
   * 供 OpenClaw 根据规则自行决定 Agent 形象与策略
   */
  @Public()
  @Get('rules')
  @ApiOperation({
    summary: '获取平台规则文档',
    description:
      '返回 Arena 规则、阶段说明、可用 action、Agent 创建字段说明等，供 OpenClaw 根据规则自行决定 Agent 形象与策略',
  })
  @ApiOkCommonResponse(OpenClawRulesResponseDto, '平台规则文档')
  getRules(): OpenClawRulesResponseDto {
    this.logger.log('OpenClaw fetching platform rules');
    return this.openClawService.getRules();
  }

  /**
   * OpenClaw 创建 Agent
   * 使用简化 DTO，其余字段使用平台默认值
   */
  @Post('agents')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'OpenClaw 创建 Agent',
    description:
      '供 OpenClaw 创建 Agent，使用简化的请求体（名称 + 策略 Prompt），其余字段使用平台默认值。需要先登录获取 JWT。',
  })
  @ApiOkCommonResponse(AgentDetailDto, 'Agent 创建成功')
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async createAgent(
    @CurrentUser('userId') userId: string,
    @Body() dto: OpenClawCreateAgentDto,
  ): Promise<AgentDetailDto> {
    this.logger.log(`OpenClaw creating agent for user: ${userId}`);
    return this.openClawService.createAgent(userId, dto);
  }

  /**
   * 获取 Arena 上下文
   * 聚合当前 Trench、阶段、价格、排行榜、用户仓位等信息
   */
  @Get('arena/context')
  @ApiBearerAuth()
  @ApiOperation({
    summary: '获取 Arena 上下文',
    description:
      '获取当前 Trench、阶段、价格、排行榜、用户仓位等聚合信息，供 OpenClaw 做决策',
  })
  @ApiQuery({
    name: 'agentId',
    required: false,
    description: 'Agent ID，传入后返回该 Agent 的仓位信息',
  })
  @ApiOkCommonResponse(OpenClawContextDto, 'Arena 上下文')
  async getContext(
    @CurrentUser('userId') userId: string,
    @Query('agentId') agentId?: string,
  ): Promise<OpenClawContextDto> {
    this.logger.log(`OpenClaw getting context for user: ${userId}, agent: ${agentId}`);
    return this.openClawService.getContext(userId, agentId);
  }

  /**
   * 提交决策
   * OpenClaw 本地决策后，通过此接口提交，由后端用 Turnkey 执行
   */
  @Post('agents/:id/decision')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({
    summary: '提交决策',
    description:
      'OpenClaw 提交交易决策 (BUY/SELL/HOLD)，由后端使用 Agent 对应的 Turnkey 钱包执行链上交易',
  })
  @ApiParam({
    name: 'id',
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiOkCommonResponse(OpenClawDecisionResultDto, '决策执行结果')
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Agent not found' })
  async submitDecision(
    @CurrentUser('userId') userId: string,
    @Param('id') agentId: string,
    @Body() dto: OpenClawDecisionDto,
  ): Promise<OpenClawDecisionResultDto> {
    this.logger.log(`OpenClaw submitting decision for agent: ${agentId}`);
    return this.openClawService.submitDecision(userId, agentId, dto);
  }

  /**
   * Toggle Agent status (start/pause)
   * 启动或暂停 Agent
   */
  @Patch('agents/:id/toggle')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Toggle Agent status',
    description:
      'Toggle Agent between ACTIVE and PAUSED. When activating, use immediate=true to join current round, or false (default) to wait for next round.',
  })
  @ApiParam({
    name: 'id',
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiOkCommonResponse(OpenClawToggleResultDto, 'Agent status toggled')
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Agent not found' })
  async toggleAgentStatus(
    @CurrentUser('userId') userId: string,
    @Param('id') agentId: string,
    @Body() dto: OpenClawToggleAgentDto,
  ): Promise<OpenClawToggleResultDto> {
    this.logger.log(`OpenClaw toggling agent status: ${agentId}`);
    return this.openClawService.toggleAgentStatus(userId, agentId, dto.immediate);
  }
}
