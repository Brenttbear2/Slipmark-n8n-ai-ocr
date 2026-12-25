// 把 skills/*/SKILL.md 寫進 n8n 的資料表 OCR_DEMO_SKILLS，下一批上傳就會用新內容，不必重新部署流程。
// 用法（在專案根目錄）：
//   node scripts/sync-skills.mjs          正式的資料表
//   node scripts/sync-skills.mjs --dev    測試用的 [DEV] 資料表
//
// 改了 SKILL.md 的內容，version 就要加 1：版本沒加、或資料表裡的版本比較新，都不會覆蓋。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { call } from './n8n-api.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../skills');
const tableName = (process.argv.includes('--dev') ? '[DEV] ' : '') + 'OCR_DEMO_SKILLS';

function parse(name) {
  const text = fs.readFileSync(path.join(dir, name, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`skills/${name}/SKILL.md 缺少開頭的 --- 區塊`);
  const head = Object.fromEntries(m[1].split('\n').map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
  const version = Number(head.version);
  if (head.name !== name || !head.title || !head.description || !Number.isInteger(version)) throw new Error(`skills/${name}/SKILL.md 的 name（要和資料夾同名）、title、description、version 有缺漏`);
  return { skill_name: name, title: head.title, description: head.description, body: m[2].trim(), version };
}

const skills = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => parse(d.name));
const table = (await call('GET', '/data-tables?limit=100')).data.find((t) => t.name === tableName);
if (!table) throw new Error(`n8n 裡沒有資料表「${tableName}」`);
const current = (await call('GET', `/data-tables/${table.id}/rows?limit=100`)).data;

let blocked = false;
for (const s of skills) {
  const old = current.find((r) => r.skill_name === s.skill_name);
  if (old && ['title', 'description', 'body', 'version'].every((k) => old[k] === s[k])) { console.log(`${s.skill_name} v${s.version}：沒有變更`); continue; }
  if (old && old.version >= s.version) { console.error(`${s.skill_name}：內容不同，但資料表已是 v${old.version}，檔案是 v${s.version}。請先把檔案的 version 改成 ${old.version + 1}`); blocked = true; continue; }
  await call('POST', `/data-tables/${table.id}/rows/upsert`, {
    filter: { type: 'and', filters: [{ columnName: 'skill_name', condition: 'eq', value: s.skill_name }] },
    data: { ...s, enabled: old ? old.enabled : true },
  });
  console.log(`${s.skill_name} v${s.version}：已${old ? `更新（原本 v${old.version}）` : '新增'}`);
}
if (blocked) process.exitCode = 1;
