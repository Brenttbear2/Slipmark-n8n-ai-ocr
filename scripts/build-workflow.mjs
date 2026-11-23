// 產生「OCR Demo: 單據批次辨識」的工作流程 JSON → workflows/ocr-demo.dev.json
// 用法（在專案根目錄）：node scripts/build-workflow.mjs
//
// - 單一工作流程，不用子流程、不用 Code 節點。
// - 上傳頁面是獨立的靜態網頁（web/index.html，部署在 GitHub Pages），工作流程只提供 API。
// - Decision / OCR 節點沿用 M1 的設定（workflows/ocr-demo-process-document.dev.json）。
// - 節點與欄位 ID 由名稱雜湊產生，同樣的輸入每次產生的結果都一樣，git diff 只會出現真正的改動。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const m1 = JSON.parse(read('workflows/ocr-demo-process-document.dev.json'));

const hid = (key) => {
  const h = createHash('sha1').update('ocr-demo/' + key).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
let seq = 0;
const fid = (name) => hid(`field:${seq++}:${name}`);

const from = (wf, name, extra = {}) => {
  const n = structuredClone(wf.nodes.find((x) => x.name === name));
  return { ...n, id: hid('node:' + name), ...extra };
};
const node = (name, type, typeVersion, parameters, extra = {}) => ({ id: hid('node:' + name), name, type, typeVersion, position: [0, 0], parameters, ...extra });
const set = (fields, { keep = false, keepBinary = false } = {}) => ({
  ...(keep ? { includeOtherFields: true, include: 'all' } : {}),
  assignments: { assignments: fields.map(([name, type, value]) => ({ id: fid(name), name, type, value })) },
  options: { ...(keepBinary ? { stripBinary: false } : {}), ignoreConversionErrors: true },
});
const boolIf = (expr) => ({
  conditions: {
    options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 3 },
    combinator: 'and',
    conditions: [{ id: fid('cond'), leftValue: `={{ ${expr} }}`, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  },
  options: {},
});
const col = (id, type) => ({ id, displayName: id, required: false, defaultMatch: false, display: true, type, canBeUsedToMatch: true, readOnly: false, removed: false });
const tableInsert = (tableId, map, schema) => ({
  resource: 'row', operation: 'insert', dataTableId: { __rl: true, value: tableId, mode: 'id' },
  columns: { mappingMode: 'defineBelow', value: map, matchingColumns: [], schema, attemptToConvertTypes: false, convertFieldsToString: false },
  options: {},
});

const G = "$('Read Gate A').first().json";
const OCR = "$('OCR Agent').first().json.output";
const BATCH = "$('Batch Info').first().json";
const PO = `String((${OCR} ?? {})['採購單編號'] ?? '').trim()`;
const TOTAL = `(Number((${OCR} ?? {})['總價格']) || 0)`;
const TAX = `(Number((${OCR} ?? {})['稅金']) || 0)`;
const OCR_OK = `Array.isArray((${OCR} ?? {})['品項名稱'])`;

const resultFields = (o) => [
  ['batch_id', 'string', o.batch_id], ['file_name', 'string', o.file_name], ['PO_NO', 'string', o.PO_NO ?? ''],
  ['route', 'string', o.route], ['reason', 'string', o.reason], ['intake', 'string', o.intake],
  ['intake_p', 'number', o.intake_p], ['po_p', 'number', o.po_p], ['total_price', 'number', o.total_price ?? 0], ['deleted_items', 'number', o.deleted_items ?? 0],
];

// 兩個 Webhook 都用 Basic Auth 保護（帳密存在 n8n 憑證裡，不進 repo；換密碼直接改 n8n 憑證，不必重新部署）
const BASIC_AUTH = { credentials: { httpBasicAuth: { id: 'DQSaOMYmD13n1Mdl', name: 'OCR Demo 上傳頁 Basic Auth' } } };

const nodes = [
  // ── 登入檢查（上傳頁面的登入框用來確認帳密）──
  node('Webhook Login', 'n8n-nodes-base.webhook', 2.2, { httpMethod: 'GET', path: 'ocr-demo', authentication: 'basicAuth', responseMode: 'responseNode', options: {} },
    { ...BASIC_AUTH, webhookId: hid('webhook:page'), notes: '上傳頁面的登入框用來確認帳密：GET /webhook/ocr-demo。帳密正確回 { ok: true }，錯誤由 n8n 直接回 401。' }),
  node('Respond Login', 'n8n-nodes-base.respondToWebhook', 1.5, { respondWith: 'json', responseBody: '{ "ok": true }', options: {} },
    { notes: '帳密正確才會到這裡' }),
  // ── 上傳入口 ──
  node('Webhook Upload', 'n8n-nodes-base.webhook', 2.2, { httpMethod: 'POST', path: 'ocr-demo', authentication: 'basicAuth', responseMode: 'streaming', options: {} },
    { ...BASIC_AUTH, webhookId: hid('webhook:upload'), notes: '上傳頁面送出照片：POST /webhook/ocr-demo（multipart，每張照片一個 binary；頁面自己帶 Authorization 標頭）。串流回應：每張完成回傳一次進度，最後回傳整批結果。' }),
  node('Split Files', 'n8n-nodes-base.splitOut', 1, { fieldToSplitOut: '$binary', include: 'noOtherFields', options: { includeBinary: true } },
    { notes: 'One item per uploaded file (splits the binary properties).' }),
  node('Limit 20 Files', 'n8n-nodes-base.limit', 1, { maxItems: 20 }),
  node('Batch Info', 'n8n-nodes-base.set', 3.4, set([
    ['batch_id', 'string', "={{ 'B' + $today.toFormat('yyyyMMdd') + '-' + $execution.id }}"],
    ['file_name', 'string', '={{ $binary[Object.keys($binary)[0]].fileName }}'],
    ['started_at', 'number', '={{ $now.toMillis() }}'],
  ], { keep: true, keepBinary: true })),
  node('Loop Over Files', 'n8n-nodes-base.splitInBatches', 3, { options: {} }, { notes: 'One file per iteration; each file writes its result row before the next starts.' }),
  // ── 每張：Decision 關卡 A ──
  node('Check Image', 'n8n-nodes-base.editImage', 2, { operation: 'information', dataPropertyName: '={{ Object.keys($binary)[0] }}' },
    { onError: 'continueRegularOutput', notes: 'Reads image size. A corrupt file continues with an error field → Skip Result marks it 失敗.' }),
  from(m1, 'Normalize For Decision', { onError: 'continueRegularOutput' }),
  from(m1, 'Decision Image Base64', { onError: 'continueRegularOutput' }),
  from(m1, 'Gate A Decision'),
  from(m1, 'Merge Gate A'),
  node('Read Gate A', 'n8n-nodes-base.set', 3.4, set([
    ['batch_id', 'string', "={{ $('Loop Over Files').item.json.batch_id }}"],
    ['file_name', 'string', "={{ $('Loop Over Files').item.json.file_name }}"],
    ['image_ok', 'boolean', '={{ !!$json.size }}'],
    ['image_error', 'string', "={{ String($json.error?.message ?? $json.error ?? '') }}"],
    ['gate_ok', 'boolean', '={{ $json.statusCode === 200 && !!$json.body?.answers }}'],
    ['intake', 'string', "={{ ({ ok: '進貨單據', not_doc: '非進貨單據', unreadable: '影像不清' })[$json.body?.answers?.intake?.choice] ?? '未知' }}"],
    ['intake_p', 'number', '={{ Math.round((($json.body?.answers?.intake?.probabilities ?? {})[$json.body?.answers?.intake?.choice] ?? 0) * 1000) / 10 }}'],
    ['po_p', 'number', "={{ typeof $json.body?.answers?.has_po_no?.noul === 'number' ? Math.round($json.body.answers.has_po_no.noul * 1000) / 10 : null }}"],
  ], { keep: true, keepBinary: true })),
  node('Needs OCR?', 'n8n-nodes-base.if', 2.4, boolIf("$json.image_ok && !($json.gate_ok && ['非進貨單據', '影像不清'].includes($json.intake) && $json.intake_p >= 70)"),
    { notes: 'false = 圖片無法讀取（失敗），或 Decision 判斷為非進貨單據／影像不清且信心度 ≥ 70%（退回）→ 不跑 OCR' }),
  node('Skip Result', 'n8n-nodes-base.set', 3.4, set(resultFields({
    batch_id: '={{ $json.batch_id }}', file_name: '={{ $json.file_name }}',
    route: "={{ $json.image_ok ? '退回' : '失敗' }}",
    reason: "={{ !$json.image_ok ? '圖片無法讀取，檔案可能損毀：' + $json.image_error : ($json.intake === '非進貨單據' ? '非進貨單據' : '影像不清，請重新拍攝') }}",
    intake: "={{ $json.image_ok ? $json.intake : '' }}", intake_p: '={{ $json.image_ok ? $json.intake_p : null }}', po_p: '={{ $json.image_ok ? $json.po_p : null }}',
  })), { notes: '退回 / 失敗：寫一筆結果，不跑 OCR' }),
  // ── 每張：OCR 與規則 ──
  // 上傳 Webhook 是串流模式，Agent 預設會把輸出改送到串流、不交給 Output Parser，所以要關掉。
  (() => { const n = from(m1, 'OCR Agent'); n.parameters.options = { ...n.parameters.options, enableStreaming: false }; return n; })(),
  from(m1, 'OCR Model'),
  from(m1, 'OCR Output Parser'),
  from(m1, 'OCR Fix Model'),
  node('Split OCR Items', 'n8n-nodes-base.splitOut', 1, { fieldToSplitOut: 'output.品項名稱', include: 'noOtherFields', options: {} },
    { alwaysOutputData: true, onError: 'continueRegularOutput', notes: 'Always outputs at least one item so the loop continues even with 0 items / OCR failure.' }),
  node('Line Amounts', 'n8n-nodes-base.set', 3.4, set([
    ['item_name', 'string', "={{ $json['項目'] ?? '' }}"],
    ['deleted', 'boolean', "={{ $json['已刪除'] === true }}"],
    ['line', 'number', "={{ Math.round((Number($json['單價']) || 0) * (Number($json['數量']) || 0)) }}"],
    ['line_active', 'number', "={{ $json['已刪除'] === true ? 0 : Math.round((Number($json['單價']) || 0) * (Number($json['數量']) || 0)) }}"],
    ['deleted_n', 'number', "={{ $json['已刪除'] === true ? 1 : 0 }}"],
    ['item_n', 'number', "={{ $json['項目'] === undefined ? 0 : 1 }}"],
  ])),
  node('Real Items Only', 'n8n-nodes-base.filter', 2.2, boolIf('$json.item_n === 1')),
  node('Write Item Rows', 'n8n-nodes-base.dataTable', 1.1, tableInsert('CfonWvfPsTnutI6Z', {
    PO_NO: `={{ Number(String((${OCR} ?? {})['採購單編號'] ?? '').trim()) || null }}`,
    Total_price: `={{ Number((${OCR} ?? {})['總價格']) || 0 }}`,
    Items: '={{ $json.item_name }}', Deleted: '={{ $json.deleted }}',
    batch_id: `={{ ${G}.batch_id }}`, file_name: `={{ ${G}.file_name }}`,
  }, [col('PO_NO', 'number'), col('Total_price', 'number'), col('Items', 'string'), col('Deleted', 'boolean'), col('batch_id', 'string'), col('file_name', 'string')])),
  node('Sum Lines', 'n8n-nodes-base.summarize', 1.1, {
    fieldsToSummarize: { values: ['line', 'line_active', 'deleted_n', 'item_n'].map((field) => ({ aggregation: 'sum', field })) }, options: {},
  }),
  node('Check Rules', 'n8n-nodes-base.set', 3.4, set([
    ['batch_id', 'string', `={{ ${G}.batch_id }}`], ['file_name', 'string', `={{ ${G}.file_name }}`],
    ['intake', 'string', `={{ ${G}.intake }}`], ['intake_p', 'number', `={{ ${G}.intake_p }}`], ['po_p', 'number', `={{ ${G}.po_p }}`],
    ['PO_NO', 'string', `={{ ${PO} }}`],
    ['total_price', 'number', `={{ ${TOTAL} }}`],
    ['deleted_items', 'number', '={{ $json.sum_deleted_n }}'],
    ['gate_note', 'string', `={{ !${G}.gate_ok ? 'Decision 呼叫失敗' : (${G}.intake_p < 70 ? '單據類型不確定' : '') }}`],
    ['ocr_ok', 'boolean', `={{ ${OCR_OK} }}`],
    ['r1_fail', 'boolean', `={{ ${OCR_OK} && !/^5100\\d{6}$/.test(${PO}) }}`],
    ['r2_fail', 'boolean', `={{ ${OCR_OK} && Math.abs($json.sum_line + ${TAX} - ${TOTAL}) > 1 && Math.abs($json.sum_line_active + ${TAX} - ${TOTAL}) > 1 }}`],
    ['r3_fail', 'boolean', `={{ ${OCR_OK} && ($json.sum_item_n === 0 || !${PO} || ${TOTAL} <= 0) }}`],
    // 以下只給上傳頁面的明細面板用（不寫進資料表）
    ['delivery_date', 'string', `={{ String((${OCR} ?? {})['送貨日期'] ?? '') }}`],
    ['tax', 'number', `={{ ${TAX} }}`],
    ['line_sum', 'number', '={{ $json.sum_line }}'],
    ['line_sum_active', 'number', '={{ $json.sum_line_active }}'],
    ['items', 'array', `={{ (${OCR} ?? {})['品項名稱'] ?? [] }}`],
  ]), { notes: 'R1 PO = 5100 + 6 digits｜R2 sum(round(單價×數量)) + 稅金 ≈ 總價格 (±1, with or without deleted items)｜R3 required fields' }),
  node('OCR Result', 'n8n-nodes-base.set', 3.4, set([
    ['reason', 'string', "={{ [$json.gate_note, $json.ocr_ok ? '' : 'OCR 擷取失敗', $json.r1_fail ? 'R1 採購單編號格式不符' : '', $json.r2_fail ? 'R2 金額加總不符' : '', $json.r3_fail ? 'R3 必填欄位缺漏' : ''].filter(Boolean).join('；') }}"],
    ['route', 'string', "={{ $json.gate_note || !$json.ocr_ok || $json.r1_fail || $json.r2_fail || $json.r3_fail ? '待覆核' : '自動入庫' }}"],
  ], { keep: true })),
  node('Write Result Row', 'n8n-nodes-base.dataTable', 1.1, tableInsert('u0vMZI8Uw4bpjnyZ',
    Object.fromEntries(['batch_id', 'file_name', 'PO_NO', 'route', 'reason', 'intake', 'intake_p', 'po_p', 'total_price', 'deleted_items'].map((k) => [k, `={{ $json.${k} }}`])),
    [col('batch_id', 'string'), col('file_name', 'string'), col('PO_NO', 'string'), col('route', 'string'), col('reason', 'string'), col('intake', 'string'), col('intake_p', 'number'), col('po_p', 'number'), col('total_price', 'number'), col('deleted_items', 'number')])),
  node('Report Progress', 'n8n-nodes-base.respondToWebhook', 1.5, {
    respondWith: 'json',
    responseBody: `={{ { type: 'progress', done: $runIndex + 1, total: $('Batch Info').all().length, file_name: $json.file_name, route: $json.route, file: { file_name: $json.file_name, route: $json.route, reason: $json.reason, PO_NO: $json.PO_NO, total_price: $json.total_price, deleted_items: $json.deleted_items, intake: $json.intake, intake_p: $json.intake_p, po_p: $json.po_p, delivery_date: $json.delivery_date ?? '', tax: $json.tax ?? null, line_sum: $json.line_sum ?? null, line_sum_active: $json.line_sum_active ?? null, items: $json.items ?? [] } } }}`,
    options: { enableStreaming: true },
  }, { notes: '每張辨識完，串流回傳一次進度與這張的明細（品項、送貨日期、稅金、加總）給上傳頁面，再寫入結果列' }),
  // ── 整批完成：回傳給頁面 ──
  node('Aggregate Results', 'n8n-nodes-base.aggregate', 1, {
    aggregate: 'aggregateAllItemData', destinationFieldName: 'files', include: 'specifiedFields',
    fieldsToInclude: 'file_name,route,reason,PO_NO,total_price,deleted_items', options: {},
  }, { notes: '每張單據的結果合成一個清單' }),
  node('Respond Upload', 'n8n-nodes-base.respondToWebhook', 1.5, {
    respondWith: 'json',
    responseBody: `={{ { type: 'result', batch_id: ${BATCH}.batch_id, seconds: Math.round(($now.toMillis() - ${BATCH}.started_at) / 1000), files: $json.files } }}`,
    options: { enableStreaming: true },
  }, { notes: '串流回傳最後一段 { type: result, batch_id, seconds, files[] } 給上傳頁面' }),
  // ── 說明 ──
  node('說明：Decision 關卡 A 的問題', 'n8n-nodes-base.stickyNote', 1, { color: 6, width: 700, height: 900, content: "## 🧭 Decision 關卡 A（Microsoft-Decision-1.1）\n節點：**Gate A Decision**（HTTP `POST /api/alpha/decisions`）\n輸入：Normalize For Decision 縮到最長邊 1568 px 的 JPEG\n只判斷「這張要不要跑 OCR」，**不擷取任何欄位**。\n\n---\n### 問題 1　`intake`（choice 單選）\n**這張圖片能否進行進貨單據辨識？**\n- `ok`（寫入「進貨單據」）：供應商的進貨單據（送貨單、出貨單、交貨單、銷貨單、估價單、發票等），有品項明細\n- `not_doc`（寫入「非進貨單據」）：不是進貨單據（商品照片、空白頁或其他文件）\n- `unreadable`（寫入「影像不清」）：是單據，但模糊、嚴重裁切或無法辨識\n\n→ 寫入 `intake`（中文選項）與 `intake_p`（信心度 %）\n→ `not_doc` / `unreadable` 且信心度 ≥ 70%：**退回**，不跑 OCR（Needs OCR? = false）\n→ 其他情況照跑 OCR；若信心度 < 70%，加註「單據類型不確定」並轉**待覆核**\n\n---\n### 問題 2　`has_po_no`（noul 是 / 否機率）\n**單據上是否有以 5100 開頭的 10 碼採購單編號（通常為手寫）？**\n\n→ 寫入 `po_p`（有採購單號的機率 %）\n→ 目前**只記錄**在 OCR_DEMO_RESULTS，不影響分流（PO 格式由 R1 檢查）\n\n---\n⚠️ 呼叫失敗（非 200）時不退回，照跑 OCR，並加註「Decision 呼叫失敗」轉待覆核。\n刪除線（`已刪除`）不是這裡判斷的，由 ③ OCR Agent 逐筆標記。" }),
  node('說明：資料表欄位對照', 'n8n-nodes-base.stickyNote', 1, { color: 4, width: 700, height: 780, content: "## 📋 資料表欄位對照\nn8n 資料表的欄位名稱只能用英文，對照如下。\n\n### OCR_DEMO_RESULTS（每張單據一筆）\n- `batch_id`：批次編號（B 日期 - 執行編號）\n- `file_name`：檔名\n- `route`：處理結果（自動入庫／待覆核／退回／失敗）\n- `reason`：待覆核、退回或失敗的原因\n- `PO_NO`：採購單編號\n- `total_price`：總價格（含稅）\n- `deleted_items`：被劃掉的品項數\n- `intake`：Decision 判斷的單據類型（進貨單據／非進貨單據／影像不清／未知）\n- `intake_p`：上面判斷的信心度（%）\n- `po_p`：Decision 認為有 5100 採購單號的機率（%）\n\n### OCR_DEMO_ITEMS（每個品項一筆，只寫有跑 OCR 的單據）\n- `batch_id`、`file_name`：同上\n- `PO_NO`：採購單編號\n- `Items`：品項名稱\n- `Total_price`：整張單據的總價格\n- `Deleted`：是否被劃掉（true = 已劃掉）\n\n---\n註：2026-11-22 以前的舊資料，`route`／`intake` 是英文代碼，`intake_p`／`po_p` 是 0～1 的小數。" }),
  node('說明：上傳頁面', 'n8n-nodes-base.stickyNote', 1, { color: 5, width: 460, height: 300, content: "## 🌐 上傳頁面（API）\n頁面是獨立的靜態網頁：repo 的 `web/index.html`，部署在 GitHub Pages。這個工作流程只提供 API：\n- 登入檢查：`GET /webhook/ocr-demo`\n- 上傳：`POST /webhook/ocr-demo`（串流：每張一段進度，最後一段是整批結果）\n\n兩者都用 Basic Auth（n8n 憑證「OCR Demo 上傳頁 Basic Auth」）。" }),
];

const LAYOUT = {
  'Webhook Login': [0, -560], 'Respond Login': [240, -560],
  'Webhook Upload': [0, 100],
  'Split Files': [240, 100], 'Limit 20 Files': [460, 100], 'Batch Info': [680, 100],
  'Loop Over Files': [920, 100],
  'Check Image': [1160, 100], 'Normalize For Decision': [1380, 260], 'Decision Image Base64': [1600, 260], 'Gate A Decision': [1820, 260], 'Merge Gate A': [2040, 100], 'Read Gate A': [2260, 100],
  'Needs OCR?': [2500, 100], 'Skip Result': [2740, -60],
  'OCR Agent': [2740, 300], 'OCR Model': [2660, 520], 'OCR Output Parser': [2880, 520], 'OCR Fix Model': [2880, 700],
  'Split OCR Items': [3140, 300], 'Line Amounts': [3360, 300], 'Real Items Only': [3580, 160], 'Write Item Rows': [3800, 160], 'Sum Lines': [3580, 420], 'Check Rules': [3800, 420], 'OCR Result': [4020, 420],
  'Report Progress': [4260, -60], 'Write Result Row': [4480, -60],
  'Aggregate Results': [1160, -300], 'Respond Upload': [1380, -300],
  '說明：Decision 關卡 A 的問題': [-760, -360], '說明：資料表欄位對照': [-760, 580], '說明：上傳頁面': [520, -660],
};
for (const n of nodes) { if (!LAYOUT[n.name]) throw new Error('no layout for ' + n.name); n.position = LAYOUT[n.name]; }

const L = (to, index = 0) => ({ node: to, type: 'main', index });
const connections = {
  'Webhook Login': { main: [[L('Respond Login')]] },
  'Webhook Upload': { main: [[L('Split Files')]] },
  'Split Files': { main: [[L('Limit 20 Files')]] },
  'Limit 20 Files': { main: [[L('Batch Info')]] },
  'Batch Info': { main: [[L('Loop Over Files')]] },
  'Loop Over Files': { main: [[L('Aggregate Results')], [L('Check Image')]] },
  'Check Image': { main: [[L('Merge Gate A', 0), L('Normalize For Decision')]] },
  'Normalize For Decision': { main: [[L('Decision Image Base64')]] },
  'Decision Image Base64': { main: [[L('Gate A Decision')]] },
  'Gate A Decision': { main: [[L('Merge Gate A', 1)]] },
  'Merge Gate A': { main: [[L('Read Gate A')]] },
  'Read Gate A': { main: [[L('Needs OCR?')]] },
  'Needs OCR?': { main: [[L('OCR Agent')], [L('Skip Result')]] },
  'OCR Model': { ai_languageModel: [[{ node: 'OCR Agent', type: 'ai_languageModel', index: 0 }]] },
  'OCR Output Parser': { ai_outputParser: [[{ node: 'OCR Agent', type: 'ai_outputParser', index: 0 }]] },
  'OCR Fix Model': { ai_languageModel: [[{ node: 'OCR Output Parser', type: 'ai_languageModel', index: 0 }]] },
  'OCR Agent': { main: [[L('Split OCR Items')]] },
  'Split OCR Items': { main: [[L('Line Amounts')]] },
  'Line Amounts': { main: [[L('Real Items Only'), L('Sum Lines')]] },
  'Real Items Only': { main: [[L('Write Item Rows')]] },
  'Sum Lines': { main: [[L('Check Rules')]] },
  'Check Rules': { main: [[L('OCR Result')]] },
  'Skip Result': { main: [[L('Report Progress')]] },
  'OCR Result': { main: [[L('Report Progress')]] },
  'Report Progress': { main: [[L('Write Result Row')]] },
  'Write Result Row': { main: [[L('Loop Over Files')]] },
  'Aggregate Results': { main: [[L('Respond Upload')]] },
};

// 畫布群組（n8n 2.28+）：成員要是一段相連、單一入口與出口的節點，且不能含觸發節點。
const GROUPS = [
  ['① 接收上傳與拆檔', '一個檔案拆成一筆 → 單批最多 20 張 → 產生 batch_id', ['Split Files', 'Limit 20 Files', 'Batch Info']],
  ['② Decision 關卡 A（Microsoft-Decision-1.1）', '檢查圖片 → 縮圖 → 問決策模型：是不是進貨單據？有沒有 5100 編號？→ 整理成 intake / 機率',
    ['Check Image', 'Normalize For Decision', 'Decision Image Base64', 'Gate A Decision', 'Merge Gate A', 'Read Gate A']],
  ['③ OCR 擷取', '原尺寸圖片交給 LLM 擷取欄位，逐筆標記刪除線；輸出格式不符時自動修正', ['OCR Agent', 'OCR Model', 'OCR Output Parser', 'OCR Fix Model']],
  ['④ 規則檢查 R1～R3 與寫入品項', '品項寫入 OCR_DEMO_ITEMS；逐筆四捨五入加總後檢查 R1 編號格式、R2 金額、R3 必填 → 自動入庫或待覆核',
    ['Split OCR Items', 'Line Amounts', 'Real Items Only', 'Write Item Rows', 'Sum Lines', 'Check Rules', 'OCR Result']],
  ['⑤ 彙總與回傳', '整批跑完後，把每張單據的結果合成清單，回傳給上傳頁面顯示', ['Aggregate Results', 'Respond Upload']],
];
const nodeGroups = GROUPS.map(([name, description, members]) => ({
  id: hid('group:' + name), name, description,
  nodeIds: members.map((m) => { const n = nodes.find((x) => x.name === m); if (!n) throw new Error('group member missing: ' + m); return n.id; }),
}));

const wf = { name: 'OCR Demo: 單據批次辨識', nodes, connections, nodeGroups, settings: { executionOrder: 'v1' } };
fs.writeFileSync(path.join(root, 'workflows/ocr-demo.dev.json'), JSON.stringify(wf, null, 2) + '\n');
console.log(`written workflows/ocr-demo.dev.json: ${nodes.length} nodes (${nodes.filter((n) => !n.type.endsWith('stickyNote')).length} without sticky notes), ${nodeGroups.length} groups`);
