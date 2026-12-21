![Slipmark 單準：讓每張單據都對得上](assets/banner.png)

# Slipmark 單準

**讓每張單據都對得上。** 送貨單 AI 辨識與核對（n8n AI OCR Demo）

用 n8n 與 AI 辨識進貨送貨單：一次上傳多張照片，自動讀出採購單號、品項與金額，並判斷每張單據可以直接存檔，還是需要人工覆核。

AI OCR for supplier delivery slips, built with n8n. Batch-upload photos, extract the PO number, line items and totals, and route each slip to auto-intake or manual review.

- **免登入看範例**：https://brenttbear2.github.io/Slipmark-n8n-ai-ocr/?demo （虛構資料，不會實際辨識）
- **展示網站**：https://brenttbear2.github.io/Slipmark-n8n-ai-ocr/ （需要帳號，僅供展示）

## 畫面

**上傳辨識**：左邊上傳照片，中間列出每張單據的結果，右邊是品項明細與金額核對。

![上傳辨識畫面](assets/screenshot-upload.png)

| 歷史紀錄：修正單號與總價、標記已處理 | 登入頁 |
|---|---|
| ![歷史紀錄畫面](assets/screenshot-history.png) | ![登入頁](assets/screenshot-login.png) |

<sub>截圖中的檔名、單號與金額都是虛構的範例資料。</sub>

## 功能

- **批次上傳**：一次最多 20 張 JPG / PNG
- **單據把關**：先判斷照片是不是進貨單據、有沒有採購單號，不是就直接退回，不浪費 OCR
- **OCR 擷取**：採購單號、送貨日期、品項（名稱、單價、數量、單位）、稅金、總價格
- **手寫刪除線**：辨識被手寫劃掉的品項，金額核對時排除
- **規則檢查**：依下方規則把單據分成「已存檔」「待覆核」「退回」「失敗」
- **即時結果**：每辨識完一張就顯示在頁面上；點選單據可看原圖、品項明細與金額核對
- **歷史紀錄**：查詢以前上傳過的單據，可依處理狀態、結果、期間、採購單號或檔名篩選；待覆核、退回、失敗的單據可以修正採購單號與總價、加上備註並標記為「已處理」（AI 原本讀到的值會保留）；也可以勾選單據批次刪除

## 運作方式

```
瀏覽器（GitHub Pages 上的靜態網頁）
   │  上傳照片（Basic Auth）
   ▼
n8n 工作流程
   ├─ 決策模型：是不是進貨單據？有沒有採購單號？ ── 否 → 退回
   ├─ OCR：擷取欄位與品項（含刪除線標記）
   ├─ 規則檢查 R1～R3 ── 不通過 → 待覆核
   ├─ 寫入資料表
   └─ 每張完成就串流回傳結果給網頁
```

前端和後端分開：網頁只負責上傳與顯示，所有 AI 呼叫、規則判斷與資料儲存都在 n8n 裡，金鑰不會出現在網頁上。

## 判斷規則

| 結果 | 條件 |
|---|---|
| 已存檔 | 通過下列所有規則（資料表與 API 中的值為 `自動入庫`） |
| 待覆核 | R1 採購單號格式不符（應為 5100 開頭的 10 位數字）<br>R2 金額不符：各品項「單價 × 數量」四捨五入後加總，加上稅金，與總價格相差超過 1 元（排除或包含刪除品項任一種相符即可）<br>R3 必填欄位缺漏：沒有品項、採購單號或總價格<br>OCR 擷取失敗 |
| 退回 | 不是進貨單據，或影像不清 |
| 失敗 | 圖片無法讀取（檔案損毀或格式不符） |

## 技術

- **n8n**：Webhook（串流回應）、Loop Over Items、AI Agent + Structured Output Parser、Data Table；單一工作流程，不使用子流程與 Code 節點
- **AI 模型**（透過 OpenRouter）：Microsoft Decision 1.1 負責單據把關，Gemini 負責 OCR
- **前端**：單一 HTML 檔、原生 JavaScript，部署在 GitHub Pages

## 專案結構

| 路徑 | 說明 |
|---|---|
| `web/index.html` | 網頁（登入、上傳辨識、歷史紀錄） |
| `assets/` | logo、橫幅與 README 用的截圖 |
| `workflows/ocr-demo.dev.json` | n8n 工作流程（可直接匯入 n8n） |
| `workflows/ocr-demo-process-document.dev.json` | Decision 與 OCR 節點的原始設定，`build-workflow.mjs` 會從這裡複製 |
| `scripts/build-workflow.mjs` | 產生 `workflows/ocr-demo.dev.json` |
| `scripts/deploy-workflow.mjs` | 透過 n8n API 更新工作流程 |
| `.github/workflows/pages.yml` | 把 `web/` 部署到 GitHub Pages |

## API

工作流程提供五支 API，都使用 Basic Auth：

- `GET /webhook/ocr-demo`：檢查帳密，正確回 `{ "ok": true }`
- `POST /webhook/ocr-demo`：上傳照片（multipart，每張照片一個檔案）。以串流回應，每行一段 JSON：每辨識完一張回傳一段 `{ type: "progress", done, total, file }`，最後一段是 `{ type: "result", batch_id, files[] }`
- `GET /webhook/ocr-demo/history`：歷史紀錄，回傳 `{ results[], items[], reviews[] }`（單據結果、品項、處理狀態）
- `POST /webhook/ocr-demo/review`：人工處理，JSON `{ id, status: "已處理" | "未處理", note, po_fixed, total_fixed }`（`po_fixed` 空白或 5100 開頭 10 碼，`total_fixed` 空白或 0 以上的數字）
- `POST /webhook/ocr-demo/delete`：刪除單據，JSON `{ ids: [...] }`（一次最多 200 筆），結果、品項、處理狀態一起刪除

## 自行架設

1. 把 `workflows/ocr-demo.dev.json` 匯入 n8n，設定 OpenRouter 與 Basic Auth 憑證，並把資料表節點改成你自己的 Data Table
2. 把 `web/index.html` 裡的 `API` 改成你的 n8n Webhook 網址
3. 把 `web/` 放到任何靜態網站服務（例如 GitHub Pages）

網址加上 `?demo` 會顯示範例資料，不需要連到 n8n。

## 品牌

<img src="assets/logo.svg" width="72" alt="Slipmark logo">

名稱來自 slip（單據）與 mark（打勾）。Logo 是送貨單常見的三聯單，白、黃、紅三聯疊在一起，一個勾劃過三聯，代表每一聯都對得上。淺色背景用青色版，深色背景用白色版。

| 青 `#155E75` | 深青 `#0C3A48` | 黃聯 `#F4CF6B` | 紅聯 `#EE9CA7` |
|---|---|---|---|
| 主色、按鈕 | 標題列與登入頁漸層 | logo 與插畫 | logo 與插畫 |

## 限制

- 這是示範專案，不適合直接用在正式環境
- 原圖不會保存，只在上傳的瀏覽器分頁裡顯示；歷史紀錄只有品項名稱，沒有單價與數量
- 辨識結果依模型而定，「待覆核」的單據仍需要人工確認
