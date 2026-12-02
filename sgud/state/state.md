# 狀態

本檔記載當前已開發功能之最新狀態(現況,不寫過程);藍圖見 `sgud/rule/rulebook.md`.

## 版本與發布

- `package.json` 之 version 1.0.0(尚未發布;發布由使用者之流程).依 `wsemi` ^1.9.94、`w-dwdata-source` ^1.0.1(Level 5).
- 建置:`toolg/gDistRollup.mjs` 產 `dist/w-dwdata-fng.umd.js`(UMD;外部模組 path、fs、zlib、crypto;內嵌 w-dwdata-source 與 wsemi 之所用函數).

## 各功能

| 功能 | 狀態 | 帳本 | 測試 |
|---|---|---|---|
| 入口(四函數;`readFng` 為 async) | 完成 | FNG-API-1、2 | `api-fng` A1 |
| 請求之形狀(全史單一請求、Accept、不自設 UA、轉址不跟隨、節制之預設) | 完成 | FNG-REQ-1、2 | `api-fng` A2~A4 |
| 回應之分類(name、apiError、空、不完整、年代不合、上限) | 完成 | FNG-RESP-1 | `unit-parseFng` P1~P8 |
| 分月、逐日分流與逐列檢核、本體 | 完成 | FNG-ROW-1~3、FNG-BODY-1 | `unit-parseFng` P9~P16 |
| 單位(UTC 月、分桶年、範圍、空月、isOpen) | 完成 | FNG-UNIT-1~4 | `api-fng` S1、S12b、S18、S20~S22、D3 |
| 存檔:全部之月逐日核對(G1、G2 類)、修訂不覆寫(末日限近期)、不合格只排除該日(G3 類)、不完整不寫(H1)、不刪舊日(G13)、互斥與來源(G14、G15)、寫檔失敗 | 完成 | FNG-SAVE-1~6 | `api-fng` S1~S23 |
| 下載、讀取、同步 | 完成 | FNG-DL-1、FNG-READ-1、FNG-SYNC-1 | `api-fng` D1~D7、R1、Y1~Y5 |
| 收拒(條號) | 完成 | FNG-OPT-1~6 | `api-fng` O1~O7 |
| 紀錄(V20 ⑦) | 完成 | FNG-LOG-1 | `api-fng` L1 |

- 測試:`npm test` 2 檔 71 案(`unit-parseFng` 16、`api-fng` 55)全綠(2026-12-03:連跑 5 次、`api-fng` 單獨 20 次、發布包解開之目錄 1 次);變異 53 項(含基準)51 殺、M17 等價,清單見 `exp/experience.md`〈2026-12-03 變異〉.
- 連網核對(`test/tools/liveNetwork.mjs`,2026-12-03):N1~N6 全數通過,4 個請求.

## 已知缺口與待辦

- 公布之確切時刻與延遲未實測(須於 UTC 00:00 前後輪詢,須排定時段;不阻擋本版).
- 與使用端既有之下載(3,099 列)之逐值比對:本輪無該檔,未重跑(提案端已比對 0 不同).
- 壞檔而來源無該月之列(無從重建)時,底層以記號覆寫壞檔(原位元組不留),見 `feedback/feedback.md`.
