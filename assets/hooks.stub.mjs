import path from 'node:path';
import { readJSON } from './lib.mjs';

// Replace this adapter with the work-specific tool and checks before the first trial.
export function artifacts(ctx) {
  const spec = readJSON(path.join(ctx.root, 'spec.json'));
  return Object.fromEntries(spec.steps.flatMap(s => s.evidence.map(ref => [ref, path.join(ctx.dir, ref)])));
}
export function act(ctx, step) {
  throw new Error('请绑定实际工作工具：' + step);
}
export function checks(ctx, step) {
  return [{rule: 'unbound', message: '请实现实际产物校验：' + step}];
}
