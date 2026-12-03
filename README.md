# KSL · Kasidia's Skills Law

KSL 把一项反复要做的工作设计成可独立使用的 Agent Skill。作者从用户原话提炼流程与验收标准，为费力的步骤设计工具，再把程序化检查与每次必经的 AI 自省接到工作入口。下次使用者只需给业务输入。

## 安装和调用

需要 Node.js 18 或更高版本，以及该私有仓库的读取权限。在希望使用 KSL 的项目根目录执行：

```sh
git clone https://github.com/AngleNaris/KSL.git .agents/skills/kasidia-skills-law
```

在该项目的新 Agent 会话中可以这样调用：

> 用 $kasidia-skills-law 做一个把客户访谈整理成产品需求清单的 Skill。每条能回到原话，客户建议和整理者推断分开。

Agent 使用 [SKILL.md](SKILL.md) 制作工作包。只需要 Spec 时，也可以在请求中直接说明。制作运行和生成的目标包都应放在 KSL 安装目录之外。

## 一个工具怎样帮上忙

[访谈样板](examples/interview-requirements/SKILL.md)让整理者在索引中选定来源行。导出工具自动带出原话、发言人及报告内的跳转链接。程序检查能拦下不存在的来源行，Agent 自省则核对“客户希望”有没有被写成“客户要求”。全部检查通过时，工作流仍会发出自省请求。

## 验证

在本仓库根目录运行：

```sh
node --test tests/workflow.test.mjs
```

运行器和测试均使用 Node.js 标准库。[设计规范](SPEC.md)解释四项设计责任；[制作格式](references/authoring.md)和[回调约定](references/callback.md)给出可执行包的输入与回执格式。
