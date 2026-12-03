# 制作格式

## 调查工作和现成资源

在 `start` 之后写 `RUN/discovery.json`，再执行 `step RUN discover`。下面是把会议记录做成待办清单的例子。假设委托人给了这段会议摘录，输入 JSON 位于项目根目录，KSL 按 README 安装。

```json
{
  "practice": [
    {"source":"委托人提供的会议摘录，陈说「我周五发报价」，林只说「可以找人看看」。","finding":"第一句有负责人和期限。把第二句也分派给林，会让他平白多一项承诺。","affects":"提取后对照原话审查承诺，未确认的负责人留空。"}
  ],
  "resources": [
    {"id":"transcript-index","kind":"asset","file":".agents/skills/kasidia-skills-law/examples/interview-requirements/scripts/hooks.mjs","finding":"sourceLines 在过滤空行前给原文编号。会议和访谈共用分行文本，可以沿用 index 步骤给待办定位。"}
  ]
}
```

`practice` 写实际工作中的观察及它影响的流程、交付或验收判断。`resources` 给每条记录一个本轮唯一的 `id`。读过或试过的现成做法、样板、工具用 `asset`。实际检索仍未找到适用方案时用 `search`，在 `source` 里记下范围和查法，在 `finding` 里写结果。只收集链接还要继续调查。

本地文件用 `file`，相对路径从输入 JSON 所在目录算起，脚本自动记录文件版本。文本可附 `excerpt`，脚本会在文件中核对这段原文。如果要修改的正是作为依据的文件，可以把改前样本或试用结果保存在 RUN，在 `source` 注明原出处，用 `file` 引用留样。

网页、访谈或命令结果用 `source`，写能复查的链接与章节、原话或调用方式。用这类来源支持一项资产时，在 `excerpt` 中附实际读到的短摘录或试用输出。Agent 收尾时按出处复核远程资料的版本、条件和含义。能改变设计且尚未解决的问题写进 `blockingQuestions` 数组，解决后把结论补到记录并移出该数组。材料变动时重读受影响的部分，从 discover 重跑。私有样本和原始记录放在制作运行目录，随包只交付实际可分发的资源和必要的设计说明。

## 编写工作规格

以下是起步样式，按工作的真实依赖增减步骤与条款。每一步给出工作工具、必须已经完成的步骤，以及可从磁盘重新读取的证据名称。把现成 CLI、宿主能力或随包提供的小工具绑定在适配器里。验收工作工具时，用真实输入调用，并让下一步读取输出；仅有工具名称无法证明数据能用。

```json
{
  "id": "meeting-actions",
  "use": {
    "when": "把会议记录中的承诺整理成可分派的待办。",
    "other": "逐字校对会议记录时使用转录校对流程。",
    "inputs": "会议记录的本地路径与本次目标。",
    "example": "把这份会议记录整理成待办，尚未确认的负责人保留为待确认。"
  },
  "steps": [
    {"id":"index","after":[],"tool":"为原文建立稳定的段落定位","evidence":["source","index"]},
    {"id":"extract","after":["index"],"tool":"核对来源并导出清单","evidence":["items","report"]}
  ],
  "workTools": [
    {"step":"index","problem":"整理者反复跳回长记录找同一句发言，容易找错段落。","choice":"reuse","basis":["transcript-index"],"reason":"访谈索引已接受相同的分行文本并保留原始行号，可直接用于会议来源定位。","input":"会议逐字稿","output":"index","usedBy":"extract","accept":"用带行号的摘录填写待办来源，读者能直接找到说话人和原句。"}
  ],
  "rules": [
    {"id":"SOURCE","source":"每条待办要能回到原话","at":"extract","via":"program","accept":"引文出现在指定来源段落","bad":"引文存在但标错了段落"},
    {"id":"PROMISE","source":"只记录承诺","at":"extract","via":"meaning","accept":"建议和考虑中的事项保留其原意","bad":"把可以评估写成承诺交付"}
  ],
  "reflection":{"trigger":"always","reviewer":"current_agent","questions":[
    {"id":"meaning","prompt":"对照原文与报告，哪些承诺已经提取，有无遗漏、虚构责任人或夸大？指出具体段落。","evidence":["source","report"]}
  ]}
}
```

`rules[].via` 取 `program` 或对应的自省问题 ID。条件条款在 `accept` 写清条件，由相应检查按本轮输入判定。`repairStep` 在回执中按实际原因从步骤列表中选择。用户要求的工作漏了要修上游；下游解读超出证据要修下游。改变上游证据会使依赖它的旧完成记录失效。

## 设计与绑定工作工具

在制作器的 `design-tools` 步骤写清最有价值的工作工具。用 `basis` 引用本轮 `resources` 中的 ID，用 `reason` 解释取舍。直接复用（`reuse`）说明哪项能力已经满足输入输出。改造（`adapt`）点明保留与补足的部分。两者都须引用已查阅的资产。新做（`build`）可引用候选资产或有范围的检索记录，说明具体缺口。若已可直接复用，自省应退回不必要的重做决定。

每项工具记录业务难点、正常输入和一条可以拿样例观察的收益。`output` 是生产步骤的真实证据键。`usedBy` 指依赖该产物的后续步骤，直接交给用户时填 `$delivery`。工具调用入口沿用 `steps[].tool` 和对应步骤的 act。既有工作 Skill 的日常入口可照常使用。用新版制作器再设计旧包时，补做本轮发现和取舍，按需补齐 `workTools`、`basis` 和 `reason`。

正常试用选一份能看出工具作用的输入。在 `proof.workTools` 中打开工具的实际输出和下游实物，说明哪个具体结果满足了 `accept`。脚本核对文件和步骤确实属于本次运行，Agent 判断工具对工作的帮助。只交设计时把这一项保留为待试的用例。

程序把 `ctx.dir`（本轮目录）、`ctx.input`、`ctx.base`（输入文件所在目录）、`ctx.root`（工作包目录）传给 `scripts/hooks.mjs`。三个同步入口为：

- `artifacts(ctx)` 返回“证据名 → 实际文件或目录的绝对路径”。路径缺失时仍给出预期位置，收尾可以如实报告受阻。
- `act(ctx, stepId)` 运行工作工具。制作可安全重试的本地步骤；涉及外部副作用的工作需绑定本身具备授权及去重能力的入口。保留任务真实需要的加载或恢复约定。
- `checks(ctx, stepId)` 只读检查当前实物，返回 `[{rule, message}]`；通过返回空数组。`rule` 使用对应程序条款的 ID。缺少输入、依赖或工作未完成时返回可修复的缺口。把产物和输入的真实版本纳入步骤证据。

在工作包入口链接随包的 `callback.md`，并说明生成中间稿的字段与编辑责任。已有包的 scaffold 只建立绑定；按现有结构补齐工具和 `spec.json`。使用另一语言或既有运行器时保留其入口，可用随包的轻量适配器暴露等价状态和证据给制作验收。

## 三次实际试用

先在 `RUN/trials.json` 写入试用目录、业务输入文件和预期结果，相对路径以制作 RUN 为基准。用子包的正常入口启动每次试用，例如 `node CHILD/scripts/run.mjs start TRIAL INPUT.json RUN/binding.json happy`。后两项是制作验收关联信息，平时使用工作 Skill 只传 TRIAL 和 INPUT.json。三个目录各自保留独立运行。`happy` 必须得到当前包版本的 `complete`；`program` 要保留被指定程序条款拦下的收尾回执；`semantic` 要保留程序全绿、AI 自省选择返修的回执。修复回归另开运行或在收集证据前保留原反例。

```json
{
  "happy":{"dir":"../trials/good","input":"../trials/good-input.json"},
  "program":{"dir":"../trials/bad-source","input":"../trials/source-input.json","rule":"SOURCE"},
  "semantic":{"dir":"../trials/overstated","input":"../trials/meaning-input.json","repairStep":"extract"}
}
```

验收程序从目标包的真实 `scripts/run.mjs status` 读取结果，并绑定状态及证据版本。修改包后重跑试用。一次用户纠正先检查是条款缺失、入口绕过还是判断太弱；修改对应位置，同时回归旧案例和本次新反例。
