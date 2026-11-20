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
| `docs/` | 設計文件（**不進版控**） |
| `CHANGELOG.md` | 版本紀錄 |

## 版本控制規則

1. **線上能跑的工作流不直接修改。** 所有變更先改 `workflows/*.dev.json`，確認後再部署成 n8n 上的**新**工作流。
2. **commit 前必須先經過審閱。** Claude 只準備變更並列出 diff 與 commit 訊息，經同意後才送出。
3. 每一個有意義的修改都要 commit，訊息格式：`類型: 說明`（`feat` 新功能、`fix` 修正、`docs` 文件、`refactor` 重構、`chore` 雜項）。
4. 每次部署到 n8n 前打 tag（`vX.Y.Z`），並在 `CHANGELOG.md` 記錄部署後的 n8n workflow ID。
5. 從 n8n 上回匯出的版本，也要 commit，避免 UI 上的修改沒有紀錄。
