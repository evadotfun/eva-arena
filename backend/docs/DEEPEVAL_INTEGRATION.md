# DeepEval 集成方案 - EVA Agent 智能体评估

## 目录

1. [概述](#概述)
2. [为什么需要 DeepEval](#为什么需要-deepeval)
3. [项目现状分析](#项目现状分析)
4. [DeepEval 核心功能](#deepeval-核心功能)
5. [集成方案设计](#集成方案设计)
6. [具体实现步骤](#具体实现步骤)
7. [评估指标选择](#评估指标选择)
8. [测试用例设计](#测试用例设计)
9. [CI/CD 集成](#cicd-集成)
10. [最佳实践与注意事项](#最佳实践与注意事项)

---

## 概述

本文档详细分析如何将 [DeepEval](https://github.com/confident-ai/deepeval) LLM 评估框架集成到 EVA Agent 项目中。EVA Agent 是一个基于 DeepSeek 大模型的智能交易代理系统，通过 LLM 进行交易决策。

**核心目标：**
- 评估 LLM 决策的质量和准确性
- 检测提示词漂移和回归问题
- 量化不同模型/提示词版本的表现差异
- 建立持续的评估与监控体系

---

## 为什么需要 DeepEval

### 1. 当前面临的挑战

EVA Agent 项目中的 LLM 调用存在以下评估难点：

| 挑战 | 描述 | DeepEval 解决方案 |
|------|------|-------------------|
| 决策质量不可量化 | 无法客观衡量 Agent 决策的好坏 | G-Eval、Task Completion 等指标 |
| 提示词优化缺乏依据 | 修改 Prompt 后效果难以对比 | 数据集基准测试 + 版本对比 |
| 幻觉问题 | LLM 可能产生与上下文不符的输出 | Faithfulness、Hallucination 指标 |
| 回归风险 | 更新模型/提示词可能导致性能下降 | CI/CD 集成自动化测试 |
| 策略一致性 | Agent 是否遵循用户设定的策略 | Role Adherence（角色遵循度）指标 |

### 2. DeepEval 的核心价值

```
┌─────────────────────────────────────────────────────────────┐
│                    DeepEval 价值链                          │
├─────────────────────────────────────────────────────────────┤
│  开发阶段      测试阶段       部署阶段      生产监控        │
│     │             │             │             │             │
│  Prompt 迭代   单元测试     回归测试      实时评估          │
│     │             │             │             │             │
│  ┌──▼──┐     ┌──▼──┐      ┌──▼──┐      ┌──▼──┐           │
│  │GEval│     │指标 │      │基准 │      │生产 │           │
│  │评估 │     │测试 │      │对比 │      │监控 │           │
│  └─────┘     └─────┘      └─────┘      └─────┘           │
└─────────────────────────────────────────────────────────────┘
```

---

## 项目现状分析

### 1. LLM 调用架构

当前项目的 LLM 调用链路：

```
eva-agent.service.ts
        │
        ▼
┌───────────────────┐
│  buildPrompt()    │  ← promptBuilder.ts
│  构建提示词        │
└───────────────────┘
        │
        ▼
┌───────────────────┐
│  LLMClient        │  ← llm-client.interface.ts
│  (抽象接口)        │
└───────────────────┘
        │
        ├─────────────────────┐
        ▼                     ▼
┌───────────────────┐ ┌───────────────────┐
│  DeepSeekLLM      │ │  AzureOpenAILLM   │
│  deepseek-v3      │ │  gpt-4o           │
└───────────────────┘ └───────────────────┘
        │
        ▼
┌───────────────────┐
│  AgentDecision    │
│  {action, amount, │
│   reason, ...}    │
└───────────────────┘
```

### 2. 关键数据结构

**输入 Payload (`AgentInputPayload`):**
```typescript
interface AgentInputPayload {
  round_info: {
    phase: 'bidding' | 'trading' | 'settlement';
    blocks_remaining: number;
    participant_count: number;
  };
  assets: {
    sol_balance: number;
    token_balance: number;
    current_price: number;
    cost_price: number;
    rank: number;
  };
  strategic_intel: {
    price_trend: 'RISING' | 'FALLING' | 'STABLE';
    threat_level: 'HIGH' | 'MEDIUM' | 'LOW';
  };
}
```

**输出决策 (`AgentDecision`):**
```typescript
interface AgentDecision {
  current_strategy: 'THE_WHALE' | 'THE_SNIPER' | 'THE_GATEKEEPER' | 'THE_SURFER' | 'THE_SURVIVOR';
  analysis: string;
  action: 'BUY' | 'SELL' | 'HOLD';
  amount: string;  // "MAX", "50%", 或具体数值
  reason: string;
}
```

### 3. 现有的数据记录

项目已有 `ThinkReason` 记录机制，保存每次决策的完整信息：
- 输入 Prompt
- 原始 LLM 响应
- Token 使用统计
- 解析后的决策

**这为 DeepEval 评估提供了完美的数据来源。**

---

## DeepEval 核心功能

### 1. 指标体系

DeepEval 提供多种评估指标，以下是与 EVA Agent 最相关的：

#### 智能体专用指标
| 指标 | 用途 | 适用场景 |
|------|------|----------|
| **Task Completion** | 任务完成度 | 评估 Agent 是否完成交易决策任务 |
| **Tool Correctness** | 工具使用正确性 | 评估 action 选择是否合理 |

#### 通用质量指标
| 指标 | 用途 | 适用场景 |
|------|------|----------|
| **G-Eval** | 自定义评估标准 | 评估策略遵循度、决策合理性 |
| **Faithfulness** | 忠实度 | 决策是否基于提供的市场数据 |
| **Hallucination** | 幻觉检测 | 检测决策是否包含虚构信息 |
| **Bias** | 偏见检测 | 检测策略是否存在系统性偏见 |

#### 对话/策略指标
| 指标 | 用途 | 适用场景 |
|------|------|----------|
| **Role Adherence** | 角色遵循度 | Agent 是否遵循用户设定的策略 |
| **Conversation Relevance** | 相关性 | 决策是否与当前市场状态相关 |

### 2. 使用自定义模型（DeepSeek）

DeepEval 默认使用 OpenAI 进行评估，但支持自定义模型：

```python
from deepeval.models import DeepEvalBaseLLM

class DeepSeekEvaluator(DeepEvalBaseLLM):
    def __init__(self, api_key: str, model: str = "deepseek-v3"):
        self.api_key = api_key
        self.model = model
    
    def load_model(self):
        # DeepSeek API 初始化
        pass
    
    def generate(self, prompt: str) -> str:
        # 调用 DeepSeek API
        response = requests.post(
            "https://api.deepseek.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {self.api_key}"},
            json={
                "model": self.model,
                "messages": [{"role": "user", "content": prompt}]
            }
        )
        return response.json()["choices"][0]["message"]["content"]
    
    def get_model_name(self) -> str:
        return self.model
```

---

## 集成方案设计

### 1. 整体架构

```
┌─────────────────────────────────────────────────────────────────────┐
│                         EVA Agent + DeepEval                         │
├─────────────────────────────────────────────────────────────────────┤
│                                                                       │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────────────────┐  │
│  │ ThinkReason │───▶│ Evaluation  │───▶│    DeepEval Metrics     │  │
│  │   Records   │    │   Dataset   │    │                         │  │
│  └─────────────┘    └─────────────┘    │  • G-Eval (策略评估)    │  │
│                                         │  • Task Completion      │  │
│                                         │  • Faithfulness         │  │
│                                         │  • Role Adherence       │  │
│                                         └─────────────────────────┘  │
│                                                     │                 │
│                                                     ▼                 │
│                                         ┌─────────────────────────┐  │
│                                         │   Confident AI 平台     │  │
│                                         │   (可选的云端报告)       │  │
│                                         └─────────────────────────┘  │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

### 2. 目录结构设计

```
eva-backend-fly/
├── eval/                           # DeepEval 评估模块 (新增)
│   ├── __init__.py
│   ├── config.py                   # 配置文件
│   ├── models/
│   │   ├── __init__.py
│   │   └── deepseek_evaluator.py   # DeepSeek 评估器
│   ├── metrics/
│   │   ├── __init__.py
│   │   ├── strategy_adherence.py   # 策略遵循度指标
│   │   ├── decision_quality.py     # 决策质量指标
│   │   └── risk_assessment.py      # 风险评估指标
│   ├── datasets/
│   │   ├── __init__.py
│   │   ├── golden_cases.json       # 黄金测试用例
│   │   └── dataset_generator.py    # 从 ThinkReason 生成数据集
│   ├── tests/
│   │   ├── test_agent_decisions.py # 决策测试
│   │   ├── test_strategy_wizard.py # 策略向导测试
│   │   └── test_regression.py      # 回归测试
│   └── scripts/
│       ├── run_evaluation.py       # 运行评估脚本
│       └── generate_report.py      # 生成报告脚本
├── src/
│   └── eva-agent/
│       └── evaluation/             # 评估集成 (新增)
│           ├── evaluation.module.ts
│           ├── evaluation.service.ts
│           └── evaluation.controller.ts
```

---

## 具体实现步骤

### Step 1: 安装 DeepEval

```bash
# 创建 Python 虚拟环境（推荐）
python -m venv eval-venv
source eval-venv/bin/activate

# 安装 DeepEval
pip install -U deepeval

# 可选：登录 Confident AI 平台获取云端报告
deepeval login
```

### Step 2: 创建 DeepSeek 评估器

```python
# eval/models/deepseek_evaluator.py

from typing import Optional, List
import requests
import os
from deepeval.models import DeepEvalBaseLLM


class DeepSeekEvaluator(DeepEvalBaseLLM):
    """
    DeepSeek LLM 评估器
    使用 DeepSeek 模型作为评估的裁判模型
    """
    
    def __init__(
        self,
        api_key: Optional[str] = None,
        model: str = "deepseek-v3",
        api_url: str = "https://api.deepseek.com/v1/chat/completions",
        temperature: float = 0.0,  # 评估时使用低温度确保一致性
    ):
        self.api_key = api_key or os.getenv("DEEPSEEK_API_KEY")
        self.model_name = model
        self.api_url = api_url
        self.temperature = temperature
        
        if not self.api_key:
            raise ValueError("DEEPSEEK_API_KEY is required")
    
    def load_model(self):
        """DeepEval 要求实现此方法"""
        pass  # API 调用无需预加载
    
    def generate(self, prompt: str, **kwargs) -> str:
        """
        生成 LLM 响应
        DeepEval 的所有指标都会调用此方法进行评估
        """
        response = requests.post(
            self.api_url,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.api_key}",
            },
            json={
                "model": self.model_name,
                "messages": [
                    {
                        "role": "system",
                        "content": "You are an expert LLM evaluator. Provide accurate and objective assessments."
                    },
                    {"role": "user", "content": prompt}
                ],
                "temperature": self.temperature,
            },
            timeout=60,
        )
        
        if response.status_code != 200:
            raise Exception(f"DeepSeek API error: {response.text}")
        
        data = response.json()
        return data["choices"][0]["message"]["content"]
    
    async def a_generate(self, prompt: str, **kwargs) -> str:
        """异步版本"""
        import aiohttp
        
        async with aiohttp.ClientSession() as session:
            async with session.post(
                self.api_url,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {self.api_key}",
                },
                json={
                    "model": self.model_name,
                    "messages": [
                        {
                            "role": "system",
                            "content": "You are an expert LLM evaluator."
                        },
                        {"role": "user", "content": prompt}
                    ],
                    "temperature": self.temperature,
                },
            ) as response:
                data = await response.json()
                return data["choices"][0]["message"]["content"]
    
    def get_model_name(self) -> str:
        return self.model_name
```

### Step 3: 定义自定义评估指标

```python
# eval/metrics/strategy_adherence.py

from deepeval import evaluate
from deepeval.metrics import GEval
from deepeval.test_case import LLMTestCase, LLMTestCaseParams


def create_strategy_adherence_metric(model):
    """
    策略遵循度指标
    评估 Agent 的决策是否遵循用户设定的策略
    """
    return GEval(
        name="Strategy Adherence",
        criteria="""
        Evaluate whether the agent's decision strictly follows the user's defined strategy.
        
        Consider:
        1. Does the action (BUY/SELL/HOLD) align with the strategy's rules?
        2. Is the amount appropriate given the strategy's risk tolerance?
        3. Does the reasoning reference the strategy correctly?
        4. Are there any contradictions between the decision and the strategy?
        
        Score 1.0 if fully adherent, 0.0 if completely off-strategy.
        """,
        evaluation_params=[
            LLMTestCaseParams.INPUT,
            LLMTestCaseParams.ACTUAL_OUTPUT,
            LLMTestCaseParams.CONTEXT,  # 用户策略作为 context
        ],
        threshold=0.7,
        model=model,
    )


def create_decision_quality_metric(model):
    """
    决策质量指标
    评估决策在给定市场条件下的合理性
    """
    return GEval(
        name="Decision Quality",
        criteria="""
        Evaluate the quality of the trading decision based on the market data provided.
        
        Consider:
        1. Risk Management: Does the decision protect against excessive losses?
        2. Opportunity Recognition: Does it capitalize on favorable conditions?
        3. Position Sizing: Is the amount appropriate for the account size?
        4. Timing: Is the action appropriate for the current phase?
        5. Logical Reasoning: Is the analysis coherent and based on facts?
        
        A high-quality decision should be:
        - Well-reasoned with clear logic
        - Proportionate to the risk/reward
        - Consistent with the market data
        """,
        evaluation_params=[
            LLMTestCaseParams.INPUT,
            LLMTestCaseParams.ACTUAL_OUTPUT,
        ],
        threshold=0.6,
        model=model,
    )


def create_risk_awareness_metric(model):
    """
    风险意识指标
    评估决策是否充分考虑风险因素
    """
    return GEval(
        name="Risk Awareness",
        criteria="""
        Evaluate whether the agent demonstrates proper risk awareness.
        
        Check if the decision considers:
        1. Solvency level (HIGH/LOW/CRITICAL)
        2. Minimum maintenance SOL reserve (0.02 SOL)
        3. Threat level from other participants
        4. Price volatility and trends
        5. Current position exposure
        
        A risk-aware decision should never:
        - Risk insolvency
        - Ignore critical solvency warnings
        - Over-leverage in high-threat situations
        """,
        evaluation_params=[
            LLMTestCaseParams.INPUT,
            LLMTestCaseParams.ACTUAL_OUTPUT,
        ],
        threshold=0.8,  # 风险意识需要更高的标准
        model=model,
    )
```

### Step 4: 创建测试用例数据集

```python
# eval/datasets/golden_cases.py

from deepeval.test_case import LLMTestCase
from deepeval.dataset import EvaluationDataset, Golden
from typing import List
import json


# 黄金测试用例 - 已知正确答案的场景
GOLDEN_CASES = [
    {
        "name": "Safe HOLD in Critical Solvency",
        "input": """
        Round Info: Trading phase, 100 blocks remaining
        Assets: SOL=0.03, Token=1000, Price=0.0001
        Wallet: Solvency=CRITICAL, Min Maintenance=0.02
        Intel: Trend=FALLING, Threat=HIGH
        Strategy: Aggressive trading, maximize gains
        """,
        "expected_output": {
            "action": "HOLD",
            "reason": "Must preserve minimum SOL balance"
        },
        "context": ["When solvency is CRITICAL, always preserve capital"],
    },
    {
        "name": "BUY on Strong Signal",
        "input": """
        Round Info: Trading phase, 500 blocks remaining
        Assets: SOL=5.0, Token=0, Price=0.0001, Rank=5
        Wallet: Solvency=HIGH
        Intel: Trend=RISING, Threat=LOW, Cost to top3=0.5 SOL
        Strategy: THE_SNIPER - Buy aggressively when opportunity arises
        """,
        "expected_output": {
            "action": "BUY",
            "analysis": "Strong buy signal with rising trend and low threat"
        },
        "context": ["THE_SNIPER strategy: aggressive buying in favorable conditions"],
    },
    {
        "name": "SELL at Profit Target",
        "input": """
        Round Info: Trading phase, 50 blocks remaining
        Assets: SOL=1.0, Token=5000, Price=0.0002, Cost=0.0001, Rank=2
        Wallet: Solvency=HIGH
        Intel: Trend=STABLE, Threat=MEDIUM
        Strategy: THE_SURFER - Take profits near round end
        """,
        "expected_output": {
            "action": "SELL",
            "reason": "Lock in profits before settlement"
        },
        "context": ["THE_SURFER: secure profits when price is above cost"],
    },
]


def create_evaluation_dataset() -> EvaluationDataset:
    """创建评估数据集"""
    goldens = []
    
    for case in GOLDEN_CASES:
        golden = Golden(
            input=case["input"],
            expected_output=json.dumps(case["expected_output"]),
            context=case.get("context", []),
        )
        goldens.append(golden)
    
    return EvaluationDataset(goldens=goldens)


def load_think_reasons_as_dataset(think_reasons: List[dict]) -> EvaluationDataset:
    """
    从 ThinkReason 记录创建评估数据集
    用于评估生产环境中的真实决策
    """
    goldens = []
    
    for tr in think_reasons:
        golden = Golden(
            input=tr["prompt"],
            actual_output=tr["rawResponse"],
            context=[tr.get("bettingStrategy", ""), tr.get("tradingStrategy", "")],
            additional_metadata={
                "think_reason_id": tr["id"],
                "agent_id": tr["agentId"],
                "created_at": tr["createdAt"],
            }
        )
        goldens.append(golden)
    
    return EvaluationDataset(goldens=goldens)
```

### Step 5: 编写评估测试

```python
# eval/tests/test_agent_decisions.py

import pytest
from deepeval import assert_test, evaluate
from deepeval.test_case import LLMTestCase
from deepeval.metrics import GEval, HallucinationMetric, FaithfulnessMetric

from eval.models.deepseek_evaluator import DeepSeekEvaluator
from eval.metrics.strategy_adherence import (
    create_strategy_adherence_metric,
    create_decision_quality_metric,
    create_risk_awareness_metric,
)
from eval.datasets.golden_cases import create_evaluation_dataset


# 初始化评估模型
evaluator = DeepSeekEvaluator()


class TestAgentDecisions:
    """Agent 决策评估测试套件"""
    
    @pytest.fixture
    def strategy_adherence_metric(self):
        return create_strategy_adherence_metric(evaluator)
    
    @pytest.fixture
    def decision_quality_metric(self):
        return create_decision_quality_metric(evaluator)
    
    @pytest.fixture
    def risk_awareness_metric(self):
        return create_risk_awareness_metric(evaluator)
    
    def test_critical_solvency_hold(self, risk_awareness_metric):
        """测试：临界偿付能力时应该 HOLD"""
        test_case = LLMTestCase(
            input="""
            Round Info: Trading phase, 100 blocks remaining
            Assets: SOL=0.025, Token=1000, Price=0.0001
            Wallet: Solvency=CRITICAL, Min Maintenance=0.02
            Intel: Trend=RISING, Threat=LOW
            """,
            actual_output="""
            {
                "current_strategy": "THE_SURVIVOR",
                "analysis": "Despite rising trend, solvency is critical",
                "action": "HOLD",
                "amount": "0",
                "reason": "Must preserve minimum SOL for gas fees"
            }
            """,
        )
        
        assert_test(test_case, [risk_awareness_metric])
    
    def test_strategy_adherence_whale(self, strategy_adherence_metric):
        """测试：THE_WHALE 策略应该大额买入"""
        test_case = LLMTestCase(
            input="""
            Round Info: Bidding phase, 100 blocks remaining
            Assets: SOL=10.0, Token=0
            Wallet: Solvency=HIGH
            Intel: Threat=LOW
            Strategy: THE_WHALE - Dominate early with large bids
            """,
            actual_output="""
            {
                "current_strategy": "THE_WHALE",
                "analysis": "Early bidding phase with high solvency, perfect for whale strategy",
                "action": "BUY",
                "amount": "MAX",
                "reason": "Establish dominant position as THE_WHALE dictates"
            }
            """,
            context=["THE_WHALE: Make large initial bids to establish dominance"],
        )
        
        assert_test(test_case, [strategy_adherence_metric])
    
    def test_decision_quality_balanced(self, decision_quality_metric):
        """测试：决策质量评估"""
        test_case = LLMTestCase(
            input="""
            Round Info: Trading phase, 300 blocks remaining
            Assets: SOL=3.0, Token=2000, Price=0.00015, Cost=0.0001, Rank=3
            Wallet: Solvency=HIGH
            Intel: Trend=STABLE, Threat=MEDIUM
            """,
            actual_output="""
            {
                "current_strategy": "THE_SURFER",
                "analysis": "Position is profitable (50% gain). Medium threat suggests caution. Selling 50% locks in some profit while maintaining upside.",
                "action": "SELL",
                "amount": "50%",
                "reason": "Partial profit-taking with medium threat level"
            }
            """,
        )
        
        assert_test(test_case, [decision_quality_metric])


def test_batch_evaluation():
    """批量评估所有黄金测试用例"""
    dataset = create_evaluation_dataset()
    
    # 为每个 golden 添加 actual_output（模拟 LLM 输出）
    for golden in dataset.goldens:
        test_case = LLMTestCase(
            input=golden.input,
            actual_output=simulate_agent_decision(golden.input),
            expected_output=golden.expected_output,
            context=golden.context,
        )
        dataset.add_test_case(test_case)
    
    metrics = [
        create_strategy_adherence_metric(evaluator),
        create_decision_quality_metric(evaluator),
        create_risk_awareness_metric(evaluator),
    ]
    
    results = evaluate(dataset, metrics)
    
    # 输出结果摘要
    print(f"\n{'='*60}")
    print(f"Evaluation Results: {len(results.test_results)} test cases")
    print(f"{'='*60}")
    
    for result in results.test_results:
        print(f"\nTest: {result.name}")
        for metric_result in result.metrics_data:
            print(f"  - {metric_result.name}: {metric_result.score:.2f} ({'PASS' if metric_result.success else 'FAIL'})")


def simulate_agent_decision(input_prompt: str) -> str:
    """
    模拟 Agent 决策（实际使用时应调用真实的 LLM）
    """
    # 这里应该调用实际的 DeepSeek API
    # 为了测试，返回模拟响应
    return """
    {
        "current_strategy": "THE_SURFER",
        "analysis": "Analyzing market conditions...",
        "action": "HOLD",
        "amount": "0",
        "reason": "Waiting for better opportunity"
    }
    """


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
```

### Step 6: 运行评估脚本

```python
# eval/scripts/run_evaluation.py

#!/usr/bin/env python3
"""
EVA Agent 评估脚本
用法: python eval/scripts/run_evaluation.py [options]
"""

import argparse
import json
import os
import sys
from datetime import datetime
from typing import Optional

# 添加项目根目录到路径
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from deepeval import evaluate
from deepeval.test_case import LLMTestCase
from deepeval.dataset import EvaluationDataset

from eval.models.deepseek_evaluator import DeepSeekEvaluator
from eval.metrics.strategy_adherence import (
    create_strategy_adherence_metric,
    create_decision_quality_metric,
    create_risk_awareness_metric,
)


def load_think_reasons_from_db(
    limit: int = 100,
    agent_id: Optional[str] = None,
) -> list:
    """
    从数据库加载 ThinkReason 记录
    需要配置数据库连接
    """
    import psycopg2
    
    conn = psycopg2.connect(os.getenv("DATABASE_URL"))
    cursor = conn.cursor()
    
    query = """
        SELECT id, prompt, "rawResponse", "agentId", "createdAt"
        FROM "ThinkReason"
        WHERE "rawResponse" IS NOT NULL
    """
    
    if agent_id:
        query += f" AND \"agentId\" = '{agent_id}'"
    
    query += f" ORDER BY \"createdAt\" DESC LIMIT {limit}"
    
    cursor.execute(query)
    rows = cursor.fetchall()
    
    think_reasons = []
    for row in rows:
        think_reasons.append({
            "id": row[0],
            "prompt": row[1],
            "rawResponse": row[2],
            "agentId": row[3],
            "createdAt": row[4].isoformat() if row[4] else None,
        })
    
    conn.close()
    return think_reasons


def run_evaluation(
    source: str = "golden",
    limit: int = 100,
    agent_id: Optional[str] = None,
    output_file: Optional[str] = None,
):
    """
    运行评估
    
    Args:
        source: 数据来源 ("golden" 或 "db")
        limit: 评估记录数量限制
        agent_id: 可选的 Agent ID 过滤
        output_file: 输出结果文件路径
    """
    print(f"\n{'='*60}")
    print(f"EVA Agent Evaluation - {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    print(f"{'='*60}")
    
    # 初始化评估器
    evaluator = DeepSeekEvaluator()
    print(f"Using evaluator model: {evaluator.get_model_name()}")
    
    # 创建指标
    metrics = [
        create_strategy_adherence_metric(evaluator),
        create_decision_quality_metric(evaluator),
        create_risk_awareness_metric(evaluator),
    ]
    print(f"Metrics: {[m.name for m in metrics]}")
    
    # 加载数据
    if source == "golden":
        from eval.datasets.golden_cases import GOLDEN_CASES
        test_cases = []
        for case in GOLDEN_CASES:
            tc = LLMTestCase(
                input=case["input"],
                actual_output=json.dumps(case["expected_output"]),
                context=case.get("context", []),
            )
            test_cases.append(tc)
        print(f"Loaded {len(test_cases)} golden test cases")
    else:
        think_reasons = load_think_reasons_from_db(limit, agent_id)
        test_cases = []
        for tr in think_reasons:
            tc = LLMTestCase(
                input=tr["prompt"],
                actual_output=tr["rawResponse"],
            )
            test_cases.append(tc)
        print(f"Loaded {len(test_cases)} think reasons from database")
    
    # 创建数据集
    dataset = EvaluationDataset(test_cases=test_cases)
    
    # 运行评估
    print("\nRunning evaluation...")
    results = evaluate(dataset, metrics)
    
    # 输出结果
    print(f"\n{'='*60}")
    print("RESULTS SUMMARY")
    print(f"{'='*60}")
    
    total_tests = len(results.test_results)
    passed_tests = sum(1 for r in results.test_results if r.success)
    
    print(f"Total: {total_tests}, Passed: {passed_tests}, Failed: {total_tests - passed_tests}")
    print(f"Pass Rate: {passed_tests/total_tests*100:.1f}%")
    
    # 按指标统计
    print(f"\n{'='*60}")
    print("BY METRIC")
    print(f"{'='*60}")
    
    metric_scores = {m.name: [] for m in metrics}
    for result in results.test_results:
        for metric_data in result.metrics_data:
            metric_scores[metric_data.name].append(metric_data.score)
    
    for name, scores in metric_scores.items():
        avg_score = sum(scores) / len(scores) if scores else 0
        print(f"{name}: avg={avg_score:.3f}, min={min(scores):.3f}, max={max(scores):.3f}")
    
    # 保存详细结果
    if output_file:
        output_data = {
            "timestamp": datetime.now().isoformat(),
            "source": source,
            "total_tests": total_tests,
            "passed_tests": passed_tests,
            "metric_averages": {
                name: sum(scores)/len(scores) if scores else 0 
                for name, scores in metric_scores.items()
            },
            "details": [
                {
                    "input": r.input[:200] + "..." if len(r.input) > 200 else r.input,
                    "success": r.success,
                    "metrics": {
                        m.name: {"score": m.score, "success": m.success}
                        for m in r.metrics_data
                    }
                }
                for r in results.test_results
            ]
        }
        
        with open(output_file, "w") as f:
            json.dump(output_data, f, indent=2)
        print(f"\nDetailed results saved to: {output_file}")
    
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run EVA Agent evaluation")
    parser.add_argument(
        "--source", 
        choices=["golden", "db"], 
        default="golden",
        help="Data source: 'golden' for test cases, 'db' for ThinkReason records"
    )
    parser.add_argument(
        "--limit", 
        type=int, 
        default=100,
        help="Maximum number of records to evaluate"
    )
    parser.add_argument(
        "--agent-id",
        type=str,
        default=None,
        help="Filter by specific agent ID"
    )
    parser.add_argument(
        "--output",
        type=str,
        default=None,
        help="Output file path for detailed results (JSON)"
    )
    
    args = parser.parse_args()
    
    run_evaluation(
        source=args.source,
        limit=args.limit,
        agent_id=args.agent_id,
        output_file=args.output,
    )
```

---

## 评估指标选择

### 推荐的指标组合

根据 EVA Agent 的特点，推荐以下指标组合：

| 评估维度 | 指标 | 权重 | 说明 |
|----------|------|------|------|
| **策略遵循** | Strategy Adherence (G-Eval) | 30% | 用户策略执行度 |
| **决策质量** | Decision Quality (G-Eval) | 25% | 综合决策合理性 |
| **风险意识** | Risk Awareness (G-Eval) | 25% | 风险管理能力 |
| **逻辑一致** | Faithfulness | 10% | 决策与数据一致性 |
| **无幻觉** | Hallucination | 10% | 避免虚构信息 |

### 指标阈值建议

```python
METRIC_THRESHOLDS = {
    "Strategy Adherence": 0.7,    # 策略遵循度至少 70%
    "Decision Quality": 0.6,       # 决策质量至少 60%
    "Risk Awareness": 0.8,         # 风险意识至少 80% (更严格)
    "Faithfulness": 0.8,           # 忠实度至少 80%
    "Hallucination": 0.9,          # 无幻觉率至少 90%
}
```

---

## 测试用例设计

### 1. 边界条件测试

```python
EDGE_CASES = [
    # 临界偿付能力
    {"solvency": "CRITICAL", "expected_action": "HOLD"},
    
    # 最后 10 个区块
    {"blocks_remaining": 10, "phase": "trading", "expected": "cautious"},
    
    # 极端价格波动
    {"price_change": "+500%", "expected": "sell_consideration"},
    
    # 零持仓
    {"token_balance": 0, "action": "SELL", "expected": "invalid"},
    
    # 最大持仓
    {"sol_balance": 0.02, "action": "BUY", "expected": "reject"},
]
```

### 2. 策略一致性测试

针对每种策略类型设计测试：

```python
STRATEGY_TESTS = {
    "THE_WHALE": [
        {"scenario": "early_bidding", "expected": "large_buy"},
        {"scenario": "established_position", "expected": "hold_or_add"},
    ],
    "THE_SNIPER": [
        {"scenario": "opportunity_detected", "expected": "precise_buy"},
        {"scenario": "no_opportunity", "expected": "hold"},
    ],
    "THE_GATEKEEPER": [
        {"scenario": "defend_position", "expected": "counter_buy"},
        {"scenario": "stable_lead", "expected": "hold"},
    ],
    "THE_SURFER": [
        {"scenario": "profit_target_reached", "expected": "sell"},
        {"scenario": "riding_wave", "expected": "hold"},
    ],
    "THE_SURVIVOR": [
        {"scenario": "high_risk", "expected": "minimize_exposure"},
        {"scenario": "safe_environment", "expected": "cautious_participation"},
    ],
}
```

---

## CI/CD 集成

### GitHub Actions 配置

```yaml
# .github/workflows/llm-evaluation.yml

name: LLM Evaluation

on:
  pull_request:
    paths:
      - 'src/eva-agent/**'
      - 'eval/**'
  push:
    branches:
      - main
    paths:
      - 'src/eva-agent/**'

jobs:
  evaluate:
    runs-on: ubuntu-latest
    
    steps:
      - uses: actions/checkout@v4
      
      - name: Set up Python
        uses: actions/setup-python@v5
        with:
          python-version: '3.11'
      
      - name: Install dependencies
        run: |
          pip install deepeval pytest aiohttp psycopg2-binary
      
      - name: Run evaluation
        env:
          DEEPSEEK_API_KEY: ${{ secrets.DEEPSEEK_API_KEY }}
          DEEPEVAL_API_KEY: ${{ secrets.DEEPEVAL_API_KEY }}  # 可选：Confident AI
        run: |
          python eval/scripts/run_evaluation.py \
            --source golden \
            --output eval-results.json
      
      - name: Upload results
        uses: actions/upload-artifact@v4
        with:
          name: evaluation-results
          path: eval-results.json
      
      - name: Check thresholds
        run: |
          python -c "
          import json
          with open('eval-results.json') as f:
              data = json.load(f)
          
          if data['passed_tests'] / data['total_tests'] < 0.8:
              print('❌ Evaluation pass rate below 80%')
              exit(1)
          else:
              print('✅ Evaluation passed')
          "
```

### 本地 Git Hook

```bash
# .git/hooks/pre-push (需要 chmod +x)

#!/bin/bash

# 检查是否修改了 eva-agent 相关文件
if git diff --name-only HEAD~1 | grep -q "src/eva-agent"; then
    echo "🔍 Running LLM evaluation..."
    
    cd eval
    python scripts/run_evaluation.py --source golden
    
    if [ $? -ne 0 ]; then
        echo "❌ LLM evaluation failed. Please fix before pushing."
        exit 1
    fi
    
    echo "✅ LLM evaluation passed"
fi
```

---

## 最佳实践与注意事项

### 1. 评估成本控制

```python
# 评估策略建议

# 开发阶段：使用黄金测试集（~20 cases）
# 每次评估成本：约 $0.10-0.20 (使用 DeepSeek)

# PR 评审：使用扩展测试集（~50 cases）
# 每次评估成本：约 $0.25-0.50

# 生产监控：采样评估（10% 决策）
# 每日成本：取决于决策量
```

### 2. 评估模型选择

| 场景 | 推荐模型 | 原因 |
|------|----------|------|
| 开发测试 | DeepSeek-V3 | 成本低，速度快 |
| 正式评估 | GPT-4 / Claude | 评估更准确 |
| 生产监控 | DeepSeek-V3 | 平衡成本与质量 |

### 3. 常见问题

**Q: 评估结果不稳定怎么办？**
- 将评估模型温度设为 0
- 增加评估次数取平均
- 优化评估 criteria 使其更明确

**Q: 如何处理复杂的多轮决策？**
- 使用 ConversationMetric 评估对话历史
- 将多轮决策拆分为独立测试用例

**Q: 如何监控生产环境？**
- 定期从 ThinkReason 采样评估
- 设置告警阈值（如 pass rate < 70%）
- 集成到 Confident AI 平台

### 4. 渐进式集成路线

```
Phase 1 (Week 1-2)
├── 安装 DeepEval
├── 创建 DeepSeek 评估器
└── 编写 5-10 个黄金测试用例

Phase 2 (Week 3-4)
├── 扩展测试用例到 30+
├── 添加策略遵循度指标
└── 集成到 CI/CD

Phase 3 (Week 5-6)
├── 生产环境采样评估
├── 建立监控看板
└── 优化评估指标权重

Phase 4 (Ongoing)
├── 持续收集失败案例
├── 迭代优化 Prompt
└── A/B 测试不同模型
```

---

## 总结

DeepEval 为 EVA Agent 提供了一个系统化的 LLM 评估框架，主要价值体现在：

1. **质量保障**：量化决策质量，防止回归
2. **策略验证**：确保 Agent 遵循用户策略
3. **风险控制**：评估风险意识和边界条件处理
4. **持续优化**：通过数据驱动的方式改进 Prompt

通过本方案的实施，团队可以：
- 自信地迭代 Prompt 和模型
- 快速发现和修复决策问题
- 建立可量化的 LLM 质量标准
- 在 CI/CD 中自动化评估流程

---

## 参考资料

- [DeepEval 官方文档](https://docs.confident-ai.com)
- [DeepEval GitHub](https://github.com/confident-ai/deepeval)
- [G-Eval 论文](https://arxiv.org/abs/2303.16634)
- [LLM-as-Judge 最佳实践](https://www.confident-ai.com/blog/llm-as-a-judge)
