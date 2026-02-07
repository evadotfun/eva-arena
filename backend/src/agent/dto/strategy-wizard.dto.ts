import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';

// ============== Enums ==============

export enum QuestionType {
  SINGLE_CHOICE = 'single_choice',
  MULTI_CHOICE = 'multi_choice',
  TEXT_INPUT = 'text_input',
}

export enum WizardPhase {
  BETTING = 'betting',
  TRADING = 'trading',
}

// ============== Config DTOs (Response) ==============

export class CustomInputConfigDto {
  @ApiProperty({ enum: ['number', 'text'], description: '输入类型' })
  type: 'number' | 'text';

  @ApiPropertyOptional({ description: '占位符文本' })
  placeholder?: string;

  @ApiPropertyOptional({ description: '验证规则' })
  validation?: {
    min?: number;
    max?: number;
  };
}

export class WizardOptionDto {
  @ApiProperty({ description: '选项值' })
  value: string;

  @ApiProperty({ description: '显示文本' })
  label: string;

  @ApiPropertyOptional({ description: '选项说明' })
  description?: string;
}

export class WizardQuestionDto {
  @ApiProperty({ description: '问题唯一标识' })
  id: string;

  @ApiProperty({ description: '问题文本' })
  text: string;

  @ApiProperty({ enum: QuestionType, description: '问题类型' })
  type: QuestionType;

  @ApiProperty({ description: '是否必填' })
  required: boolean;

  @ApiPropertyOptional({
    type: [WizardOptionDto],
    description: '选项列表（单选/多选时使用）',
  })
  options?: WizardOptionDto[];

  @ApiPropertyOptional({
    type: CustomInputConfigDto,
    description: '自定义输入配置',
  })
  customInput?: CustomInputConfigDto;
}

export class WizardStepDto {
  @ApiProperty({ description: '步骤ID' })
  id: string;

  @ApiProperty({ description: '步骤标题' })
  title: string;

  @ApiProperty({ type: [WizardQuestionDto], description: '该步骤包含的问题' })
  questions: WizardQuestionDto[];
}

export class PhaseWizardConfigDto {
  @ApiProperty({ enum: WizardPhase, description: '阶段类型' })
  phase: WizardPhase;

  @ApiProperty({ description: '阶段标题' })
  title: string;

  @ApiProperty({ description: '阶段描述' })
  description: string;

  @ApiProperty({ type: [WizardStepDto], description: '步骤列表' })
  steps: WizardStepDto[];
}

export class WizardConfigResponseDto {
  @ApiProperty({ type: PhaseWizardConfigDto, description: '自由投注阶段配置' })
  betting: PhaseWizardConfigDto;

  @ApiProperty({ type: PhaseWizardConfigDto, description: '自由交易阶段配置' })
  trading: PhaseWizardConfigDto;
}

// ============== Generate DTOs (Request/Response) ==============

export class GeneratePromptRequestDto {
  @ApiProperty({
    enum: WizardPhase,
    description: '阶段类型',
    example: 'betting',
  })
  @IsEnum(WizardPhase)
  @IsNotEmpty()
  phase: WizardPhase;

  @ApiProperty({
    description: '用户回答，键为问题ID，值为选择的答案',
    example: {
      maxInvestment: '10',
      minReserveSol: '0.02',
      allowWithdraw: 'allow',
      investmentPace: 'batch',
      riskPreference: 'balanced',
      primaryGoal: 'share_priority',
      referenceInfo: ['blocks_remaining', 'competition'],
      triggerTemplate: 'endgame_boost',
    },
  })
  @IsObject()
  @IsNotEmpty()
  answers: Record<string, string | string[]>;

  @ApiPropertyOptional({
    description: '自定义输入值（当选择custom时）',
    example: { maxInvestment: '2.5' },
  })
  @IsOptional()
  @IsObject()
  customValues?: Record<string, string>;
}

export class PromptAlternativeDto {
  @ApiProperty({ description: '替代策略名称' })
  name: string;

  @ApiProperty({ description: '替代策略 Prompt' })
  prompt: string;
}

export class GeneratePromptResponseDto {
  @ApiProperty({ description: '生成的策略 Prompt' })
  prompt: string;

  @ApiProperty({
    description: '用户选择的参数摘要',
    example: {
      maxInvestment: '10 USDC',
      minReserveSol: '0.02 SOL (for gas)',
      riskPreference: '均衡',
    },
  })
  summary: Record<string, string>;

  @ApiPropertyOptional({ description: '策略说明（可选）' })
  explanation?: string;

  @ApiPropertyOptional({
    type: [PromptAlternativeDto],
    description: '替代策略（可选）',
  })
  alternatives?: PromptAlternativeDto[];
}

// ============== Strategy Optimize DTOs (LLM-powered) ==============

/**
 * 策略优化阶段枚举
 */
export enum StrategyOptimizePhase {
  BETTING = 'betting',
  TRADING = 'trading',
  UNKNOWN = 'unknown',
}

/**
 * 策略优化请求DTO
 */
export class OptimizeStrategyRequestDto {
  @ApiProperty({
    description: '用户的自然语言输入，描述想要的策略优化',
    example: '当涨幅超过50%时，你应该卖出本金',
  })
  @IsString()
  @IsNotEmpty()
  userInput: string;
}

/**
 * 策略优化响应DTO
 */
export class OptimizeStrategyResponseDto {
  @ApiProperty({
    enum: StrategyOptimizePhase,
    description: '识别出的策略阶段',
    example: 'trading',
  })
  phase: StrategyOptimizePhase;

  @ApiProperty({
    description: '是否成功优化（如果无法识别阶段或输入无效则为false）',
    example: true,
  })
  isValid: boolean;

  @ApiPropertyOptional({
    description: '优化后的完整Prompt（仅当isValid为true时有值）',
    example: '# Free Trading Phase Strategy...',
  })
  optimizedPrompt?: string;

  @ApiPropertyOptional({
    description: '修改说明（向用户解释做了哪些修改）',
    example: '已添加涨幅50%时卖出本金的规则',
  })
  changeSummary?: string;

  @ApiPropertyOptional({
    description: '错误消息（当isValid为false时）',
    example: '无法确定您想优化哪个阶段的策略',
  })
  errorMessage?: string;

  @ApiPropertyOptional({
    description: '建议（当输入无效时给用户的建议）',
    type: [String],
    example: [
      "请明确指定'投注阶段'或'交易阶段'",
      "示例：'优化交易阶段策略，当涨幅超过50%时卖出本金'",
    ],
  })
  suggestions?: string[];
}

// ============== Chat Wizard DTOs (对话式策略向导) ==============

/**
 * 对话消息 DTO
 */
export class ChatMessageDto {
  @ApiProperty({
    enum: ['user', 'assistant'],
    description: '消息角色',
    example: 'user',
  })
  role: 'user' | 'assistant';

  @ApiProperty({
    description: '消息内容',
    example: '我想投入10个USDC',
  })
  content: string;

  @ApiPropertyOptional({
    description: '关联的问题ID（assistant消息时）',
    example: 'maxInvestment',
  })
  questionId?: string;
}

/**
 * 对话状态（用于前端回传）
 */
export class ChatWizardConversationStateDto {
  @ApiProperty({
    description: '当前问题索引（从0开始）',
    example: 0,
  })
  @IsNumber()
  currentQuestionIndex: number;

  @ApiProperty({
    description: '已收集的答案',
    example: { maxInvestment: '10', riskPreference: 'balanced' },
  })
  @IsObject()
  collectedAnswers: Record<string, string | string[]>;

  @ApiPropertyOptional({
    description: '自定义输入值',
    example: { maxInvestment: '2.5' },
  })
  @IsOptional()
  @IsObject()
  customValues?: Record<string, string>;

  @ApiPropertyOptional({
    description: '对话历史记录',
    type: [ChatMessageDto],
    example: [
      {
        role: 'assistant',
        content: '请选择最大投资金额',
        questionId: 'maxInvestment',
      },
      { role: 'user', content: '10个USDC' },
    ],
  })
  @IsOptional()
  conversationHistory?: ChatMessageDto[];
}

/**
 * 对话式策略向导请求 DTO
 */
export class ChatWizardRequestDto {
  @ApiProperty({
    enum: WizardPhase,
    description: '策略阶段类型',
    example: 'betting',
  })
  @IsEnum(WizardPhase)
  @IsNotEmpty()
  phase: WizardPhase;

  @ApiProperty({
    description: '用户输入',
    example: '我想投入10个USDC',
  })
  @IsString()
  @IsNotEmpty()
  userInput: string;

  @ApiPropertyOptional({
    type: ChatWizardConversationStateDto,
    description: '对话状态（首次调用可不传，后续调用需要回传上次返回的状态）',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ChatWizardConversationStateDto)
  conversationState?: ChatWizardConversationStateDto;
}

/**
 * 问题选项 DTO（用于响应）
 */
export class ChatQuestionOptionDto {
  @ApiProperty({ description: '选项值', example: 'conservative' })
  value: string;

  @ApiProperty({ description: '显示文本', example: 'Conservative' })
  label: string;

  @ApiPropertyOptional({
    description: '选项说明',
    example: 'Control risk, play it safe',
  })
  description?: string;
}

/**
 * 当前/下一个问题 DTO
 */
export class ChatQuestionDto {
  @ApiProperty({ description: '问题ID', example: 'maxInvestment' })
  questionId: string;

  @ApiProperty({
    description: '问题文本',
    example: 'What is the maximum USDC you wish to invest?',
  })
  questionText: string;

  @ApiProperty({
    enum: ['single_choice', 'multi_choice', 'text_input'],
    description: '问题类型',
    example: 'single_choice',
  })
  questionType: 'single_choice' | 'multi_choice' | 'text_input';

  @ApiPropertyOptional({
    type: [ChatQuestionOptionDto],
    description: '选项列表',
  })
  options?: ChatQuestionOptionDto[];

  @ApiProperty({ description: '是否必填', example: true })
  required: boolean;
}

/**
 * 解析出的答案 DTO
 */
export class ParsedAnswerDto {
  @ApiProperty({ description: '问题ID', example: 'maxInvestment' })
  questionId: string;

  @ApiProperty({
    description: '解析出的答案值',
    example: '10',
  })
  value: string | string[];

  @ApiPropertyOptional({
    description: '自定义输入值（如适用）',
    example: '2.5',
  })
  customValue?: string;
}

/**
 * 对话式策略向导响应 DTO
 */
export class ChatWizardResponseDto {
  @ApiProperty({
    enum: ['continue', 'retry', 'completed', 'off_topic'],
    description:
      '状态：continue-继续下一题，retry-重新输入，completed-完成，off_topic-离题',
    example: 'continue',
  })
  status: 'continue' | 'retry' | 'completed' | 'off_topic';

  @ApiPropertyOptional({
    type: ParsedAnswerDto,
    description: '解析出的答案（仅当答案有效时）',
  })
  parsedAnswer?: ParsedAnswerDto;

  @ApiPropertyOptional({
    type: ChatQuestionDto,
    description: '下一个问题（仅当 status=continue 时）',
  })
  nextQuestion?: ChatQuestionDto;

  @ApiPropertyOptional({
    type: ChatQuestionDto,
    description: '当前问题（仅当 status=retry 或 off_topic 时）',
  })
  currentQuestion?: ChatQuestionDto;

  @ApiPropertyOptional({
    description: '完成时的答案汇总（仅当 status=completed 时）',
    example: { maxInvestment: '10', riskPreference: 'balanced' },
  })
  collectedAnswers?: Record<string, string | string[]>;

  @ApiPropertyOptional({
    description: '完成时的自定义值汇总（仅当 status=completed 时）',
  })
  customValues?: Record<string, string>;

  @ApiPropertyOptional({
    description: '完成时的参数摘要（仅当 status=completed 时）',
    example: { 最大投资: '10 USDC', 风险偏好: 'Balanced' },
  })
  summary?: Record<string, string>;

  @ApiProperty({
    description: '给用户的消息',
    example: '好的，您选择了10 USDC。接下来请选择您的风险偏好：',
  })
  message: string;

  @ApiPropertyOptional({
    description: '建议（当输入无效时）',
    type: [String],
  })
  suggestions?: string[];

  @ApiProperty({
    type: ChatWizardConversationStateDto,
    description: '更新后的对话状态（前端需要在下次请求时回传）',
  })
  conversationState: ChatWizardConversationStateDto;
}

// ============== Generate From Chat DTOs (从对话生成策略) ==============

/**
 * 从对话生成策略请求 DTO
 */
export class GenerateFromChatRequestDto {
  @ApiProperty({
    enum: WizardPhase,
    description: '策略阶段类型',
    example: 'betting',
  })
  @IsEnum(WizardPhase)
  @IsNotEmpty()
  phase: WizardPhase;

  @ApiProperty({
    description: '收集的答案',
    example: {
      maxInvestment: '10',
      minReserveSol: '0.02',
      allowWithdraw: 'allow',
      investmentPace: 'batch',
      riskPreference: 'balanced',
      primaryGoal: 'share_priority',
      referenceInfo: ['blocks_remaining', 'competition'],
      triggerTemplate: 'endgame_boost',
    },
  })
  @IsObject()
  @IsNotEmpty()
  collectedAnswers: Record<string, string | string[]>;

  @ApiPropertyOptional({
    description: '自定义输入值',
    example: { maxInvestment: '2.5' },
  })
  @IsOptional()
  @IsObject()
  customValues?: Record<string, string>;

  @ApiPropertyOptional({
    description: '对话历史记录（用于生成更个性化的策略）',
    type: [ChatMessageDto],
  })
  @IsOptional()
  conversationHistory?: ChatMessageDto[];

  @ApiPropertyOptional({
    description: '简化模式：只返回 prompt，不生成 alternatives，响应更快',
    example: true,
    default: true,
  })
  @IsOptional()
  simple?: boolean;
}

/**
 * 替代策略版本 DTO
 */
export class AlternativePromptDto {
  @ApiProperty({
    description: '替代版本名称',
    example: 'More Conservative Version',
  })
  name: string;

  @ApiPropertyOptional({
    description: '替代版本说明',
    example: '风险更低，收益预期也更低',
  })
  description?: string;

  @ApiProperty({ description: '替代版本的 Prompt' })
  prompt: string;
}

/**
 * 从对话生成策略响应 DTO
 */
export class GenerateFromChatResponseDto {
  @ApiProperty({ description: '生成的策略 Prompt' })
  prompt: string;

  @ApiProperty({
    description: '参数摘要',
    example: { 最大投资: '10 USDC', 风险偏好: 'Balanced' },
  })
  summary: Record<string, string>;

  @ApiPropertyOptional({
    description: '策略说明',
    example:
      'This strategy uses a balanced risk style with batch investment approach.',
  })
  explanation?: string;

  @ApiPropertyOptional({
    type: [AlternativePromptDto],
    description: '替代版本（仅当风险偏好为 balanced 时）',
  })
  alternatives?: AlternativePromptDto[];
}
