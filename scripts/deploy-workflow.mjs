// 把 workflows/ocr-demo.dev.json 更新到 n8n，並重新發佈。
// 用法（在專案根目錄）：node scripts/deploy-workflow.mjs [workflowId]
//
// API 位址與金鑰的讀取方式見 n8n-api.mjs。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { call } from './n8n-api.mjs';

const DEFAULT_ID = '9nvCBw30PdFMa9Uo'; // OCR Demo系統-Slipmark 單準
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const id = process.argv[2] || DEFAULT_ID;

const wf = JSON.parse(fs.readFileSync(path.join(root, 'workflows/ocr-demo.dev.json'), 'utf8'));
const body = { name: wf.name, nodes: wf.nodes, connections: wf.connections, settings: wf.settings };
const out = await call('PUT', `/workflows/${id}`, wf.nodeGroups ? { ...body, nodeGroups: wf.nodeGroups } : body);
console.log(`updated ${out.id}: ${out.nodes.length} nodes, groups on server: ${(out.nodeGroups ?? []).length}`);
await call('POST', `/workflows/${id}/activate`);
console.log('published');
