# 接入离线校验器

适用于已能提供可信、有序、单一范围消息的宿主。两份输入必须来自不同阶段。保留首次筛选前的来源快照，用最终候选调用 `audit`。如果把已经裁剪的候选同时当作快照，检查将无法发现之前的丢失。

## 函数

```js
import { readFileSync } from 'node:fs';
import { plan, audit } from './src/handoff.mjs';

const source = JSON.parse(readFileSync('examples/snapshot.json', 'utf8'));
const result = plan(source, 420);
if (result.status === 'planned') {
  const final = structuredClone(result.packet);
  final.messages.splice(1, 1); // 模拟另一轮裁剪误删 A/B 的定义
  console.log(audit(source, final, 420)); // rejected，missingTargets 为 1
}
```

- `plan(source, budget)` 返回 `{status: 'planned', packet, report, requiredBytes}`，或只返回失败原因及可用数字。仅在成功时才有候选内容。
- `audit(source, packet, budget)` 可以独立检查其他选择器产生的规范化结果。有效输出为 `covered`，允许省去未引用的助手记录。只有在宿主提供的当前来源、目标和预算均有效时，才有理由采信报告。
- `bytes` 按 Node.js 对 `JSON.stringify(packet)` 的 UTF-8 字节数计算，包含范围和引用，排除 CLI 末尾换行。和输入文件的缩进、网络帧、T3 封装、Token 数无直接换算关系。

## 输入约定

[完整示例](../examples/snapshot.json)同时给出来源和候选的字段形状。仅接受普通 JSON 数据，宿主须在解析前排除重复键、在规范化前处理附件、转义和来源权限。未知字段会导致检查失败，避免把额外内容混入候选。

| 字段 | 约定 |
| --- | --- |
| `scope` | 环境 `environment`、线程 `threadId`、分支 `branch`、版本 `revision`、交接编号 `handoffId`、含提供方的目标会话 `targetSession`，均为非空字符串。版本须绑定有权移交的消息区间、内容及引用，变更时更换。 |
| `messages` | 按源顺序排列，来源至少一条。每条有唯一非空字符串 `itemId`、与范围一致的 `threadId`、角色 `role` 和字符串 `text`。宿主须提供完整、已安全转义的历史文本。 |
| `role` | `user` 为真人消息，`assistant` 为助手文本，`control` 为宿主明确标记的控制或自动续跑记录。控制记录不进入候选。不能仅凭文本推断角色。 |
| `references` | `[{from, to}]`，起点是用户原话，终点是更早且非控制的同范围消息。无链接填空数组。重复边返回 `duplicate_reference`。保留原始边及顺序。不沿引用跨线程取数，也不猜测隐式指代。 |

除必保原文外，按从近到远尝试加入放得下的完整助手消息，最后恢复原始顺序。遇到第一条放不下的可选助手消息就停止回填。更早的必保原文仍会保留。紧凑 JSON 规划只需常数次遍历，不逐次重打包。输入及输出应都能放入内存。

## 结果与命令行

```sh
node cli.mjs report 420 examples/snapshot.json
node cli.mjs plan 420 examples/snapshot.json | node cli.mjs audit 420 examples/snapshot.json -
node cli.mjs audit 420 examples/snapshot.json examples/dropped.json
```

最后一条故意返回退出码 1。只有 `plan` 成功时向标准输出写入含原话的 JSON 包，失败时诊断走标准错误。其余命令只输出数字与状态码。`-` 表示从标准输入读 JSON。请先用虚构数据试跑，避免将交接包导入日志或版本库。

| 状态或原因 | 处理 |
| --- | --- |
| `no_user_messages` | 范围内没有真人消息，无法验证用户原话。检查来源和角色标注。 |
| `covered` / `planned` | 候选满足文本策略。不能作为权限、送达或模型理解的证明。 |
| `cannot_fit` / `over_budget` | 前者表示必保集合已放不下，后者表示实际候选超限。先重新规划，仍超限则调整预算或由宿主明确缩小授权区间。 |
| `missing_users` / `missing_targets` | 原话或引用目标缺失、被改动。按不同 ID 计数，同一条被引用的用户消息可能同时计入两类。总数 `missingRequired` 按 ID 去重。`omitted` 为未入包的非控制消息数。 |
| `unresolved_reference` / `references_changed` | 来源引用无法核实，或候选丢失、改变了引用关系。 |
| `scope_changed` | 目标、版本或范围不同，丢弃旧计划，重新取得可信快照。 |
| `message_changed` / `unexpected_message` / `duplicate_message` / `out_of_order` | 逐条核对原文、归属、唯一性与顺序。结构错误可提前返回，不能把未报告的项目视作通过。 |

退出码 0 表示通过，1 表示候选不合格或无法规划，2 表示用法、读取、来源格式或预算参数错误。缺失来源、伪造标签、错误版本管理、校验后再次裁剪和下游模型压缩都需要在宿主侧单独防范。
