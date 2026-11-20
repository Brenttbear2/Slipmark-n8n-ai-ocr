# Changelog

## [v1.0.0-base] - 2026-11-20

基礎版本：從 n8n 完整匯出「openrouter OCR 測試」，未做任何修改。

- n8n workflow ID：`rM1YZzuK7SQE3tjr`（線上啟用中，n8n 內部 versionCounter 235）
- 觸發：表單上傳、Chat 上傳
- AI：AI Agent + OpenRouter `google/gemini-4-hydrogen`，Structured Output Parser（autoFix 用 `gemini-2.5-flash-lite`）
- 儲存：Data Table `TEST1`（PO_NO、Total_price、Items）
