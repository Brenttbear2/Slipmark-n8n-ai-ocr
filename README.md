# n8n AI OCR Demo

採購單 AI OCR 示範系統。以 n8n 工作流「openrouter OCR 測試」（`rM1YZzuK7SQE3tjr`）為基礎往外擴充。

## 環境

- n8n：OCI VM（2 OCPU / 12 GB）上的 Docker，資料庫為 SQLite，透過 Tailscale 連線
- 儲存：n8n Data Table
- OCR 模型：OpenRouter（Gemini）
- 規劃中：Microsoft-Decision-1.1（決策模型），見 [docs/decision-model-design.md](docs/decision-model-design.md)

## 目錄

| 路徑 | 說明 |
|---|---|
| `workflows/original/` | 從 n8n 匯出的**原始備份，永不修改** |
| `workflows/*.dev.json` | 開發中的工作流（所有修改都在這裡） |
| `web/index.html` | 上傳頁面（單一 HTML，原生 JavaScript），部署在 GitHub Pages |
| `.github/workflows/pages.yml` | push 到 main 時把 `web/` 部署到 GitHub Pages |
| `scripts/build-workflow.mjs` | 產生 `workflows/ocr-demo.dev.json` |
| `scripts/deploy-workflow.mjs` | 把 `workflows/ocr-demo.dev.json` 更新到 n8n 並發佈 |
| `docs/` | 設計文件（**不進版控**） |
| `CHANGELOG.md` | 版本紀錄 |

## 上傳頁面

前端和後端分開：頁面是 GitHub Pages 上的靜態網頁，n8n 工作流程只提供 API。

- 頁面：GitHub Pages（`web/index.html`）。第一次使用前，到 repo 的 Settings → Pages，把 Source 設為「GitHub Actions」
- API 網址寫在 `web/index.html` 的 `API` 常數
- 登入檢查：`GET /webhook/ocr-demo`，帳密正確回 `{ "ok": true }`，錯誤回 401
- 上傳：`POST /webhook/ocr-demo`（multipart，每張照片一個檔案），以串流回應（每行一段 JSON，內容在 `content`）：每辨識完一張回傳 `{ type: "progress", done, total, file_name, route, file }`（`file` 含品項、送貨日期、稅金、品項加總、系統初判，給明細面板用），最後一段是 `{ type: "result", batch_id, seconds, files[] }`
- 兩支 API 都有 Basic Auth（n8n 憑證「OCR Demo 上傳頁 Basic Auth」），頁面登入後自己帶 `Authorization` 標頭；換帳密直接改 n8n 憑證，不必重新部署
- 帳密只存在瀏覽器分頁（sessionStorage），關掉分頁就要重新登入
- 網址加 `?demo`（例如直接打開本機的 `web/index.html?demo`）會顯示範例資料，不連 n8n，方便調整畫面

修改流程：

- 只改頁面：改 `web/index.html`，審閱後 commit、push，GitHub Actions 會自動部署
- 改工作流程：改 `scripts/build-workflow.mjs` → `node scripts/build-workflow.mjs` → `node scripts/deploy-workflow.mjs`（API 金鑰讀自環境變數或 `~/.claude.json`，不進 repo）→ 審閱 diff 後 commit

## 版本控制規則

1. **線上能跑的工作流不直接修改。** 所有變更先改 `workflows/*.dev.json`，確認後再部署成 n8n 上的**新**工作流。
2. **commit 前必須先經過審閱。** Claude 只準備變更並列出 diff 與 commit 訊息，經同意後才送出。
3. 每一個有意義的修改都要 commit，訊息格式：`類型: 說明`（`feat` 新功能、`fix` 修正、`docs` 文件、`refactor` 重構、`chore` 雜項）。
4. 每次部署到 n8n 前打 tag（`vX.Y.Z`），並在 `CHANGELOG.md` 記錄部署後的 n8n workflow ID。
5. 從 n8n 上回匯出的版本，也要 commit，避免 UI 上的修改沒有紀錄。
