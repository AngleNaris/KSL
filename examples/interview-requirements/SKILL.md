---
name: interview-requirements
description: 将客户访谈文本整理成可回查原话的产品需求清单，区分明确要求、客户建议与整理者推断。
---

# 客户访谈需求清单

用户下次只需说“把这份访谈整理成需求清单”，并给出访谈文本或文件。如果给的是聊天中的原文，把它按原分行保存成 UTF-8 文本。逐字转录、润色现有清单或制作新 Skill 另走对应流程。

1. 在工作包外准备 `input.json`，例如 `{"goal":"把这份访谈整理成需求清单","source":"访谈.txt"}`。源路径相对该 JSON。取一个尚不存在的运行目录 `RUN`。使用 Node.js 18+，从本 Skill 目录执行 `node scripts/run.mjs start RUN input.json`，再执行 `node scripts/run.mjs step RUN index`。
2. 读取 `RUN/index.json` 全文。以用户目标为范围，保留发言人、确定程度和限制条件。只将清楚表达的硬要求分为 `requirement`；愿望、试探性想法放 `suggestion`；整理者根据原文作出的推断放 `inference`。分别引用支持该条的原话，删去没有依据的推断。将结果写到 `RUN/items.json`。每条至少一处来源，跨行依据逐行列出。例如：

   ```json
   {"items":[{"kind":"suggestion","summary":"客户希望尝试导出 CSV。","sources":[{"line":3}]}]}
   ```

   在索引里选好来源，只填行号即可。导出工具从索引带出该行原话和链接。要只引某个片段时，可写 `{"line":3,"quote":"最好能导出 CSV"}`，工具会核对该片段。没有相关事项时写 `{"items":[],"emptyReason":"结合本次范围说明原因"}`，并在自省时反查原文。
3. 执行 `node scripts/run.mjs step RUN extract`。程序回查每个行号和引文，再生成分组报告 `RUN/requirements.md`，报告内的来源链接指向带原始行号的发言。失败时按提示改草稿并重跑；源文件变动要先重建索引。
4. 每次收尾都执行 `node scripts/run.mjs finish RUN`。当前 Agent 按请求实际阅读原文、草稿和报告，从原文反查遗漏、从报告反查是否夸大。按[回调约定](callback.md)把观察和证据写入 JSON，执行 `node scripts/run.mjs reply RUN RECEIPT.json`。语义走偏就回 `extract` 改条目；索引依据变更就回 `index`。得到 `complete` 后交付 `RUN/requirements.md`；受阻时也要自省，再说明缺口。

[工作规格](spec.json)保存条款、步骤关系与当前版本必答的自省问题。
