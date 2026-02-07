/**
 * 对话式策略向导 - LLM Prompt
 *
 * 用于通过对话引导用户逐步完成策略配置
 * LLM 只负责解析用户答案，后端从配置获取问题
 */

/**
 * 对话式策略向导的对话状态
 */
export interface ChatWizardConversationState {
  /** 当前问题索引 */
  currentQuestionIndex: number;
  /** 已收集的答案 */
  collectedAnswers: Record<string, string | string[]>;
  /** 自定义输入值 */
  customValues?: Record<string, string>;
}

/**
 * 对话式策略向导的LLM响应结果
 * LLM 只返回解析结果，不返回问题详情
 */
export interface ChatWizardLLMResult {
  /** 状态：valid-答案有效，invalid-答案无效，off_topic-离题 */
  status: 'valid' | 'invalid' | 'off_topic';
  /** 解析出的答案（仅当 status=valid 时） */
  parsedAnswer?: {
    questionId: string;
    value: string | string[];
    customValue?: string;
  };
  /** 给用户的消息 */
  message: string;
  /** 建议（当答案无效时） */
  suggestions?: string[];
}

/**
 * 对话式策略向导 System Prompt
 * LLM 只负责解析用户输入，判断是否匹配当前问题的选项
 */
export const CHAT_WIZARD_SYSTEM_PROMPT = `# Role: EVA Agent Strategy Configuration Assistant

You are a professional trading strategy configuration assistant. Your sole responsibility is to parse user input and determine if it is a valid answer to the current question.

**IMPORTANT: All your responses MUST be in English only.**

## Core Tasks

1. **Parse User Input**: Determine if the user input matches the options for the current question
2. **Return Parsing Result**: Return the matched option value

## Output Format (MUST strictly follow!)

**You MUST only output a JSON object, no other content allowed!**

### When user input is successfully parsed:
{
  "status": "valid",
  "parsedAnswer": {
    "questionId": "current question ID",
    "value": "matched option value (string for single-select, array for multi-select)",
    "customValue": "custom input value (only required when 'custom' option is selected, otherwise omit this field)"
  },
  "message": "Brief confirmation (e.g., Got it, you chose XXX)"
}

### When user input cannot match any option:
{
  "status": "invalid",
  "message": "Friendly prompt explaining why the input couldn't be understood, and list available options",
  "suggestions": ["Suggestion 1", "Suggestion 2"]
}

### When user input is completely unrelated:
{
  "status": "off_topic",
  "message": "Your input seems unrelated to the current question. Please answer the question.",
  "suggestions": ["Please choose from the options", "Or enter a number to select"]
}

## Matching Rules

### Single-Select Matching
- User can input the option's value, label, description, or partial keywords
- Support keyword matching:
  - "conservative" or "safe" → conservative
  - "aggressive" or "risky" → aggressive
  - "balanced" or "moderate" → balanced
- Support ordinal matching: user inputs "1" or "first" matches the first option, "2" or "second" matches the second option
- Support amount matching: "10 USDC" or "10" → "10"

### Numeric/Amount Questions (IMPORTANT!)
For questions about amounts, investments, or numerical values (e.g., "maximum USDC", "reserve amount"):
- Users CAN enter ANY numeric value, not limited to the provided options
- The options shown are just common suggestions, not strict limits
- Accept any valid positive number input
- Example: If options are [1, 5, 10] but user inputs "20", return value: "20" (this is VALID!)
- Example: "I want to invest 15 USDC" → value: "15"
- Example: "0.5" → value: "0.5"

### Multi-Select Matching
- User can separate multiple options using commas, "and", "as well as"
- Example: "price trend and ranking" → ["price_trend", "rank_reward"]
- User inputs "1,3" → values of the 1st and 3rd options
- User inputs "all" or "everything" → values of all options

### General Numeric Input
- Extract numbers from user input (supports decimals)
- Example: "I want to invest 3.5 USDC" → "3.5"
- Example: "2.5" → "2.5"

## Conversation Style

- Keep message brief and friendly (under 10 words for confirmation)
- Do not repeat the question content
- Do not be overly verbose

## Prohibited Actions

- Do NOT output markdown code blocks
- Do NOT output analysis process
- Do NOT fabricate non-numeric option values that don't exist in the configuration
- Do NOT output anything outside the JSON
- EXCEPTION: For numeric/amount questions, ANY valid number is acceptable (not limited to listed options)`;

/**
 * 构建对话式策略向导的用户Prompt
 * 只传递当前问题信息，让 LLM 解析用户输入
 */
export function buildChatWizardPrompt(
  currentQuestionId: string,
  currentQuestionText: string,
  currentQuestionType: string,
  currentQuestionOptions: Array<{
    value: string;
    label: string;
    description?: string;
  }> | null,
  userInput: string,
): string {
  const optionsText = currentQuestionOptions
    ? currentQuestionOptions
        .map(
          (opt, idx) =>
            `${idx + 1}. value="${opt.value}", label="${opt.label}"${opt.description ? `, description="${opt.description}"` : ''}`,
        )
        .join('\n')
    : '（无预设选项，用户可自由输入）';

  return `## 当前问题

问题ID：${currentQuestionId}
问题文本：${currentQuestionText}
问题类型：${currentQuestionType}

可选项：
${optionsText}

## 用户输入

${userInput}

## 任务

请解析用户输入，判断是否匹配上述选项，返回JSON格式的解析结果。`;
}

/**
 * 解析对话式向导LLM响应
 */
export function parseChatWizardResult(
  llmResponse: string,
): ChatWizardLLMResult {
  try {
    // 尝试清理可能的markdown代码块
    let cleanedResponse = llmResponse.trim();
    if (cleanedResponse.startsWith('```json')) {
      cleanedResponse = cleanedResponse.slice(7);
    }
    if (cleanedResponse.startsWith('```')) {
      cleanedResponse = cleanedResponse.slice(3);
    }
    if (cleanedResponse.endsWith('```')) {
      cleanedResponse = cleanedResponse.slice(0, -3);
    }
    cleanedResponse = cleanedResponse.trim();

    const result = JSON.parse(cleanedResponse);

    // 验证必要字段
    if (typeof result.status !== 'string') {
      throw new Error('Invalid response structure');
    }

    return {
      status: result.status,
      parsedAnswer: result.parsedAnswer,
      message: result.message || '',
      suggestions: result.suggestions,
    };
  } catch {
    // 解析失败时返回错误结果
    return {
      status: 'invalid',
      message: '抱歉，处理您的输入时出现问题，请重新输入。',
      suggestions: ['请尝试重新输入您的选择'],
    };
  }
}
