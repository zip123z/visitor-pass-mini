# Visitor Pass Mini（企業訪客預約與報到系統 v1.0）

依據構想研究所（`idea-institute`）V3 規格書實作的輕量級企業訪客預約與櫃台報到系統，作為軟體工廠端到端驗證（「構想研究所 -> GitHub 開發 -> OCB 值班通」）的標準示範應用。

## 核心規格與功能（v1.0）

1. **員工訪客預約登記（`req-001`、`req-002`）**：
   * 僅需填寫 4 項必填欄位：訪客姓名、公司名稱、拜訪對象、預約日期。
   * 送出後自動核發唯一預約編號（格式 `VP-YYYYMMDD-XXXXXX`），初始狀態為「已預約（`booked`）」。
2. **櫃台報到清單管理（`req-003`、`req-004`、`req-005`）**：
   * 支援依預約日期與狀態篩選。
   * 預設顯示「待報到清單（僅 `booked`）」，狀態變更為「已取消（`cancelled`）」的訪客紀錄仍保留於資料庫供稽核，但在預設待報到清單中會自動隱藏，僅於切換至「全部紀錄（`all`）」時顯示。
   * 報到核銷採用原子條件更新（`WHERE id = ? AND status = 'booked'`），防止多櫃台同時重複核銷（回傳 HTTP `409 Conflict`）。
3. **終態資料保護（`req-006`）**：
   * 「已報到（`checked_in`）」與「已取消（`cancelled`）」皆為不可變更終態（Read-only），系統禁止重複核銷或修改訪客資料。
4. **基礎可觀測性（OCB 監控串接）**：
   * 所有 `/api/*` 請求與回應均附帶 `X-Trace-Id` 標頭，錯誤日誌採結構化 JSON 輸出。
   * `GET /api/health` 支援每 60 秒探測一次資料庫連線與服務狀態。

## API 端點一覽

| 方法與路徑 | 用途 | 備註 |
| :--- | :--- | :--- |
| `POST /api/appointments` | 建立訪客預約紀錄 | 回傳 `201` 與唯一預約編號 |
| `GET /api/appointments` | 查詢訪客清單 | 參數：`date=YYYY-MM-DD`、`status=pending\|booked\|checked_in\|cancelled\|all` |
| `PATCH /api/appointments/:id/status` | 報到核銷或取消預約 | 請求體：`{ "status": "checked_in" \| "cancelled" }` |
| `GET /api/health` | 系統健康檢查 | 回傳 `{ status, db, version, checkIntervalSeconds, traceId, timestamp }` |

## 常見問題（供匯入 OCB 知識庫使用）

* **Q：已經取消預約的訪客，報到清單上還會出現嗎？**
  A：取消預約的訪客紀錄仍會保留在資料庫供稽核，但在櫃台預設的「待報到清單」中會自動隱藏，不會顯示；若需查閱歷史紀錄，請將狀態篩選切換為「全部紀錄（含已取消）」或「已取消」。
* **Q：已取消或已報到的訪客可以重新核銷或修改資料嗎？**
  A：不可以。「已報到」與「已取消」皆為不可變更終態，系統會拒絕任何狀態變更或資料修改（回傳 HTTP `409 Conflict`）。
* **Q：v1 預約表單是否支援填寫訪客車牌號碼？**
  A：目前 v1.0 僅包含訪客姓名、公司名稱、拜訪對象、預約日期 4 項欄位，尚未提供車牌號碼欄位。

## 本機開發與驗證

```bash
npm install
npm run db:migrate:local
npm run typecheck
npm test
npm run build
npm run dev
```

## 重置測試資料（15 分鐘重跑演練）

```bash
npm run db:reset:local
```
