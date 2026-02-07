import { CurrentUser } from '@/auth/decorators';
import { AGENT_LOGOS, ErrorCode } from '@/common/constants';
import { ApiOkCommonResponse } from '@/common/decorators/common-response.decorator';
import { Public } from '@/common/decorators/public.decorators';
import { BusinessException } from '@/common/exceptions';
import { S3Service } from '@/s3';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import { AgentService } from './agent.service';
import {
  AgentDepositDto,
  AgentDetailDto,
  AgentListQueryDto,
  AgentListResponseDto,
  AgentPanelDto,
  AgentStatus,
  AgentTrenchDetailResponseDto,
  AgentTrenchListResponseDto,
  AgentTrenchQueryDto,
  AgentWithdrawDto,
  AgentWithdrawResponseDto,
  ChatWizardRequestDto,
  ChatWizardResponseDto,
  CreateAgentDto,
  GenerateFromChatRequestDto,
  GenerateFromChatResponseDto,
  GeneratePromptRequestDto,
  GeneratePromptResponseDto,
  OptimizeStrategyRequestDto,
  OptimizeStrategyResponseDto,
  PreviewReclaimRentResponseDto,
  PromptTemplateResponseDto,
  ReclaimRentResponseDto,
  ThinkReasonListResponseDto,
  ThinkReasonQueryDto,
  ToggleAgentStatusDto,
  TransactionListResponseDto,
  TransactionQueryDto,
  TransactionType,
  TrenchStatus,
  UpdateAgentDto,
  WizardConfigResponseDto,
} from './dto';
import { StrategyWizardService } from './strategy-wizard';

@ApiTags('Agents')
@ApiBearerAuth()
@Controller('agents')
export class AgentController {
  private readonly logger = new Logger(AgentController.name);

  constructor(
    private readonly agentService: AgentService,
    private readonly s3Service: S3Service,
    private readonly strategyWizardService: StrategyWizardService,
  ) {}

  /**
   * Get available agent logos
   */
  @Public()
  @Get('logos')
  @ApiOperation({
    summary: 'Get agent logos',
    description: 'Get all available agent logo URLs (small and large versions)',
  })
  @ApiResponse({
    status: 200,
    description: 'Agent logos retrieved',
    schema: {
      type: 'object',
      properties: {
        small: {
          type: 'array',
          items: { type: 'string' },
          description: 'Small avatar URLs',
        },
        large: {
          type: 'array',
          items: { type: 'string' },
          description: 'Large avatar URLs',
        },
      },
      example: {
        small: [
          'https://eva-agent.s3.ap-southeast-1.amazonaws.com/avatars/Avatar_1.png',
        ],
        large: [
          'https://eva-agent.s3.ap-southeast-1.amazonaws.com/avatars/Avatar_Large_1.png',
        ],
      },
    },
  })
  getAgentLogos(): { small: string[]; large: string[] } {
    return AGENT_LOGOS;
  }

  @Post('avatar')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({
    summary: 'Upload agent avatar',
    description: 'Upload an avatar image for an agent to S3',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    description: 'Avatar image file',
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'Image file (jpg, png, gif, webp)',
        },
      },
      required: ['file'],
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Avatar uploaded successfully',
    schema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'The URL to access the uploaded avatar',
          example:
            'https://eva-agent.s3.ap-southeast-1.amazonaws.com/avatars/abc123.png',
        },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Bad request - Invalid file' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async uploadAvatar(
    @UploadedFile() file: Express.Multer.File,
  ): Promise<{ url: string }> {
    this.logger.log(`Uploading avatar: ${file?.originalname}`);
    return this.s3Service.uploadAvatar(file);
  }

  /**
   * Get the default prompt templates for agents
   */
  @Public()
  @Get('prompt-template')
  @ApiOperation({
    summary: 'Get prompt templates',
    description:
      'Get the default prompt templates for agent strategies. Returns both betting (position management) and trading (buy/sell decisions) templates.',
  })
  @ApiOkCommonResponse(PromptTemplateResponseDto, 'Prompt templates retrieved')
  getPromptTemplates(): PromptTemplateResponseDto {
    const templates = this.agentService.getPromptTemplates();
    return {
      bettingStrategyTemplate: templates.bettingStrategy,
      tradingStrategyTemplate: templates.tradingStrategy,
    };
  }

  // ==================== Strategy Wizard APIs ====================

  /**
   * Get strategy wizard configuration
   * Returns the question configuration for generating strategy prompts
   */
  @Public()
  @Get('strategy-wizard/config')
  @ApiOperation({
    summary: 'Get strategy wizard config',
    description:
      '获取策略生成向导的问题配置。返回自由投注阶段（betting）和自由交易阶段（trading）的完整问题配置，前端可直接渲染引导式问答界面。',
  })
  @ApiOkCommonResponse(
    WizardConfigResponseDto,
    'Strategy wizard config retrieved',
  )
  getStrategyWizardConfig(): WizardConfigResponseDto {
    return this.strategyWizardService.getConfig();
  }

  /**
   * Generate strategy prompt based on user answers
   */
  @Public()
  @Post('strategy-wizard/generate')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Generate strategy prompt',
    description:
      '根据用户在向导中的选择生成策略 Prompt。返回生成的 Prompt、参数摘要、策略说明，以及可选的替代版本（更保守/更激进）。',
  })
  @ApiOkCommonResponse(
    GeneratePromptResponseDto,
    'Strategy prompt generated successfully',
  )
  @ApiResponse({
    status: 400,
    description: 'Bad request - Missing required fields',
  })
  generateStrategyPrompt(
    @Body() dto: GeneratePromptRequestDto,
  ): GeneratePromptResponseDto {
    return this.strategyWizardService.generateStrategyPrompt(dto);
  }

  /**
   * Optimize strategy prompt using LLM
   * 使用LLM根据用户自然语言输入优化策略Prompt
   */
  @Post('strategy-wizard/optimize')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Optimize strategy with AI',
    description: `使用AI根据用户自然语言输入优化策略Prompt。

**工作流程：**
1. 用户输入自然语言描述（如"涨幅超过50%时卖出本金"）
2. AI自动识别是投注阶段还是交易阶段的策略
3. 基于当前Agent的策略Prompt生成优化版本
4. 返回优化结果供用户确认

**如果AI无法识别阶段或输入无效，会返回错误提示和建议。**

**应用优化结果：**
用户确认后，根据返回的 \`phase\` 字段，调用 \`PUT /agents/:id\` 接口更新对应的策略：
- \`phase: "betting"\` → 更新 \`bettingStrategyPrompt\`
- \`phase: "trading"\` → 更新 \`tradingStrategyPrompt\``,
  })
  @ApiOkCommonResponse(
    OptimizeStrategyResponseDto,
    'Strategy optimization result',
  )
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Agent not found' })
  async optimizeStrategy(
    @CurrentUser('userId') userId: string,
    @Body() dto: OptimizeStrategyRequestDto,
  ): Promise<OptimizeStrategyResponseDto> {
    this.logger.log(
      `Optimizing strategy for user ${userId}, input: ${dto.userInput.substring(0, 50)}...`,
    );
    return this.strategyWizardService.optimizeStrategy(dto, userId);
  }

  /**
   * Chat-based strategy wizard
   * 对话式策略向导，通过 AI 引导用户逐步完成策略配置
   */
  @Public()
  @Post('strategy-wizard/chat')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Chat-based strategy wizard',
    description: `通过对话式交互引导用户逐步完成策略配置。

**工作流程：**
1. 首次调用时不传 conversationState，返回第一个问题
2. 用户输入回答后，AI 解析并返回下一个问题
3. 如果用户输入无效，返回 status: "retry" 提示重新输入
4. 所有问题回答完成后，返回 status: "completed" 和答案汇总
5. 用户确认后，调用 /strategy-wizard/generate-from-chat 生成最终 Prompt

**状态说明：**
- continue: 答案有效，返回下一个问题
- retry: 答案无效，请重新输入
- completed: 所有问题已回答完成
- off_topic: 用户输入与问题无关`,
  })
  @ApiOkCommonResponse(ChatWizardResponseDto, 'Chat wizard response')
  @ApiResponse({ status: 400, description: 'Bad request' })
  async chatWizard(
    @Body() dto: ChatWizardRequestDto,
  ): Promise<ChatWizardResponseDto> {
    return this.strategyWizardService.chatWizard(dto);
  }

  /**
   * Generate strategy from chat wizard
   * 根据对话向导收集的答案生成策略 Prompt
   */
  @Public()
  @Post('strategy-wizard/generate-from-chat')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Generate strategy from chat wizard',
    description: `根据对话向导收集的答案生成最终策略 Prompt。

**使用场景：**
当用户通过 /strategy-wizard/chat 完成所有问题后（status: "completed"），
调用此接口生成最终的策略 Prompt。

**模式说明：**
- simple=true（默认）：只返回 prompt 和 summary，响应更快（约5-10秒）
- simple=false：完整模式，包含 explanation 和 alternatives（约30-40秒）

**返回内容：**
- prompt: 生成的策略 Prompt
- summary: 参数摘要
- explanation: 策略说明（仅 simple=false）
- alternatives: 替代版本（仅 simple=false 且 riskPreference=balanced）`,
  })
  @ApiOkCommonResponse(
    GenerateFromChatResponseDto,
    'Strategy prompt generated from chat',
  )
  @ApiResponse({
    status: 400,
    description: 'Bad request - Missing required fields',
  })
  async generateFromChat(
    @Body() dto: GenerateFromChatRequestDto,
  ): Promise<GenerateFromChatResponseDto> {
    this.logger.log(
      `Generating strategy from chat for ${dto.phase} with ${Object.keys(dto.collectedAnswers).length} answers`,
    );
    return this.strategyWizardService.generateFromChat(dto);
  }

  /**
   * Get user's agents (only their own agents, no pagination)
   */
  @Get()
  @ApiOperation({
    summary: 'Get my agents',
    description:
      'Retrieve all agents belonging to the authenticated user (no pagination)',
  })
  @ApiQuery({
    name: 'status',
    enum: AgentStatus,
    required: false,
    description: 'Filter by agent status',
  })
  @ApiOkCommonResponse(AgentListResponseDto, 'Agents retrieved')
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getMyAgents(
    @CurrentUser('userId') userId: string,
    @Query() query: AgentListQueryDto,
  ): Promise<AgentListResponseDto> {
    const agents = await this.agentService.getAgentsByUserId(userId, query);
    return { agents };
  }

  /**
   * Get active agents for current user
   */
  @Get('active')
  @ApiOperation({
    summary: 'Get my active agents',
    description: 'Retrieve active agents belonging to the authenticated user',
  })
  @ApiOkCommonResponse(AgentListResponseDto, 'Active agents retrieved')
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getActiveAgents(
    @CurrentUser('userId') userId: string,
  ): Promise<AgentListResponseDto> {
    const agents = await this.agentService.getActiveAgents(userId);
    return { agents };
  }

  /**
   * Get user's agent think reasons (decision history)
   * Returns all LLM decision records for the user's agent, ordered by time (newest first)
   */
  @Get('think-reasons')
  @ApiOperation({
    summary: 'Get agent think reasons',
    description: `Get the user's agent LLM decision history (ThinkReason records).

**Fields explained:**
- \`round\`: Off-chain execution round within a trench (starts from 1, increments per LLM call)
- \`trenchId\`: On-chain trench ID
- \`status\`: ACTION (trade executed) or INACTION (hold/not executed)
- \`tokenUsage\`: Input/output token counts for cost tracking
- \`estimatedCost\`: Estimated LLM call cost in USD`,
  })
  @ApiQuery({
    name: 'trenchId',
    type: 'string',
    required: false,
    description: 'Filter by on-chain trench ID',
  })
  @ApiQuery({
    name: 'page',
    type: 'number',
    required: false,
    description: 'Page number (1-indexed)',
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    type: 'number',
    required: false,
    description: 'Items per page (max 100)',
    example: 20,
  })
  @ApiOkCommonResponse(ThinkReasonListResponseDto, 'Agent think reasons')
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getThinkReasons(
    @CurrentUser('userId') userId: string,
    @Query() query: ThinkReasonQueryDto,
  ): Promise<ThinkReasonListResponseDto> {
    return this.agentService.getThinkReasons(userId, query);
  }

  /**
   * Get agent by ID (only if it belongs to the user)
   */
  @Get(':id')
  @ApiOperation({
    summary: 'Get my agent by ID',
    description: 'Retrieve detailed information about a specific agent',
  })
  @ApiParam({
    name: 'id',
    type: 'string',
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiOkCommonResponse(AgentDetailDto, 'Agent details')
  @ApiResponse({ status: 404, description: 'Agent not found' })
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getAgentById(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
  ): Promise<AgentDetailDto> {
    this.logger.log(`Getting agent by id: ${id} for user: ${userId}`);
    const result = await this.agentService.getAgentById(id, userId);
    return result;
  }

  /**
   * Create a new agent
   */
  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Create a new agent',
    description: 'Create a new trading agent for the authenticated user',
  })
  @ApiOkCommonResponse(AgentDetailDto, 'Agent created')
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async createAgent(
    @CurrentUser('userId') userId: string,
    @Body() dto: CreateAgentDto,
  ): Promise<AgentDetailDto> {
    const result = await this.agentService.createAgent(userId, dto);
    return result;
  }

  /**
   * Update an agent (only if it belongs to the user)
   */
  @Put(':id')
  @ApiOperation({
    summary: 'Update my agent',
    description:
      'Update an existing agent (status, prompt, frequency). Strategy updates take effect immediately.',
  })
  @ApiParam({
    name: 'id',
    type: 'string',
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiOkCommonResponse(AgentDetailDto, 'Agent updated')
  @ApiResponse({ status: 404, description: 'Agent not found' })
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async updateAgent(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateAgentDto,
  ): Promise<AgentDetailDto> {
    const result = await this.agentService.updateAgent(id, userId, dto);
    return result;
  }

  /**
   * Delete an agent (only if it belongs to the user)
   */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete my agent',
    description: 'Delete an agent by ID',
  })
  @ApiParam({
    name: 'id',
    type: 'string',
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiResponse({ status: 204, description: 'Agent deleted successfully' })
  @ApiResponse({ status: 404, description: 'Agent not found' })
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async deleteAgent(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
  ): Promise<void> {
    await this.agentService.deleteAgent(id, userId);
  }

  // ==================== Agent Panel APIs ====================

  /**
   * Get agent panel data (dashboard overview)
   */
  @Get(':id/panel')
  @ApiOperation({
    summary: 'Get agent panel',
    description:
      'Get agent panel data including balance, PnL, deposit/withdraw summary',
  })
  @ApiParam({
    name: 'id',
    type: 'string',
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiOkCommonResponse(AgentPanelDto, 'Agent panel data')
  @ApiResponse({ status: 404, description: 'Agent not found' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getAgentPanel(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
  ): Promise<AgentPanelDto> {
    return this.agentService.getAgentPanel(id, userId);
  }

  /**
   * Get agent panel by user's turnkey address
   */
  @Get('panel/by-address')
  @ApiOperation({
    summary: 'Get agent panel by user address',
    description:
      "Get agent panel data for a user by their turnkey address. Used to view other users' agent info.",
  })
  @ApiQuery({
    name: 'userAddress',
    type: 'string',
    required: true,
    description: "User's turnkey address",
    example: 'So11111111111111111111111111111111111111112',
  })
  @ApiOkCommonResponse(AgentPanelDto, 'Agent panel data')
  @ApiResponse({ status: 404, description: 'Agent not found' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getAgentPanelByUserAddress(
    @Query('userAddress') userAddress: string,
  ): Promise<AgentPanelDto> {
    const result =
      await this.agentService.getAgentPanelByUserAddress(userAddress);
    if (!result) {
      throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
    }
    return result;
  }

  /**
   * Toggle agent status (start/pause)
   */
  @Patch(':id/toggle')
  @ApiOperation({
    summary: 'Toggle agent status',
    description:
      'Toggle agent between ACTIVE and PAUSED status. When activating, use immediate=true to start immediately, or immediate=false (default) to wait for next round.',
  })
  @ApiParam({
    name: 'id',
    type: 'string',
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiOkCommonResponse(AgentPanelDto, 'Agent status toggled')
  @ApiResponse({ status: 404, description: 'Agent not found' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async toggleAgentStatus(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: ToggleAgentStatusDto,
  ): Promise<AgentPanelDto> {
    return this.agentService.toggleAgentStatus(id, userId, dto.immediate);
  }

  /**
   * Record agent deposit
   */
  @Post(':id/deposit')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Record agent deposit',
    description:
      'Record a SOL deposit to the agent (after transaction is confirmed)',
  })
  @ApiParam({
    name: 'id',
    type: 'string',
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiOkCommonResponse(AgentPanelDto, 'Deposit recorded')
  @ApiResponse({ status: 404, description: 'Agent not found' })
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async recordDeposit(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: AgentDepositDto,
  ): Promise<AgentPanelDto> {
    return this.agentService.recordDeposit(id, userId, dto);
  }

  /**
   * Request withdrawal from user's turnkey wallet
   */
  @Post('withdraw')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Request withdrawal',
    description:
      'Withdraw SOL from user turnkey wallet to user login address (or specified address)',
  })
  @ApiOkCommonResponse(AgentWithdrawResponseDto, 'Withdrawal response')
  @ApiResponse({ status: 400, description: 'Insufficient balance' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async requestWithdraw(
    @CurrentUser('userId') userId: string,
    @Body() dto: AgentWithdrawDto,
  ): Promise<AgentWithdrawResponseDto> {
    return this.agentService.requestWithdraw(userId, dto);
  }

  // ==================== Rent Reclaim APIs ====================

  /**
   * 预览可回收租金
   */
  @Get('reclaim-rent/preview')
  @ApiOperation({ summary: '预览可回收租金' })
  @ApiOkCommonResponse(PreviewReclaimRentResponseDto, '可回收租金预览')
  async previewReclaimRent(
    @CurrentUser('userId') userId: string,
  ): Promise<PreviewReclaimRentResponseDto> {
    return this.agentService.previewReclaimRent(userId);
  }

  /**
   * 一键回收租金
   */
  @Post('reclaim-rent')
  @HttpCode(200)
  @ApiOperation({ summary: '一键回收租金' })
  @ApiOkCommonResponse(ReclaimRentResponseDto, '租金回收结果')
  async reclaimRent(
    @CurrentUser('userId') userId: string,
  ): Promise<ReclaimRentResponseDto> {
    return this.agentService.reclaimRent(userId);
  }

  // ==================== Agent Trenches APIs ====================

  /**
   * Get agent's participated trenches
   */
  @Get(':id/trenches')
  @ApiOperation({
    summary: 'Get agent trenches',
    description:
      'Get EVA Arena trenches that this agent has participated in with pagination',
  })
  @ApiParam({
    name: 'id',
    type: 'string',
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiQuery({
    name: 'status',
    enum: TrenchStatus,
    required: false,
    description: 'Filter by trench status',
  })
  @ApiQuery({
    name: 'page',
    type: 'number',
    required: false,
    description: 'Page number',
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    type: 'number',
    required: false,
    description: 'Items per page',
    example: 10,
  })
  @ApiOkCommonResponse(AgentTrenchListResponseDto, 'Agent trenches')
  @ApiResponse({ status: 404, description: 'Agent not found' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getAgentTrenches(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Query() query: AgentTrenchQueryDto,
  ): Promise<AgentTrenchListResponseDto> {
    return this.agentService.getAgentTrenches(id, userId, query);
  }

  /**
   * Get trench detail with transactions
   */
  @Get(':id/trenches/:trenchId')
  @ApiOperation({
    summary: 'Get trench detail',
    description:
      'Get detailed information about a specific trench including all transactions',
  })
  @ApiParam({
    name: 'id',
    type: 'string',
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiParam({
    name: 'trenchId',
    type: 'number',
    description: 'Trench ID',
    example: 1,
  })
  @ApiOkCommonResponse(AgentTrenchDetailResponseDto, 'Trench detail')
  @ApiResponse({ status: 404, description: 'Agent or trench not found' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getTrenchDetail(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Param('trenchId', ParseIntPipe) trenchId: number,
  ): Promise<AgentTrenchDetailResponseDto> {
    return this.agentService.getTrenchDetail(id, trenchId, userId);
  }

  // ==================== Agent Transactions APIs ====================

  /**
   * Get agent transactions
   */
  @Get(':id/transactions')
  @ApiOperation({
    summary: 'Get agent transactions',
    description: 'Get all EVA transactions for an agent with pagination',
  })
  @ApiParam({
    name: 'id',
    type: 'string',
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiQuery({
    name: 'trenchId',
    type: 'number',
    required: false,
    description: 'Filter by trench ID',
  })
  @ApiQuery({
    name: 'txType',
    enum: TransactionType,
    required: false,
    description: 'Filter by transaction type',
  })
  @ApiQuery({
    name: 'page',
    type: 'number',
    required: false,
    description: 'Page number',
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    type: 'number',
    required: false,
    description: 'Items per page',
    example: 20,
  })
  @ApiOkCommonResponse(TransactionListResponseDto, 'Agent transactions')
  @ApiResponse({ status: 404, description: 'Agent not found' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getAgentTransactions(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Query() query: TransactionQueryDto,
  ): Promise<TransactionListResponseDto> {
    return this.agentService.getAgentTransactions(id, userId, query);
  }
}
