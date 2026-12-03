import fs from 'node:fs';
import path from 'node:path';
import { readJSON, writeFile, writeJSON, need, nonempty, inside } from './lib.mjs';

export function validateInput(input, base, dir) {
  need(nonempty(input.source), '请输入访谈文本路径 source');
  need(!inside(dir, path.resolve(base,input.source)), '原始访谈应放在新运行目录外');
}
export function artifacts(ctx) {
  return { source:path.resolve(ctx.base, ctx.input.source), index:path.join(ctx.dir,'index.json'),
    draft:path.join(ctx.dir,'items.json'), report:path.join(ctx.dir,'requirements.md') };
}
const kinds = new Map([['requirement','客户明确要求'],['suggestion','客户建议'],['inference','整理者推断']]);

function sourceLines(file) {
  const text = new TextDecoder('utf-8', { fatal:true }).decode(fs.readFileSync(file));
  return text.split(/\r\n|\n|\r/).map((text,i) => ({line:i+1, text})).filter(row => row.text.trim());
}
function validateDraft(draft, lines) {
  const issues = [];
  const issue = message => issues.push({rule:'SOURCE',message});
  if (!Array.isArray(draft?.items)) {
    issue('items.json 须含 items 数组');
    return issues;
  }
  if (!draft.items.length && !nonempty(draft.emptyReason)) issue('空清单需要写出 emptyReason，供自省与原文核对');
  const rows = new Map(lines.map(row => [row.line,row.text]));
  for (const [i,item] of draft.items.entries()) {
    const label = '第 ' + (i+1) + ' 项：';
    if (!kinds.has(item?.kind) || !nonempty(item?.summary)) issue(label + '分类或摘要无效');
    if (!Array.isArray(item?.sources) || !item.sources.length) {
      issue(label + '缺少原话');
      continue;
    }
    for (const ref of item.sources) {
      const row = rows.get(ref?.line);
      if (!Number.isInteger(ref?.line) || row === undefined) {
        issue(label + '索引中没有原文行 ' + (ref?.line ?? '?'));
      } else if (Object.hasOwn(ref, 'quote') && (!nonempty(ref.quote) || !row.includes(ref.quote))) {
        issue(label + '指定行 ' + (ref?.line ?? '?') + ' 无此引文，请对照当前 index.json');
      }
    }
  }
  return issues;
}
function md(text) {
  return text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replace(/([\\`*_#[\]|~])/g, '\\$1').replace(/\s*[\r\n]+\s*/g,' ');
}
function render(draft, lines) {
  const rows = new Map(lines.map(row => [row.line, row.text]));
  const out = ['# 客户访谈需求清单',''];
  if (!draft.items.length) out.push(md(draft.emptyReason),'');
  const used = new Set();
  for (const [kind,title] of kinds) {
    const items = draft.items.filter(item => item.kind === kind);
    if (!items.length) continue;
    out.push('## ' + title,'');
    for (const item of items) {
      out.push('- ' + md(item.summary));
      for (const ref of item.sources) {
        used.add(ref.line);
        out.push('  - “' + md(ref.quote ?? rows.get(ref.line)) + '” [原文 L' + ref.line + '](#L' + ref.line + ')');
      }
    }
    out.push('');
  }
  if (used.size) {
    out.push('## 引用的原文','');
    for (const row of lines.filter(row => used.has(row.line))) {
      out.push('<a id="L' + row.line + '"></a> **L' + row.line + '** ' + md(row.text),'');
    }
  }
  return out.join('\n') + '\n';
}
export function act(ctx, id) {
  const files = artifacts(ctx);
  if (id === 'index') {
    writeJSON(files.index,sourceLines(files.source));
  } else {
    const lines = readJSON(files.index);
    const draft = readJSON(files.draft);
    const issues = validateDraft(draft,lines);
    need(!issues.length, JSON.stringify({repairStep:id,issues}));
    writeFile(files.report, render(draft,lines));
  }
}
export function checks(ctx, id) {
  const files = artifacts(ctx);
  try {
    const lines = sourceLines(files.source);
    if (id === 'index') {
      need(JSON.stringify(readJSON(files.index)) === JSON.stringify(lines), '索引与当前原文不符');
      return [];
    }
    const draft = readJSON(files.draft);
    const issues = validateDraft(draft, lines);
    if (issues.length) return issues;
    if (!fs.existsSync(files.report) || fs.readFileSync(files.report,'utf8') !== render(draft,lines)) {
      return [{rule:'EXPORT',message:'请从已核对的草稿重新导出报告'}];
    }
    return [];
  } catch (err) {
    return [{rule:id === 'index' ? 'INDEX' : 'SOURCE',message:err.message}];
  }
}
