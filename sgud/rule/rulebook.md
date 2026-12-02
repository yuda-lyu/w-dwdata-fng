# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

## 通則

- **FNG-G-1 建於 w-dwdata-source**:請求(節制、重試、Retry-After、停抓、轉址不跟隨、本體上限)、單位檔(兩檔、表頭 SHA-256 與端點)、單位迴圈(列單位 → 讀已存 → 取得 → 寫前驗 → 依鍵提交)、同步與選項之讀取一律經底層;本套件只寫來源之語意(回應分類、分月、逐列檢核、單位之範圍、空月之分類、修訂政策、入口與回傳之形狀).不另寫傳輸層、存檔層、選項讀取層.盤點:`git grep -n "from 'w-dwdata-source" -- src`(只 `src/adapter.mjs`、`src/fng.mjs`);`git grep -n "fetch(\|writeFile\|getOptReader" -- src`(0 筆).
- **FNG-G-2 單一擁有者**:回應分類與逐列檢核 `src/parseFng.mjs`;鉤子 `src/adapter.mjs`;入口、預設、回傳 `src/fng.mjs`;`src/WDwdataFng.mjs` 只組裝.
- **FNG-G-3 依賴**:`wsemi`、`w-dwdata-source`(Level 5);工具函數先查 wsemi(`isPlainObj`、`isday`、`chkPath` 用之;遮罩、觀察回調、互斥經底層).

## FNG-API 入口

- **FNG-API-1** 預設匯出 `WDwdataFng()` 回傳恰為 `{ downloadFng, saveFng, syncFng, readFng }`(與 binance 之 `…Funding` 同形;本資料無 `type`、`symbol`).`readFng` 為 async(底層之讀取為非同步逐檔).測試:`api-fng` A1.
- **FNG-API-2** `src/fng.mjs` 之 `createFng({ timers })` 為時鐘之注入接縫(只供測試;不由入口匯出).

## FNG-REQ 請求(`src/adapter.mjs` 之 obtain)

- **FNG-REQ-1** `GET <endpoint>?limit=0&format=json`,只明給 `Accept: application/json`;不自設 `User-Agent`(預設 `userAgent: null`,不偽裝瀏覽器);全史一輪只請求一次(`env.cache`,失敗亦快取);轉址不跟隨(底層 `redirect: 'none'`).測試:`api-fng` A2、A3、S1(1 請求).
- **FNG-REQ-2** 執行參數之預設(`src/fng.mjs` `RUN_DEFAULTS`):`timeRequestGap` 2000、`timeRequest` 30000、`timeGrace` 0、`userAgent` null;同步 `timeSyncInterval` 3600000.

## FNG-RESP 回應之分類(`src/parseFng.mjs` `classifyFng`)

- **FNG-RESP-1** 依序:本體逾 16 MiB `tooLarge`(不重試) → 非 JSON `invalidResponse/json` → 非物件或 metadata 不合 `invalidResponse/structure` → `name !== 'Fear and Greed Index'` `unknownFormat/name`(G8,不重試) → `metadata.error !== null` `badRequest/apiError`(先於 data 之檢查;不重試,原文不外露) → `data` 非陣列 `invalidResponse/structure` → `data` 空 `invalidResponse/empty` → 可定位之最早日須恰為 `FIRST_DAY`(2018-02-01,2026-12-02 實測):晚於或無 `invalidResponse/incomplete`(H1)、早於 `invalidResponse/firstDay`(年代不合之列不得使截短之回應通過),皆重試 → `ok`.測試:`unit-parseFng` P1~P8;`api-fng` D4、D5、S10、S11、S15、S16.

## FNG-ROW 分月與逐列檢核

- **FNG-ROW-1** `checkRows(raws, key)`(已存之本體,全有全無):先依日計數(同日兩列 `duplicateDate`,不猜哪一列為準),再驗各列(值 0~100 之整數字串、分類英文字母之字 ≤ 32、`timestamp` 為 UTC 00:00 之整數秒且屬該月;不合 `invalidRow`).測試:`unit-parseFng` P9~P13.
- **FNG-ROW-2** `locateRows(data)`:timestamp 為不超過 9999-12-31 之整數字串(不收前導零)者可定位(非 00:00 者仍可定位,於 ROW-1 不合格);其餘(非物件、非整數字串、超界)計為不可定位.測試:P11.
- **FNG-ROW-3** `splitRows(raws, key)`(回應之一月,逐日分流;G3):每日以 ROW-1 之同一判定檢核,不合格之日(含同日兩列之全部列)只排除該日並回報 `bad: [{ date, code }]`,其餘照採.測試:P16.

## FNG-BODY 本體(`serRaws`、`parseUnitBody`)

- **FNG-BODY-1** 一月之本體為該月之來源原列(只 `value`、`value_classification`、`timestamp` 三欄,依 timestamp 遞增之 JSON;同內容同位元組);已存本體之檢核:JSON 陣列、≥ 1 列、各列恰三欄且過 ROW-1.`fmt` 為 `'json-rows'`.測試:P15;`api-fng` S1.

## FNG-UNIT 單位(`src/adapter.mjs`)

- **FNG-UNIT-1** 來源代號 `alternativeme`、報表 `fng`、資料集 `fng`、`clock` 為 UTC、單位為 UTC 月(鍵 `YYYY-MM`)、分桶為年;路徑 `<fdData>/<name>/alternativeme/fng/<YYYY>/<YYYY-MM>.{body.gz,head.json}`.測試:S1.
- **FNG-UNIT-2** `listUnits`:範圍 `[max(from, 2018-02-01), min(to, UTC今日)]` 之各月;起大於迄為空.測試:D3、S18.
- **FNG-UNIT-3** `classifyEmpty`:已存有資料之月(含當月;第一段記於 `ctx.storedMonths`)與已過之月 `unconfirmed`(已存者由底層記入 `notInResponse`、保留;未存者寫記號、missing),未存之當月 `transient`(pending,不寫).測試:S7、S12b、S20.
- **FNG-UNIT-4** `isOpen`:當前之 UTC 月.**全部核對下不影響存檔之行為**(FNG-SAVE-1 已強制重取全部之月;變異 M17 等價,M17b 成對移除即紅);保留為契約之鉤子,供日後縮小核對範圍時仍每輪重取當月.

## FNG-SAVE 存檔(`src/fng.mjs` `saveCore`、`src/adapter.mjs` `mergeBodies`)

- **FNG-SAVE-1 每次存檔逐日核對範圍內之全部之月**(審計 §3.3 第 3 點、12 點之 5):`runSave` 之 `refetchRecent` 取 `Number.MAX_SAFE_INTEGER`(全部之月皆重取;全史已於同一請求取得,無額外請求).已存無而來源有之日補上:修 G1(中間之月被刪或損毀)、G2 類(整月或數日之暫缺).不提供 `refetchDays`、`refetchRecent`、`recheckMissing`(給了即拒,FNG-OPT-4).測試:S2、S4~S7.
- **FNG-SAVE-2 修訂不覆寫**:同日而值或分類不同者保留已存值、記入 `revised`(含新舊值;每輪皆報;status `anomaly`;紀錄 `revised alternativeme report[fng] unit[月] days[n]`);唯本輪開始時之已存末日(第一段 `checkStored` 收 `codes` 為 Set 時記錄之最大日)**且不早於 UTC 昨日者**以新值取代並計入 `changed`(以 `opt.dayEnd` 限縮範圍、或最新之月壞而退至較早之月時,該日為歷史日,不取代).要改採新值者刪該月之兩檔後再存.測試:S13、S13b、S14、S14b、S14c.
- **FNG-SAVE-3 不合格只排除該日**(G3 類;審計 §3.3、12 點之 8):不合格之日(ROW-3)不寫入、已存之值保留(來源未再列出者記 `notInResponse`),記入 `invalid: [{ unit, date, code, n: 1 }]`,status `failed`,紀錄 `can not take alternativeme report[fng] unit[月] code[...] days[n]`;該月之其他日、其他月與新日照存(當月亦然);該月之列全不合格者該月 `{ kind: 'invalid', code }`(記入 `failed`).`opt.dayStart` 每次皆生效.不可定位之列:存檔時其餘照存、`invalid` 記 `{ unit: null, date: null, code: 'unlocatedRow', n }`、status `failed`;下載時不合格之日在區間內、或有不可定位之列者回 `undefined`.測試:S8、S8b、S8c、S9、S17、D6、D7.
- **FNG-SAVE-4 不完整之回應不寫**(H1):FNG-RESP-1 之 `incomplete` 重試後失敗,一個檔都不寫、已存者不動.測試:S10、S11、D5.
- **FNG-SAVE-5 不刪舊日**(G13):已存而來源未再列出之日保留,記入 `notInResponse`(底層).測試:S12.
- **FNG-SAVE-6 互斥與來源**:同一行程內同一資料夾之存檔依序(底層 `pmKeyMutex`,G14);表頭記端點(G15).測試:S19、S1.

## FNG-DL、FNG-READ、FNG-SYNC

- **FNG-DL-1** `downloadFng(dateStart, dateEnd, opt)`:起迄 `undefined`/`null` 為不設界(起 2018-02-01、迄 UTC 今日);區間所涉之月任一失敗(含不可定位之列)回 `undefined`(不回部分);區間外之不合格月不影響.測試:D1~D7.
- **FNG-READ-1** `readFng(fdData, name, opt)`:經底層 `runRead`(單位檔之核對;不合 reject 固定訊息,不含路徑);起迄顛倒即拒(G17,與下載一致).測試:R1、S5.
- **FNG-SYNC-1** `syncFng`:建立時檢測與快照(無效同步拋),底層 `createSync`(`label` 為 `alternativeme`;事件 `syncRun`、`syncDone`(n、status、kind)、`syncSkip`;stop 後不再呼叫觀察回調).測試:Y1~Y3.

## FNG-OPT 收拒(dspec〈輸入參數之檢測機制〉)

- **FNG-OPT-1** 一般參數(K2):`name`(chkPath segment)、`downloadFng` 之起迄(`undefined`/`null` 為不設界,給了須為存在之曆日、迄不早於起)、`readFng` 之 `fdData`(chkPath)無效即拒.測試:O1、R1.
- **FNG-OPT-2** `opt` 非一般物件即拒(V4,`rejectOpt`);`opt.proxy` 給了即拒(§11 第 655 行,`rejectProxy`).測試:O2、O3.
- **FNG-OPT-3** 嚴格鍵(§11 第 656、660 行):`endpoint`、`dayStart`、`dayEnd`(迄不早於起,原則 4)、`fdData`(寫入).測試:O4、O5.
- **FNG-OPT-4** 家族之重抓選項 `refetchDays`、`refetchRecent`、`recheckMissing` 給了(`undefined`/`null` 以外)即拒(本套件每次全部核對;不靜默忽略).測試:O6.
- **FNG-OPT-5** 執行參數(K3、K4、V5)無效改用預設,`opt.debug` 經 `funLog` 警告(不帶值).測試:O7.
- **FNG-OPT-6** 檢測先於任何連網、建夾、寫檔(V17);訊息不帶輸入值(V19、V20).測試:O1~O6 之「請求 0、資料夾不存在」與「訊息不含 SECRET」之斷言.

## FNG-LOG 紀錄(V20 ⑦)

- **FNG-LOG-1** 紀錄只含來源代號、報表、月(`showId`)與代碼(`showCode`);不含資料名稱、儲存路徑、網址與主機.本套件自印者:`can not get alternativeme report[fng] kind[...]`(下載失敗)、`can not locate alternativeme report[fng] rows[n]`、`revised alternativeme report[fng] unit[月] days[n] ...`.測試:L1、S8、S13、S17.

## 變異驗證

- 腳本為一次性(結案即刪),清單與結果記於 `exp/experience.md`〈2026-12-03 變異〉;要重跑時依該節重寫(鏡像根:複製 `src`、`test`(不含 `_tmp`)、`package.json` 至 `./tmp/<案>/mirror`,裸名匯入向上解析至套件之 `node_modules`;以鏡像根為工作目錄跑 `unit-parseFng`、`api-fng`).

## 連網之核對

- `node test/tools/liveNetwork.mjs`(N1~N6;至多 4 個請求、不重試、任兩次送出相隔 ≥ 5 秒).來源修訂歷史資料時須更新其固定之斷言.

## 破壞性變更紀錄

- 1.0.0(新建):相對提案之原型(未發布)——存檔由 `<name>/fng/YYYYMM.csv` 改為底層之單位檔;`saveFng` 之回傳改為底層之結果物件加 `revised`、`invalid`(原 `timeFrom`、`timeLast`、`segments`、`complete` 取消);續抓由「自最新合格月檔之末日起」改為每次逐日核對全部之月;`readFng` 改為 async;`syncFng` 之事件改為底層之 `syncRun`、`syncDone(n、status、kind)`、`syncSkip`(取消 `syncError` 與帶完整結果之 `syncDone`);`opt.timeRequestGap` 之節制改依主機、自送出起算.
