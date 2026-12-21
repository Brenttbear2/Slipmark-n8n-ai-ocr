// 把 workflows/ocr-demo.dev.json 更新到 n8n，並重新發佈。
// 用法（在專案根目錄）：node scripts/deploy-workflow.mjs [workflowId]
//
// API 位址與金鑰依序讀取：環境變數 N8N_API_URL / N8N_API_KEY → ~/.claude.json 裡 n8n-mcp 的設定。
// 金鑰不會寫進 repo，也不會印出來。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ID = '9nvCBw30PdFMa9Uo'; // OCR Demo系統-Slipmark 單準
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const id = process.argv[2] || DEFAULT_ID;

function apiConfig() {
  if (process.env.N8N_API_URL && process.env.N8N_API_KEY) return { url: process.env.N8N_API_URL, key: process.env.N8N_API_KEY };
  const env = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')).mcpServers?.['n8n-mcp']?.env ?? {};
  if (!env.N8N_API_URL || !env.N8N_API_KEY) throw new Error('找不到 N8N_API_URL / N8N_API_KEY');
  return { url: env.N8N_API_URL, key: env.N8N_API_KEY };
}

const { url, key } = apiConfig();
const base = url.replace(/\/$/, '') + '/api/v1';
const call = async (method, p, body) => {
  const res = await fetch(base + p, { method, headers: { 'X-N8N-API-KEY': key, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p} → HTTP ${res.status} ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : {};
};

const wf = JSON.parse(fs.readFileSync(path.join(root, 'workflows/ocr-demo.dev.json'), 'utf8'));
const body = { name: wf.name, nodes: wf.nodes, connections: wf.connections, settings: wf.settings };
const out = await call('PUT', `/workflows/${id}`, wf.nodeGroups ? { ...body, nodeGroups: wf.nodeGroups } : body);
console.log(`updated ${out.id}: ${out.nodes.length} nodes, groups on server: ${(out.nodeGroups ?? []).length}`);
await call('POST', `/workflows/${id}/activate`);
console.log('published');
