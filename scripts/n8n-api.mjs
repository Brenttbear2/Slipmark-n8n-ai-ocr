// n8n Public API 的共用呼叫。位址與金鑰依序讀取：
// 環境變數 N8N_API_URL / N8N_API_KEY → ~/.claude.json 裡 n8n-mcp 的設定。金鑰不會寫進 repo，也不會印出來。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function apiConfig() {
  if (process.env.N8N_API_URL && process.env.N8N_API_KEY) return { url: process.env.N8N_API_URL, key: process.env.N8N_API_KEY };
  const env = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')).mcpServers?.['n8n-mcp']?.env ?? {};
  if (!env.N8N_API_URL || !env.N8N_API_KEY) throw new Error('找不到 N8N_API_URL / N8N_API_KEY');
  return { url: env.N8N_API_URL, key: env.N8N_API_KEY };
}

const { url, key } = apiConfig();
const base = url.replace(/\/$/, '') + '/api/v1';

export async function call(method, p, body) {
  const res = await fetch(base + p, { method, headers: { 'X-N8N-API-KEY': key, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p} → HTTP ${res.status} ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : {};
}
