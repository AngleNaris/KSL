import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { need, readJSON, writeJSON, inside, version, hash, nonempty, validateSpec } from './lib.mjs';

const targetOf = ctx => path.resolve(ctx.base, ctx.input.target);
const local = (ctx, file) => path.join(ctx.dir, file);

export function validateInput(input, base, dir) {
  need(input.mode === undefined || ['build','spec'].includes(input.mode), 'mode 须为 build 或 spec');
  if (input.mode === 'spec') return;
  need(nonempty(input.target), '请提供工作包的 target 目录');
  const target = path.resolve(base, input.target);
  need(!inside(target, dir) && !inside(dir, target), '制作运行与目标包应使用独立目录');
}
export function artifacts(ctx) {
  const authoring = { discovery:local(ctx,'discovery.json'), sources:local(ctx,'discovery-sources.json'), design:local(ctx,'design.json') };
  if (ctx.input.mode === 'spec') return authoring;
  return { ...authoring, binding: local(ctx,'binding.json'), package: targetOf(ctx),
    trials: local(ctx,'trials.json'), proof: local(ctx,'proof.json') };
}
export function profile(spec, input) {
  if (input.mode !== 'spec') return spec;
  const designStages = ['discover', 'design', 'design-tools'];
  const research = spec.reflection.questions.find(q => q.id === 'research');
  need(research, '制作器 spec.json 缺少 research 自省问题');
  return { ...spec, steps:spec.steps.filter(s => designStages.includes(s.id)), rules:spec.rules.filter(r => designStages.includes(r.at)),
    reflection:{ ...spec.reflection, questions:[research, {id:'intent', evidence:['design'],
      prompt:'把用户原话逐项对照设计。指出工具要减轻的工作、产物由谁使用，以及日后用什么输入观察效果。说明哪些约定已保留，哪些是假设。'}] } };
}
function inspectDiscovery(ctx) {
  const record = local(ctx,'discovery.json');
  need(fs.existsSync(record), '请先在 RUN/discovery.json 记录工作实例和查过的资源');
  const report = readJSON(record);
  need(Array.isArray(report?.practice) && report.practice.length, '请在 practice 记录工作实例或一手约定及其对设计的影响');
  need(Array.isArray(report.resources) && report.resources.length, '请在 resources 记录查过的可复用材料或实际检索范围和结果');
  const files = new Map();
  function inspect(item) {
    need(nonempty(item?.finding) && (nonempty(item.file) || nonempty(item.source)), '每条发现都需要可回查的来源和具体观察');
    if (item.excerpt !== undefined) need(nonempty(item.excerpt), 'excerpt 应是实际读到的原文片段或试用输出');
    if (item.file !== undefined) {
      need(nonempty(item.file), 'file 应指向实际查阅的文件');
      const file = path.resolve(ctx.base, item.file);
      need(fs.statSync(file, {throwIfNoEntry:false})?.isFile(), '找不到调研文件：' + file);
      if (!files.has(file)) files.set(file, version(fs.realpathSync(file)));
      if (item.excerpt !== undefined) {
        const contents = fs.readFileSync(file,'utf8').replace(/\r\n?/g,'\n');
        need(contents.includes(item.excerpt.replace(/\r\n?/g,'\n')), '调研文件中找不到所引片段：' + file);
      }
    }
  }
  for (const item of report.practice) {
    inspect(item);
    need(nonempty(item.affects), '请在 affects 说明观察影响了哪个流程、交付或验收决定');
  }
  const ids = new Set();
  for (const resource of report.resources) {
    inspect(resource);
    need(nonempty(resource.id) && !ids.has(resource.id), '资源 id 缺失或重复');
    need(['asset','search'].includes(resource.kind), '资源 kind 须为已查阅的 asset 或记明范围和结果的 search');
    need(resource.kind !== 'asset' || nonempty(resource.file) || nonempty(resource.excerpt),
      '非文件资产须在 excerpt 留下实际原文或试用输出：' + resource.id);
    ids.add(resource.id);
  }
  if (report.blockingQuestions !== undefined) {
    need(Array.isArray(report.blockingQuestions) && report.blockingQuestions.every(nonempty), 'blockingQuestions 须列出影响设计的待查问题');
    need(!report.blockingQuestions.length, '请先解决会改变设计的问题：' + report.blockingQuestions.join(' / '));
  }
  return Object.fromEntries(files);
}
function plan(ctx) {
  const design = readJSON(local(ctx,'design.json'));
  validateSpec(design);
  if (ctx.input.mode === 'spec') return design;
  const target = targetOf(ctx);
  need(path.basename(target) === design.id, '目标目录的末级名称须等于 design.id');
  need(!inside(ctx.root, target) && !inside(target, ctx.root), '工作包应独立于 KSL 安装目录');
  return design;
}
function checkToolDesign(ctx) {
  const design = plan(ctx);
  need(Array.isArray(design.workTools) && design.workTools.length, '请在 workTools 中设计帮助完成业务的工具');
  const resources = new Map(readJSON(local(ctx,'discovery.json')).resources.map(r => [r.id, r]));
  const steps = new Map(design.steps.map(step => [step.id, step]));
  function dependsOn(step, producer) {
    return step.after.some(id => id === producer || dependsOn(steps.get(id), producer));
  }
  for (const tool of design.workTools) {
    const step = steps.get(tool?.step);
    need(step && [tool.problem, tool.input, tool.accept].every(nonempty), '工作工具缺少步骤、业务难点、输入或可观察的验收用例');
    need(['reuse','adapt','build'].includes(tool.choice), '请选择复用、改造或新做：' + step.id);
    need(Array.isArray(tool.basis) && tool.basis.length && tool.basis.every(id => resources.has(id)),
      '工具的 basis 须指向本轮调研中实际查过的资源或检索记录：' + step.id);
    need(nonempty(tool.reason), '请在 reason 写明现成能力适用之处或需要补齐的缺口：' + step.id);
    need(tool.choice === 'build' || tool.basis.some(id => resources.get(id).kind === 'asset'),
      '复用或改造须指向实际查阅的 asset：' + step.id);
    need(step.evidence.includes(tool.output), '工作工具输出须是该步骤可读取的产物：' + step.id);
    if (tool.usedBy !== '$delivery') {
      const consumer = steps.get(tool.usedBy);
      need(consumer && dependsOn(consumer, step.id), '工具产物须用于依赖它的后续步骤或最终交付：' + step.id);
    }
  }
}
function makePackage(ctx, spec, dest) {
  const scripts = path.join(dest, 'scripts');
  fs.mkdirSync(scripts, { recursive: true });
  for (const name of ['lib.mjs', 'run.mjs']) {
    fs.copyFileSync(path.join(ctx.root,'scripts',name), path.join(scripts,name));
  }
  writeJSON(path.join(dest,'spec.json'), spec);
  const description = JSON.stringify(spec.use.when);
  fs.writeFileSync(path.join(dest,'SKILL.md'), [
    '---','name: ' + spec.id,'description: ' + description,'---','',
    '# ' + spec.id,'',spec.use.when,'', '相邻任务：' + spec.use.other,'','日常输入：' + spec.use.inputs,'',
    '调用示例：' + spec.use.example,'','按 [spec.json](spec.json) 运行以下步骤。', '',
    '以本目录的 scripts/run.mjs 为入口，Node.js 18+。用 start RUN INPUT.json 建立新任务，' +
    '按顺序调用 step RUN ID，收尾调用 finish RUN，读取实物，再用 reply RUN RECEIPT.json 交回结论。',
    '',...spec.steps.map((s,i) => (i+1) + '. ' + s.id + ' — ' + s.tool),'',
    '## 工作工具','',
    ...spec.workTools.map(t => '- ' + t.step + '：' + t.problem + ' 输入：' + t.input +
      '。产物 ' + t.output + ' 供 ' + (t.usedBy === '$delivery' ? '最终交付' : t.usedBy) + ' 使用。' + t.accept),'',
    '每次收尾按[自省回调约定](callback.md)检查当前实物。','',
  ].join('\n'));
  fs.copyFileSync(path.join(ctx.root,'assets','hooks.stub.mjs'), path.join(scripts,'hooks.mjs'));
  fs.copyFileSync(path.join(ctx.root,'references','callback.md'), path.join(dest,'callback.md'));
}

function scaffold(ctx, design) {
  const target = targetOf(ctx);
  const marker = local(ctx,'binding.json');
  if (fs.existsSync(target)) {
    const owned = fs.existsSync(marker) && readJSON(marker).runId === ctx.state.id;
    need(owned || ctx.input.existing === true, '目标已存在。要调整既有 Skill，请在新运行显式设置 existing:true');
    need(fs.statSync(path.join(target,'SKILL.md')).isFile(), '已有目录缺少 SKILL.md');
  } else {
    need(ctx.input.existing !== true, '指定的已有工作包不存在');
    const parent = path.dirname(target);
    fs.mkdirSync(parent, { recursive: true });
    const staged = fs.mkdtempSync(path.join(parent, '.' + design.id + '-'));
    try {
      makePackage(ctx, design, staged);
      fs.renameSync(staged, target);
    } finally {
      if (inside(parent, staged) && staged !== parent) fs.rmSync(staged, { recursive:true, force:true });
    }
  }
  const designHash = hash(JSON.stringify(design));
  const old = fs.existsSync(marker) ? readJSON(marker) : null;
  const ticket = old?.runId === ctx.state.id && old.designHash === designHash && old.ticket ? old.ticket : randomUUID();
  writeJSON(marker, { runId: ctx.state.id, target, designHash, ticket });
}

const cases = ['happy','program','semantic'];
function collectProof(ctx) {
  const target = targetOf(ctx);
  const design = plan(ctx);
  need(JSON.stringify(readJSON(path.join(target,'spec.json'))) === JSON.stringify(design), '请把最终设计同步到目标包 spec.json');
  const trials = readJSON(local(ctx,'trials.json'));
  const binding = readJSON(local(ctx,'binding.json'));
  const proof = {};
  const seen = new Set();
  for (const kind of cases) {
    const trial = trials[kind];
    need(nonempty(trial?.dir), 'trials.json 缺少 ' + kind + ' 的运行目录');
    const dir = path.resolve(ctx.dir, trial.dir);
    need(!inside(target, dir), '验收运行应放在目标包外');
    const result = spawnSync(process.execPath,[path.join(target,'scripts','run.mjs'),'status',dir],
      { encoding:'utf8', timeout:30000, maxBuffer:8*1024*1024, windowsHide:true });
    need(result.status === 0, '读取验收运行失败 ' + kind + ' ' + (result.error?.message ?? result.stdout ?? result.stderr));
    const report = JSON.parse(result.stdout);
    need(report.trial?.authorRun === ctx.state.id && report.trial.ticket === binding.ticket && report.trial.case === kind,
      '试用不属于本次制作或类别不符：' + kind);
    need(nonempty(trial.input), '缺少该案例预期的业务输入文件：' + kind);
    const expectedFile = path.resolve(ctx.dir,trial.input);
    need(isDeepStrictEqual(report.input,readJSON(expectedFile)) && path.relative(report.inputBase,path.dirname(expectedFile)) === '',
      '试用业务输入与预期案例不一致：' + kind);
    need(nonempty(report.runId) && !seen.has(report.runId) && report.skillId === design.id &&
      report.skillVersion === version(target), '验收运行重复、过期或属于其他 Skill');
    seen.add(report.runId);
    const out = report.outcome;
    need(out?.requestId && out.review?.requestId === out.requestId, '该运行没有当前版本的自省回执：' + kind);
    if (kind === 'happy') {
      need(report.state === 'complete' && out.review.decision === 'pass', '正确样例须经自省放行');
    } else if (kind === 'program') {
      need(design.rules.some(r => r.id === trial.rule && r.via === 'program'), '程序反例须指定所验证的程序条款');
      const issues = Object.values(out.gates).flatMap(g => g.issues);
      need(['blocked','needs_revision'].includes(report.state) && issues.some(i => i.rule === trial.rule),
        '程序反例未被预期条款拦截：' + trial.rule);
    } else {
      need(report.state === 'needs_revision' && Object.values(out.gates).every(g => g.current) &&
        design.steps.some(s => s.id === trial.repairStep) && out.review.repairStep === trial.repairStep,
        '语义反例须在程序全绿后由自省退回预期步骤');
    }
    const files = { ...report.evidence, state: { path: path.join(dir,'state.json'), version: version(path.join(dir,'state.json')) },
      trialInput:{path:expectedFile, version:version(expectedFile)} };
    proof[kind] = { dir, runId:report.runId, authorRun:ctx.state.id, goal:report.input.goal,
      requestId:out.requestId, state:report.state, receipt:out.review, files };
  }
  const workTools = design.workTools.map(t => {
    const output = proof.happy.files[t.output];
    need(output?.version, '正常试用缺少工具产物：' + t.output);
    const consumer = design.steps.find(step => step.id === t.usedBy);
    const refs = consumer ? consumer.evidence : [t.output];
    const downstream = refs.map(ref => {
      const artifact = proof.happy.files[ref];
      need(artifact?.version, '正常试用缺少下游实物：' + ref);
      return { ref, ...artifact };
    });
    return { ...t, artifact:output, downstream };
  });
  writeJSON(local(ctx,'proof.json'), { packageVersion:version(target), trialsVersion:version(local(ctx,'trials.json')), workTools, cases:proof });
}

export function act(ctx, id) {
  if (id === 'discover') writeJSON(local(ctx,'discovery-sources.json'), inspectDiscovery(ctx));
  if (id === 'design') plan(ctx);
  if (id === 'design-tools') checkToolDesign(ctx);
  if (id === 'scaffold') scaffold(ctx, plan(ctx));
  if (id === 'prove') collectProof(ctx);
}
export function checks(ctx, id) {
  try {
    if (id === 'discover') {
      const currentSources = inspectDiscovery(ctx);
      need(isDeepStrictEqual(currentSources, readJSON(local(ctx,'discovery-sources.json'))), '调研文件已变化，请复读并重跑 discover');
    }
    if (id === 'design') plan(ctx);
    if (id === 'design-tools') checkToolDesign(ctx);
    if (id === 'scaffold') {
      const b = readJSON(local(ctx,'binding.json'));
      need(b.runId === ctx.state.id && b.target === targetOf(ctx) && fs.existsSync(path.join(b.target,'SKILL.md')), '工作包未绑定到本次制作');
    }
    if (id === 'prove') {
      const p = readJSON(local(ctx,'proof.json'));
      need(p.packageVersion === version(targetOf(ctx)) && p.trialsVersion === version(local(ctx,'trials.json')), '样包或验收配置已变化，请重新验收');
      for (const kind of cases) {
        for (const f of Object.values(p.cases[kind].files)) need(version(f.path) === f.version, '验收材料变化：' + f.path);
      }
    }
    return [];
  } catch (err) {
    return [{ rule: { discover:'DISCOVERY', design:'DESIGN', 'design-tools':'TOOLS', scaffold:'BIND', prove:'PROOF' }[id], message:err.message }];
  }
}
