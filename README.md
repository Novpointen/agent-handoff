# Agent Handoff

**换模型后，用户撤回的那条指令还在吗？**

在有限的上下文预算里，优先保留用户说过的话和明确引用的回答。可以用零依赖的离线工具复现遗漏，也可以把补丁接入 T3 Code 0.1.17 服务端，在 Codex 与 Antigravity 之间切换时检查交接内容。

**[安装 T3 Code 源码补丁](docs/t3.md)** · 默认关闭。建议先用虚构对话做观察测试。主动启用保护后，目标模型可能收到原本会被省略的历史，包括敏感内容。

[快速开始](#快速开始) · [数据格式与 API](docs/api.md) · [架构](docs/architecture.md) · [同类项目与源码实验](docs/research.md) · [T3 复现](docs/experiment.md)

## 一次容易出错的交接

> 用户　把两份草稿都发出去。<br>
> 助手　A 是公开版，B 是内部版。<br>
> 用户　取消发送，只给我预览 A。<br>
> ……长对话后，切换模型……<br>
> 用户　继续。

如果交接包只保留首尾两条要求，接手方看到的仍是「发出去」。只补回「预览 A」，又可能丢掉 A 的定义。这里将两种缺失分开检查。引用必须由宿主明确提供，程序不会猜「A」的含义。

## 快速开始

使用 Node.js 22 或更高版本。在仓库根目录运行，无需安装依赖、API Key 或 T3 Code。

```sh
node cli.mjs audit 420 examples/snapshot.json examples/dropped.json
```

这个故意删减的候选会以退出码 1 结束。它还在预算内，却同时漏掉一条用户消息和一个引用目标。

```json
{"status":"rejected","issues":["missing_users","missing_targets"],"missingUsers":1,"missingTargets":1,"missingRequired":2,"omitted":3,"kept":1,"bytes":245,"budget":420}
```

从原始快照重建，再交给独立校验器。

```sh
node cli.mjs plan 420 examples/snapshot.json | node cli.mjs audit 420 examples/snapshot.json -
```

结果为 `covered`。420 字节预算内使用了 417 字节，保留两条用户原话和一条被引用的定义。试试 `node cli.mjs report 416 examples/snapshot.json`，差一个字节就会返回 `cannot_fit`。只有显式运行 `plan` 才会输出含原话的候选，请勿把它写入公共日志。

## 工作原理

```mermaid
flowchart LR
  S[授权范围内的原始快照] --> I[索引用户原话与显式引用]
  I --> C{核对最终候选}
  H[宿主筛选后的历史] --> C
  C -->|一致且未超支| Y[报告覆盖结果]
  C -->|内容缺失| R[从原始快照重新规划]
  I --> R
  R -->|放得下| V[复验新候选]
  R -->|放不下| X[报告所需字节和缺口]
```

宿主负责授权、来源真实性、控制消息分类和最终交付。库只检查给定数据。它不访问账户、聊天数据库或网络，不修改现有 Agent 的工具、权限与全局回读规则。

## 用 T3 Code 筛选函数做离线复现

同一份 102 条虚构历史中，T3 Code 0.1.17 筛选函数在 64,000 字节预算下遗漏了 26 条用户消息。本项目按同一宿主成本口径优先保留全部 51 条用户消息和一条明确引用，遗漏为 0。把第一次结果交给原生函数再按 32,000 字节筛选，撤回原文又消失了。这就是为什么需要检查**最后一次筛选后的内容**。

这是单一输入的原文覆盖实验。真实模型是否正确理解、能否少用 Token、是否避免误操作仍待验证。遇到很长的用户输入，本策略可能无法生成候选。[查看完整结果、反例与复现条件](docs/experiment.md)。

```sh
node experiments/replay.mjs
node --test
```

## 发布范围

v0.2.0 包含离线库、CLI、合成样例和[可撤销的 T3 服务端补丁](integrations/t3/)。需要自行启动修改后的服务端。已有桌面应用不会自动生效。补丁只覆盖部分同线程交接，历史原话不授予任何新权限。

提交问题时请使用虚构样例，移除真实对话、项目路径、凭据和工具输出。项目独立维护，与 T3 Code、Codex 和 Antigravity 官方无隶属关系。采用 [MIT](LICENSE) 协议。
