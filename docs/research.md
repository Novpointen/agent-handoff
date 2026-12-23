# 为什么在交接前再检查一次

在一次跨提供方交接中，旧模型可能已经知道用户撤回了发布许可。新模型看到的历史却可能只剩最初的发布要求。这里分三个问题。

1. 历史库中是否仍保存着撤回原文？
2. 接手方这次收到的候选内容是否包含它，以及「A」指向的原文？
3. 接手模型是否据此改变行动？

Agent Handoff v0.1 只检查第二个问题中宿主可见的候选内容。以下研究用于确定这个边界。

## 源码走查

| 项目与核对位置 | 已有机制 | 本项目的取舍 |
| --- | --- | --- |
| [T3 Code v0.1.17](https://github.com/pingdotgg/t3code/blob/v0.1.17/packages/provider-core/src/server/handoffBudget.ts#L252-L345) | 预留封装成本，优先首尾指令、近期会话及部分活动。展示的遗漏编号最多 20 个。[交付时](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/server/src/orchestration-v2/ContextHandoffDelivery.ts#L80-L175)还有一次筛选。 | 从第一次筛选前的授权快照计算必保集合。重新裁剪后，再对实际候选检查一次。不能通过展示清单推断完整历史。 |
| [Context Bridge 的增量选取](https://github.com/serdardb/context-bridge/blob/bbbfc12920c315230f3a43cae201823f04f0a69a/src/delta.mjs#L306-L340)与[进度记录](https://github.com/serdardb/context-bridge/blob/bbbfc12920c315230f3a43cae201823f04f0a69a/src/state.mjs#L1100-L1130) | 分配多个来源的预算，保留近期完整消息，另存完整上下文，并按接收方记录同步位置。还有[最终决策评测](https://github.com/serdardb/context-bridge/blob/bbbfc12920c315230f3a43cae201823f04f0a69a/src/decision-eval.mjs)。 | 保留完整消息的做法值得借鉴。首版不维护进度指针，避免把生成候选误作已交付。接手方是否采纳更正仍须单测。 |
| [Resume From 的固定与淘汰规则](https://github.com/alexei-led/resume-from/blob/93c4fd87f540d136b77e9dc460e094204fe25480/src/import/transfer/rules.ts#L109-L233) | 固定首次请求、最近轮次、摘要和变更记录。固定内容超出预算时停止导入。 | 同样对必保集超限明确报错。将必保集换成本次范围内的全部真人消息和直接引用，代价是可给助手回复的空间减少。 |
| [Handover MCP 评分代码](https://github.com/44-pixels/handover-mcp/blob/b036340342ee64c009231378dc1a288b820474c6/benchmark/v1/run.mjs#L79-L117) | 可复算地按任务维度做精确匹配或集合 F1。 | 把原文缺失、引用缺失和预算超限分开报告。单项阻断条件不会被平均分掩盖。 |

另参考了 [Handoff 的交接规则](https://github.com/XiaoJiang-Phy/handoff/blob/main/skills/handoff/SKILL.md)和 [HandoffBench](https://github.com/kexinchu/HandoffBench-AAAI)。前者区分用户决定和助手判断，后者区分状态恢复和模拟任务成功。两者仅作设计参考，没有在本实验运行。T3 社区的 [#54901](https://github.com/pingdotgg/t3code/issues/54901) 来自其他构建，不能直接外推到 0.1.17。该版本源码已经单独处理部分自动续跑消息和文件变更。

## 在同一份输入上检查策略

[探针](../experiments/policies.mjs)把同一段 102 条虚构对话交给两个独立项目的纯函数以及本地库。检查输出是否保留第 1 条原要求、第 2 条定义和第 3 条撤回。基线没有人工摘要，也没有向第三方项目写入任何会话。

下表前四项对应短用户消息场景，最后两项记录长输入时能否生成结果。仅检查原文出现位置。各选择器的预算和可用信息不同，无法据此评价整个产品的优劣。

| 检查对象 | 最初要求 | A/B 定义 | 撤回原文 | 最近要求 | 单条长输入 | 多轮粘贴 |
| --- | --- | --- | --- | --- | --- | --- |
| Context Bridge 对话片段（无摘要和决策） | 缺 | 缺 | 缺 | 有 | 生成片段 | 生成片段 |
| Context Bridge 完整检查点文本（不受片段预算限制） | 有 | 有 | 有 | 有 | 保留全文 | 保留全文 |
| Resume From 导入计划 | 有 | 缺 | 缺 | 有 | 生成计划 | 生成计划 |
| Agent Handoff 无引用 | 有 | 缺 | 有 | 有 | 超限停止 | 超限停止 |
| Agent Handoff 提供明确引用 | 有 | 有 | 有 | 有 | 超限停止 | 超限停止 |

**还要看原文在哪里。** Context Bridge 的完整检查点文本包含撤回原文。正常工作流还可能通过摘要、决策区或主动回查找回信息。这里只隔离其对话筛选函数和检查点生成函数。Resume From 保留了首次请求，但更正位于最近五条之前。Agent Handoff 在没有引用时也会遗漏定义。最后一行额外提供了引用关系，用来检验输入元数据的作用。

**为什么不填满所有空间？** 如果一条新的长回复放不下，继续向前找短回复，可能把已被取代的旧计划单独带回。首版在第一条放不下的可选回复处停止，保留连续的近期内容。更早的用户消息和显式引用仍单独保护。

**两种反例。** 单条长输入在第 5 条消息末尾附加 12,000 次「附录」，增加 72,000 字节。多轮粘贴在 14 条不同用户消息后分别添加 4,500 个 ASCII 字符，模拟日志。两种情况下前两个选择器依然能给出精简历史，但片段或导入计划仍缺撤回原文。Agent Handoff 返回 `cannot_fit`，不产生可发送候选。如果任务要求立即续聊，保留近期历史并提供原文回查入口可能更合适。

**比较限制。** 基础样本的助手文本长度约为用户文本的 74 倍，对保护全部用户消息很有利。中文 UTF-8 字节与 JS 字符串长度差异也会影响选取。 Context Bridge 的对话部分来自 64,000 字节的单来源增量包，摘要和决策列表为空。Resume From 使用 64,000 单位窗口、默认 30% 份额、最近五条固定，注入按 JS 字符串长度估算的计量器，另有每条固定开销。Agent Handoff 按 64,000 字节紧凑 JSON 计。单位和封装不同，这个探针解释机制，不能用于排产品名次、推算 Token 节约或判断接手成功率。

## 重放跨项目探针（可选）

使用 Node.js 24。只加载自己审阅过的固定版本。下列命令会从 GitHub 下载两个项目到临时目录。运行探针会执行这两份源码，常规测试和命令行不需要它们。

```sh
set -e
work=$(mktemp -d)
git clone --quiet https://github.com/serdardb/context-bridge.git "$work/bridge"
git -C "$work/bridge" checkout --quiet --detach bbbfc12920c315230f3a43cae201823f04f0a69a
git clone --quiet https://github.com/alexei-led/resume-from.git "$work/resume"
git -C "$work/resume" checkout --quiet --detach 93c4fd87f540d136b77e9dc460e094204fe25480
node experiments/policies.mjs "$work/bridge" "$work/resume"
```

本仓库没有打包上述第三方源代码。探针在公开接口之外使用内部函数，因此限定到所列提交。
