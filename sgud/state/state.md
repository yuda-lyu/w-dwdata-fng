# 狀態

本檔記載當前已開發功能之最新狀態(現況,不寫過程);藍圖見 `sgud/rule/rulebook.md`.

## 版本與發布

- `package.json` 之 version 1.0.3(發布由使用者之流程).依 `wsemi` ^1.9.97、`w-dwdata-source` ^1.0.3(Level 5).
- 建置:`toolg/gDistRollup.mjs` 產 `dist/w-dwdata-fng.umd.js`(UMD;外部模組 path、fs、zlib、crypto;內嵌 w-dwdata-source 與 wsemi 之所用函數).`dist` 已以 wsemi 1.9.97 重建;`docs/` 未重產(屬發布流程).

## 各功能

| 功能 | 狀態 | 帳本 | 測試 |
|---|---|---|---|
| 入口(四函數;`readFng` 為 async) | 完成 | FNG-API-1、2 | `api-fng` A1 |
| 請求之形狀(全史單一請求、Accept、不自設 UA、轉址不跟隨、節制之預設、停抓冷卻跨呼叫) | 完成 | FNG-REQ-1、2 | `api-fng` A2~A4 |
| 回應之分類(name、apiError、空、不完整、年代不合、上限) | 完成 | FNG-RESP-1 | `unit-parseFng` P1~P8 |
| 分月、逐日分流與逐列檢核、本體 | 完成 | FNG-ROW-1~3、FNG-BODY-1 | `unit-parseFng` P9~P16 |
| 鉤子之契約 | 完成 | FNG-CON-1 | `unit-adapter` H1、H2 |
| 單位(UTC 月、分桶年、範圍、空月、isOpen) | 完成 | FNG-UNIT-1~4 | `api-fng` S1、S12b、S18、S20~S22、D3 |
| 存檔:全部之月逐日核對(G1、G2 類)、修訂不覆寫(末日限近期)、不合格只排除該日(G3 類)、不完整不寫(H1)、不刪舊日(G13)、互斥與來源(G14、G15)、寫檔失敗 | 完成 | FNG-SAVE-1~6 | `api-fng` S1~S23、S27 |
| 存檔:無從重建之不合格檔保留(`unrepaired`)、只剩本體之月、取得時刻 | 完成 | FNG-SAVE-7、8 | `api-fng` S24~S26 |
| 下載、讀取、同步 | 完成 | FNG-DL-1、FNG-READ-1、FNG-SYNC-1 | `api-fng` D1~D7、R1、S25、Y1~Y5 |
| 收拒(條號) | 完成 | FNG-OPT-1~6 | `api-fng` O1~O7 |
| 紀錄(V20 ⑦) | 完成 | FNG-LOG-1 | `api-fng` L1 |
| 日期之曆法運算用 wsemi(各月之列舉、UTC 昨日) | 完成 | FNG-G-5、FNG-UNIT-2、FNG-SAVE-2 | `unit-adapter` H3~H5;`api-fng` S14e |

- 測試:`npm test` 3 檔 82 案(`unit-parseFng` 16、`unit-adapter` 5、`api-fng` 61).日期改用 wsemi 之驗證見 `exp/experience.md`〈2026-12-03 日期改用 wsemi〉.
- 本套件無瀏覽器 e2e 檔;任何改動皆跑全部測試檔(全套約 1 分鐘內).
- 連網核對(`test/tools/liveNetwork.mjs`,2026-12-03,底層 1.0.1 時):N1~N6 全數通過,4 個請求;改用 1.0.2 後未重跑(本輪不得連外).

## 已知缺口與待辦

- 公布之確切時刻與延遲未實測(須於 UTC 00:00 前後輪詢,須排定時段;不阻擋本版).
- 當月存有「只有端點不同之合格記號」時以 `unconfirmed` 重寫而非 `pending`(底層不分記號與壞檔;須時鐘回撥或他機資料夾才可能;FNG-UNIT-3).
- `opt.dayEnd` 限縮至上月且今日為月初時,範圍末日恰為 UTC 昨日,仍可被取代(改用 1.0.2 前後行為相同).
- 與使用端既有之下載(3,099 列)之逐值比對:本輪無該檔,未重跑(提案端已比對 0 不同).
