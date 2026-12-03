import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const maker = fileURLToPath(new URL('../', import.meta.url));
const sample = path.join(maker,'examples','interview-requirements');

const json = (p,v) => fs.writeFileSync(p, JSON.stringify(v,null,2),'utf8');
function cli(pkg,args,code=0) {
  const r = spawnSync(process.execPath,[path.join(pkg,'scripts','run.mjs'),...args],
    { encoding:'utf8', windowsHide:true, timeout:20000 });
  assert.equal(r.status,code,r.stdout + r.stderr);
  return JSON.parse(r.stdout);
}
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'ksl-check-'));
  t.after(() => {
    assert.equal(path.dirname(dir),path.resolve(os.tmpdir()));
    assert.ok(path.basename(dir).startsWith('ksl-check-'));
    fs.rmSync(dir,{recursive:true,force:true});
  });
  return dir;
}
function interviewDiscovery() {
  const hooks = path.join(sample,'scripts','hooks.mjs');
  return {
    practice:[{file:path.join(sample,'SKILL.md'),finding:'访谈清单要能回到原句，愿望与承诺的归属影响交付。',affects:'用行号核对原话，让审查者复读语气。'}],
    resources:[
      {id:'utf8-decoder',kind:'asset',file:hooks,finding:'sourceLines 使用 TextDecoder 严格解码 UTF-8，仍需自行保留行号。'},
      {id:'report-renderer',kind:'asset',file:hooks,finding:'render 输出分类与回链，能沿用报告格式。'},
    ],
  };
}
function discover(run, record=interviewDiscovery()) {
  json(path.join(run,'discovery.json'),record);
  return cli(maker,['step',run,'discover']);
}
function setup(t) {
  const base=temp(t), run=path.join(base,'run'), input=path.join(base,'input.json');
  const source=path.join(base,'访谈.txt'), draft=path.join(run,'items.json'), reply=path.join(base,'reply.json');
  fs.writeFileSync(source,'甲：必须支持离线查看。\r\n\r\n乙：最好能导出 CSV，时间没定。\r\n');
  json(input,{goal:'建议与明确要求分列，保留原话',source:'访谈.txt'});
  cli(sample,['start',run,input]);
  const items = [
    {kind:'requirement',summary:'支持离线查看。',sources:[{line:1,quote:'必须支持离线查看'}]},
    {kind:'suggestion',summary:'希望导出 CSV，时间未定。',sources:[{line:3,quote:'最好能导出 CSV，时间没定'}]},
  ];
  function step(id,code) { return cli(sample,['step',run,id],code); }
  function reviewed(request, decision='pass',extra={}) {
    const answers=Object.fromEntries(request.questions.map(q => [q.id,{
      observation:'测试回执：检查 L1 的离线要求及 L3 的导出建议。',evidence:decision==='pass' ? q.evidence : ['goal','gates'],
    }]));
    json(reply,{requestId:request.requestId,decision,answers,...extra});
    return cli(sample,['reply',run,reply]);
  }
  return {base,run,source,draft,reply,items,step,reviewed,finish:()=>cli(sample,['finish',run])};
}

test('standalone example uses the same tested local controller', () => {
  for (const f of ['lib.mjs','run.mjs']) {
    assert.deepEqual(fs.readFileSync(path.join(sample,'scripts',f)), fs.readFileSync(path.join(maker,'scripts',f)));
  }
});

test('normal path still requests actual review; accepted receipt can be retried',t=>{
  const x=setup(t);
  x.step('index'); json(x.draft,{items:x.items}); x.step('extract');
  const report=fs.readFileSync(path.join(x.run,'requirements.md'),'utf8');
  assert.match(report,/客户建议/); assert.match(report,/\[原文 L3\]\(#L3\)/);
  json(x.reply,{requestId:'none',decision:'pass'});
  assert.match(cli(sample,['reply',x.run,x.reply],1).message,/finish/);
  const req=x.finish();
  assert.equal(req.state,'review_required'); assert.ok(Object.values(req.gates).every(g=>g.current));
  json(x.reply,{requestId:req.requestId,decision:'pass',answers:{}});
  assert.match(cli(sample,['reply',x.run,x.reply],1).message,/缺少观察/);
  assert.equal(x.reviewed(req).state,'complete');
  assert.equal(cli(sample,['reply',x.run,x.reply]).state,'complete');
  fs.appendFileSync(x.source,'新发言');
  assert.equal(cli(sample,['status',x.run]).state,'working');
});

test('exporter fills exact quotations from indexed lines, preserving explicit excerpt support',t=>{
  const x=setup(t); x.step('index');
  x.items[1].sources=[{line:3}]; json(x.draft,{items:x.items}); x.step('extract');
  const text=fs.readFileSync(path.join(x.run,'requirements.md'),'utf8');
  assert.ok(text.includes('“乙：最好能导出 CSV，时间没定。” [原文 L3](#L3)'));
  assert.ok(text.includes('“必须支持离线查看” [原文 L1](#L1)'));
  x.items[1].sources=[{line:2}]; json(x.draft,{items:x.items});
  assert.match(x.step('extract',1).message,/没有原文行 2/);
});

test('research precedes design and requires both work observations and a resource search',t=>{
  const base=temp(t), run=path.join(base,'research'), input=path.join(base,'input.json');
  json(input,{mode:'spec',goal:'先弄清楚访谈是怎么整理的，再考虑复用工具。'});
  assert.equal(cli(maker,['start',run,input]).next,'discover');
  fs.copyFileSync(path.join(sample,'spec.json'),path.join(run,'design.json'));
  assert.match(cli(maker,['step',run,'design'],1).message,/discover/);
  const record=interviewDiscovery();
  for (const [change, error] of [
    [{practice:[]},/practice/], [{resources:[]},/resources/],
    [{practice:[{source:'执行者访谈',finding:'报告会退回'}]},/affects/],
    [{resources:[...record.resources,record.resources[0]]},/重复/],
    [{resources:[{...record.resources[0],file:'missing-template.md'}]},/找不到调研文件/],
    [{resources:[{...record.resources[0],excerpt:'a made-up interface name'}]},/找不到所引片段/],
    [{resources:[{id:'formatter',kind:'asset',source:'工具手册',finding:'听说能标行号'}]},/excerpt/],
    [{blockingQuestions:['谁有权把建议改成承诺？']},/先解决/],
  ]) {
    json(path.join(run,'discovery.json'),{...record,...change});
    assert.match(cli(maker,['step',run,'discover'],1).message,error);
  }
  const blocked=cli(maker,['finish',run]);
  assert.equal(blocked.state,'review_required');
  assert.ok(blocked.gates.discover.issues.some(i=>i.rule==='DISCOVERY'));
  const original=path.join(base,'业务约定.txt');
  fs.writeFileSync(original,'用原始行号标记发言');
  record.practice[0].file='业务约定.txt';
  record.practice[0].excerpt='用原始行号标记发言';
  record.resources.push({id:'decoder-probe',kind:'asset',source:'在 Node REPL 中计算 new TextDecoder().decode(Uint8Array.of(65))',
    excerpt:'A',finding:'该输入返回字符 A。'});
  discover(run,record); cli(maker,['step',run,'design']); cli(maker,['step',run,'design-tools']);
  const first=cli(maker,['finish',run]);
  fs.appendFileSync(original,'。新增约定：标记发言人。');
  const changed=cli(maker,['finish',run]);
  assert.notEqual(changed.requestId,first.requestId);
  assert.ok(Object.values(changed.gates).every(g=>!g.current));
  assert.ok(changed.gates.discover.issues.some(i=>i.message.includes('文件已变化')));
  record.practice[0].affects='索引保留原始行号和发言人。';
  discover(run,record);
  assert.equal(cli(maker,['status',run]).stages.design.current,false);
});

test('tool design binds its choice to discovered resources and its product to downstream work',t=>{
  const base=temp(t), run=path.join(base,'r'), input=path.join(base,'input.json');
  json(input,{mode:'spec',goal:'工具要能帮人定位原话'}); cli(maker,['start',run,input]);
  const record=interviewDiscovery();
  record.resources.push({id:'index-search',kind:'search',source:'在会议项目的 scripts 和模板目录查找保留原始行号的索引。',finding:'仅找到去除空行并重新编号的格式化器。'});
  discover(run,record);
  const design=JSON.parse(fs.readFileSync(path.join(sample,'spec.json'))), valid=design.workTools;
  for (const [plans,error] of [
    [[],/workTools/], [[{...valid[0],output:'imaginary'}],/可读取的产物/],
    [[{...valid[1],usedBy:'index'}],/后续步骤/], [[{step:'index'}],/业务难点/],
    [[{...valid[0],basis:['unknown']}],/basis/], [[{...valid[0],reason:''}],/reason/],
    [[{...valid[1],basis:['index-search']}],/asset/],
    [[{...valid[0],choice:'reuse',basis:['index-search']}],/asset/],
  ]) {
    design.workTools=plans; json(path.join(run,'design.json'),design); cli(maker,['step',run,'design']);
    assert.match(cli(maker,['step',run,'design-tools'],1).message,error);
    assert.ok(cli(maker,['finish',run]).gates['design-tools'].issues.some(i=>i.rule==='TOOLS'));
  }
  design.workTools=[{...valid[0],choice:'build',basis:['index-search'],reason:'现有格式化器会重新编号，需要保留原始行号。'},
    {...valid[1],choice:'reuse',reason:'现有导出器已经按原始行号回填原话。'}];
  json(path.join(run,'design.json'),design);
  cli(maker,['step',run,'design']); cli(maker,['step',run,'design-tools']);
  assert.ok(cli(maker,['finish',run]).gates['design-tools'].current);
});

test('missing steps, wrong source lines, and upstream changes cannot pass',t=>{
  const x=setup(t);
  assert.match(x.step('extract',1).message,/index/);
  x.step('index'); x.items[1].sources[0].line=1; json(x.draft,{items:x.items});
  assert.match(x.step('extract',1).message,/SOURCE/);
  const bad=x.finish();
  assert.ok(bad.gates.extract.issues.some(i=>i.rule==='SOURCE'));
  assert.equal(x.reviewed(bad,'blocked',{reason:'反例保留错误行号'}).state,'blocked');
  x.items[1].sources[0].line=3; json(x.draft,{items:x.items}); x.step('extract');
  const req=x.finish(); json(x.reply,{requestId:req.requestId,decision:'pass',answers:{}});
  fs.appendFileSync(x.source,'\n丙：仅试用。');
  const stale=cli(sample,['reply',x.run,x.reply],2);
  assert.equal(stale.state,'review_required'); assert.notEqual(stale.requestId,req.requestId);
  assert.match(x.step('extract',1).message,/index/);
  x.step('index'); x.step('extract'); assert.equal(x.reviewed(x.finish()).state,'complete');
});

test('semantic repair returns to chosen step and requires fresh reflection',t=>{
  const x=setup(t); x.step('index');
  const original=x.items[1].summary;
  x.items[1].summary='客户承诺本周交付 CSV'; json(x.draft,{items:x.items}); x.step('extract');
  const req=x.finish(); assert.ok(req.gates.extract.current);
  const revise=x.reviewed(req,'revise',{reason:'L3 表达愿望，没有交付承诺',repairStep:'extract'});
  assert.equal(revise.state,'needs_revision');
  assert.equal(cli(sample,['status',x.run]).stages.extract.current,false);
  x.items[1].summary=original; json(x.draft,{items:x.items}); x.step('extract');
  const corrected=x.finish(); assert.notEqual(corrected.requestId,req.requestId); assert.equal(x.reviewed(corrected).state,'complete');
});

test('blocked close reflects even if source is unavailable; empty intersection can be legitimate',t=>{
  const x=setup(t); fs.renameSync(x.source,x.source+'.saved');
  const missing=x.finish(); assert.equal(missing.evidence.source.version,null);
  assert.equal(x.reviewed(missing,'blocked',{reason:'本轮无原始访谈可核对'}).state,'blocked');
  fs.writeFileSync(x.source,'甲：今天先聊到这里。'); x.step('index');
  json(x.draft,{items:[]}); assert.match(x.step('extract',1).message,/emptyReason/);
  json(x.draft,{items:[],emptyReason:'原文只有告别语。'}); x.step('extract');
  assert.equal(x.reviewed(x.finish()).state,'complete');
});

test('maker scaffolds a portable package and preserves an existing target',t=>{
  const base=temp(t), run=path.join(base,'author'), input=path.join(base,'input.json'), out=path.join(base,'trial-skill');
  json(input,{goal:'做一个试用 Skill',target:out});
  cli(maker,['start',run,input]); const s=JSON.parse(fs.readFileSync(path.join(sample,'spec.json'))); s.id='trial-skill';
  json(path.join(run,'design.json'),s);
  assert.match(cli(maker,['step',run,'scaffold'],1).message,/design/);
  assert.match(cli(maker,['step',run,'design'],1).message,/discover/);
  discover(run);
  cli(maker,['step',run,'design']);
  assert.match(cli(maker,['step',run,'scaffold'],1).message,/design-tools/);
  cli(maker,['step',run,'design-tools']); cli(maker,['step',run,'scaffold']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out,'spec.json'))).id,s.id);
  const entry=path.join(out,'SKILL.md'); fs.appendFileSync(entry,'作者手动补充');
  cli(maker,['step',run,'scaffold']); assert.match(fs.readFileSync(entry,'utf8'),/作者手动补充/);
  const other=path.join(base,'other'); cli(maker,['start',other,input]); json(path.join(other,'design.json'),s);
  discover(other);
  cli(maker,['step',other,'design']); cli(maker,['step',other,'design-tools']);
  assert.match(cli(maker,['step',other,'scaffold'],1).message,/目标已存在/);
  const req=cli(maker,['finish',run]);
  assert.equal(req.state,'review_required'); assert.ok(req.gates.prove.issues.some(i=>i.rule==='PROOF'));
});

test('a spec-only commission still reflects and can finish without creating a package',t=>{
  const base=temp(t), run=path.join(base,'design-only'), input=path.join(base,'input.json');
  json(input,{mode:'spec',goal:'只要访谈整理的工作规格'});
  cli(maker,['start',run,input]); fs.copyFileSync(path.join(sample,'spec.json'),path.join(run,'design.json'));
  discover(run);
  cli(maker,['step',run,'design']);
  cli(maker,['step',run,'design-tools']);
  const request=cli(maker,['finish',run]); assert.equal(request.state,'review_required');
  assert.deepEqual(Object.keys(request.gates),['discover','design','design-tools']);
  const reply=path.join(base,'reply.json');
  const answers={intent:{observation:'验收用例覆盖来源与语气。',evidence:['design']}};
  json(reply,{requestId:request.requestId,decision:'pass',answers});
  assert.match(cli(maker,['reply',run,reply],1).message,/research/);
  answers.research={observation:'导出器的 render 已有分类与链接，需求清单可沿用此格式。',evidence:['discovery','design']};
  json(reply,{requestId:request.requestId,decision:'pass',answers});
  assert.equal(cli(maker,['reply',run,reply]).state,'complete');
});

test('maker rejects a trial from another commission and a mismatched business input',t=>{
  const base=temp(t), target=path.join(base,'interview-requirements');
  fs.cpSync(sample,target,{recursive:true});
  function author(name) {
    const input=path.join(base,name+'.json'), run=path.join(base,name);
    json(input,{goal:'为本次访谈制作工作 Skill',existing:true,target});
    cli(maker,['start',run,input]); fs.copyFileSync(path.join(target,'spec.json'),path.join(run,'design.json'));
    discover(run);
    cli(maker,['step',run,'design']); cli(maker,['step',run,'design-tools']); cli(maker,['step',run,'scaffold']); return run;
  }
  const a=author('author-a'), b=author('author-b'), business=path.join(base,'business.json');
  json(business,{goal:'整理本次访谈',source:'source.txt'}); fs.writeFileSync(path.join(base,'source.txt'),'只是问候。');
  function good(owner,name) {
    const run=path.join(base,name);
    cli(target,['start',run,business,path.join(owner,'binding.json'),'happy']);
    cli(target,['step',run,'index']); json(path.join(run,'items.json'),{items:[],emptyReason:'只有问候'});
    cli(target,['step',run,'extract']); const req=cli(target,['finish',run]), file=path.join(run,'receipt.json');
    const answers=Object.fromEntries(req.questions.map(q=>[q.id,{observation:'只有问候。',evidence:q.evidence}]));
    json(file,{requestId:req.requestId,decision:'pass',answers}); cli(target,['reply',run,file]); return run;
  }
  const prior=good(a,'prior');
  json(path.join(b,'trials.json'),{happy:{dir:prior,input:business}});
  assert.match(cli(maker,['step',b,'prove'],1).message,/不属于本次/);
  const current=good(b,'current'), other=path.join(base,'other-input.json');
  json(other,{goal:'完全不同的任务',source:'source.txt'});
  json(path.join(b,'trials.json'),{happy:{dir:current,input:other}});
  assert.match(cli(maker,['step',b,'prove'],1).message,/业务输入与预期案例不一致/);
});
