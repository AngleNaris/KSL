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

test('tool design must bind an observable product to a downstream use',t=>{
  const base=temp(t), run=path.join(base,'r'), input=path.join(base,'input.json');
  json(input,{mode:'spec',goal:'工具要能帮人定位原话'}); cli(maker,['start',run,input]);
  const design=JSON.parse(fs.readFileSync(path.join(sample,'spec.json'))), valid=design.workTools;
  for (const [plans,error] of [
    [[],/workTools/], [[{...valid[0],output:'imaginary'}],/可读取的产物/],
    [[{...valid[1],usedBy:'index'}],/后续步骤/], [[{step:'index'}],/业务难点/],
  ]) {
    design.workTools=plans; json(path.join(run,'design.json'),design); cli(maker,['step',run,'design']);
    assert.match(cli(maker,['step',run,'design-tools'],1).message,error);
    assert.ok(cli(maker,['finish',run]).gates['design-tools'].issues.some(i=>i.rule==='TOOLS'));
  }
  design.workTools=valid; json(path.join(run,'design.json'),design);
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
  cli(maker,['step',run,'design']);
  assert.match(cli(maker,['step',run,'scaffold'],1).message,/design-tools/);
  cli(maker,['step',run,'design-tools']); cli(maker,['step',run,'scaffold']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out,'spec.json'))).id,s.id);
  const entry=path.join(out,'SKILL.md'); fs.appendFileSync(entry,'作者手动补充');
  cli(maker,['step',run,'scaffold']); assert.match(fs.readFileSync(entry,'utf8'),/作者手动补充/);
  const other=path.join(base,'other'); cli(maker,['start',other,input]); json(path.join(other,'design.json'),s);
  cli(maker,['step',other,'design']); cli(maker,['step',other,'design-tools']);
  assert.match(cli(maker,['step',other,'scaffold'],1).message,/目标已存在/);
  const req=cli(maker,['finish',run]);
  assert.equal(req.state,'review_required'); assert.ok(req.gates.prove.issues.some(i=>i.rule==='PROOF'));
});

test('a spec-only commission still reflects and can finish without creating a package',t=>{
  const base=temp(t), run=path.join(base,'design-only'), input=path.join(base,'input.json');
  json(input,{mode:'spec',goal:'只要访谈整理的工作规格'});
  cli(maker,['start',run,input]); fs.copyFileSync(path.join(sample,'spec.json'),path.join(run,'design.json'));
  cli(maker,['step',run,'design']);
  cli(maker,['step',run,'design-tools']);
  const request=cli(maker,['finish',run]); assert.equal(request.state,'review_required');
  assert.deepEqual(Object.keys(request.gates),['design','design-tools']);
  const reply=path.join(base,'reply.json');
  json(reply,{requestId:request.requestId,decision:'pass',answers:{intent:{observation:'验收用例覆盖来源与语气。',evidence:['design']}}});
  assert.equal(cli(maker,['reply',run,reply]).state,'complete');
});

test('maker rejects a trial from another commission and a mismatched business input',t=>{
  const base=temp(t), target=path.join(base,'interview-requirements');
  fs.cpSync(sample,target,{recursive:true});
  function author(name) {
    const input=path.join(base,name+'.json'), run=path.join(base,name);
    json(input,{goal:'为本次访谈制作工作 Skill',existing:true,target});
    cli(maker,['start',run,input]); fs.copyFileSync(path.join(target,'spec.json'),path.join(run,'design.json'));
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
