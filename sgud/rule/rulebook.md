# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

## 通則

- **FNG-G-1 建於 w-dwdata-source**:請求(節制、重試、Retry-After、停抓、轉址不跟隨、本體上限)、單位檔(兩檔、表頭 SHA-256 與端點)、單位迴圈(列單位 → 讀已存 → 取得 → 寫前驗 → 依鍵提交)、同步與選項之讀取一律經底層;本套件只寫來源之語意(回應分類、分月、逐列檢核、單位之範圍、空月之分類、修訂政策、入口與回傳之形狀).不另寫傳輸層、存檔層、選項讀取層.盤點:`git grep -n "from 'w-dwdata-source" -- src`(只 `src/adapter.mjs`、`src/fng.mjs`);`git grep -n "fetch(\|writeFile\|getOptReader" -- src`(0 筆).
- **FNG-G-2 單一擁有者**:回應分類與逐列檢核 `src/parseFng.mjs`;鉤子 `src/adapter.mjs`;入口、預設、回傳 `src/fng.mjs`;`src/WDwdataFng.mjs` 只組裝.
- **FNG-G-3 依賴**:`wsemi` ^1.9.97(起訖相同之 `getTimeBetween` 回 `[tstart]`、`addDay` 自此版起)、`w-dwdata-source` ^1.0.3(Level 5);工具函數先查 wsemi(`isPlainObj`、`isday`、`chkPath` 用之;遮罩、觀察回調、互斥經底層).
- **FNG-G-5 日期之曆法運算用 wsemi**(跨套件規格,2026-12-03 裁示):各月之列舉 `getTimeBetween(a, b, 'months')`、日之加減 `addDay`、日期之檢核 `isday`;不自寫曆法運算、不宣告 dayjs.`addDay` 與其他 wsemi 日期函數遇無效輸入或超出 0000~9999 回 `''`,呼叫端須處置(`''` 比任何日期小,直接比較即放寬;見 FNG-SAVE-2).例外:unix 秒轉 UTC 日(`src/parseFng.mjs` `dayOfRaw`;wsemi 無對應函數,輸入限 0 至 9999-12-31,不經本機時間);`test/tools/` 之自寫日期運算(作為測試之獨立對照,不與受測物用同一函數).盤點:`git grep -nE "86400|Date\.UTC|new Date|toISOString|getUTC|midnightOf" -- src`(只 `src/parseFng.mjs` 之 `dayOfRaw` 與 `checkRows` 之 00:00 判定兩行);`git grep -n "dayjs" -- src package.json`(0 筆).測試:H3~H5.
- **FNG-G-4 用底層之正式介面,不寫繞行之權宜**:本輪開始時之已存狀態只經 `env.stored`、`env.storedKeys`、`env.readStored`(不以 `checkStored` 之 `codes` 型別推斷呼叫階段);快取之回應帶回 `fetchedAt`;由快取之全史判定之 `invalid` 帶 `request`;同步測試之停止用底層 `test/tools/syncStop.mjs`;時鐘之節制與冷卻跨呼叫共用,測試以注入之時鐘驗.盤點:`git grep -nE "codes instanceof|ctx\.(storedMonths|lastStored)|let stopAt" -- src test`(0 筆).

## FNG-API 入口

- **FNG-API-1** 預設匯出 `WDwdataFng()` 回傳恰為 `{ downloadFng, saveFng, syncFng, readFng }`(與 binance 之 `…Funding` 同形;本資料無 `type`、`symbol`).`readFng` 為 async(底層之讀取為非同步逐檔).測試:`api-fng` A1.
- **FNG-API-2** `src/fng.mjs` 之 `createFng({ timers })` 為時鐘之注入接縫(只供測試;不由入口匯出).

## FNG-REQ 請求(`src/adapter.mjs` 之 obtain)

- **FNG-REQ-1** `GET <endpoint>?limit=0&format=json`,只明給 `Accept: application/json`;不自設 `User-Agent`(預設 `userAgent: null`,不偽裝瀏覽器);全史一輪只請求一次(`env.cache`,失敗亦快取;快取帶該請求之 `fetchedAt` 與 `request`);轉址不跟隨(底層 `redirect: 'none'`).測試:`api-fng` A2、A3、S1(1 請求)、S10(失敗之各月同 `request`).
- **FNG-REQ-2** 執行參數之預設(`src/fng.mjs` `RUN_DEFAULTS`):`timeRequestGap` 2000、`timeRequest` 30000、`timeGrace` 0、`userAgent` null;同步 `timeSyncInterval` 3600000.節制與停抓冷卻於行程內跨呼叫共用(真時鐘與同一注入之時鐘皆然,底層 1.0.2).測試:`api-fng` A4(假時鐘:第二次先等恰 2000;停抓後下一次呼叫不送,10 分鐘後送).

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
- **FNG-UNIT-2** `listUnits`:範圍 `[max(from, 2018-02-01), min(to, UTC今日)]` 之各月(`getTimeBetween(起月, 迄月, 'months')`,同月為 1 個);起大於迄(含同月)為空——此判斷在列月之前,不可省(同月而起日晚於迄日時 `getTimeBetween` 仍回該月).測試:H3、H5、D3、S18、S22.
- **FNG-UNIT-3** `classifyEmpty`:已有存檔之月(含當月;`env.stored(月).state` 為 `'data'` 或 `'bad'`)與已過之月 `unconfirmed`(已存之資料由底層記入 `notInResponse`、保留;不合格之檔列 `unrepaired`,見 FNG-SAVE-7;未存者寫記號、missing),未存之當月 `transient`(pending,不寫).測試:S7、S12b、S20、S24、S27.已知限制:底層對「只有端點不同之合格記號」亦報 `bad`,當月若存有此記號(時鐘回撥或自他機搬來之資料夾才可能)以 `unconfirmed` 重寫記號而非 `pending`.
- **FNG-UNIT-4** `isOpen`:當前之 UTC 月.**不影響重取之決定**(FNG-SAVE-1 已強制重取全部之月);底層 1.0.2 起影響表頭:開放中之月內容不變而於該輪中跨月者只更新表頭(S26),回應缺其舊日者沿用原取得時刻.另供日後縮小核對範圍時仍每輪重取當月.

## FNG-SAVE 存檔(`src/fng.mjs` `saveCore`、`src/adapter.mjs` `mergeBodies`)

- **FNG-SAVE-1 每次存檔逐日核對範圍內之全部之月**(審計 §3.3 第 3 點、12 點之 5):`runSave` 之 `refetchRecent` 取 `Number.MAX_SAFE_INTEGER`(全部之月皆重取;全史已於同一請求取得,無額外請求).已存無而來源有之日補上:修 G1(中間之月被刪或損毀)、G2 類(整月或數日之暫缺).不提供 `refetchDays`、`refetchRecent`、`recheckMissing`(給了即拒,FNG-OPT-4).測試:S2、S4~S7.
- **FNG-SAVE-2 修訂不覆寫**:同日而值或分類不同者保留已存值、記入 `revised`(含新舊值;每輪皆報;status `anomaly`;紀錄 `revised alternativeme report[fng] unit[月] days[n]`);唯本輪開始時之已存末日(`env.storedKeys('data')` 之最後一月經 `env.readStored` 取其末列;第一次取得全史後取,先於本輪任何寫入;不合格之檔不計,表頭損毀、遺失或端點改變而本體仍可作合併基準者亦然;其後之月另有 `bad` 或 `error` 之檔者末日不可知,該輪無可取代之日——否則月初時退至上月末日(=昨日)而放寬覆寫)**且不早於 UTC 昨日者**以新值取代並計入 `changed`(以 `opt.dayEnd` 限縮範圍時,末日只計範圍內之月;昨日為 `addDay(今日, -1)`,其值為 `''`(今日無效或超出 0000~9999;經公開入口不可達)時無可取代之日).要改採新值者刪該月之兩檔後再存.測試:H4、H5、S13、S13b、S14、S14b、S14c、S14d、S14e、S27.
- **FNG-SAVE-3 不合格只排除該日**(G3 類;審計 §3.3、12 點之 8):不合格之日(ROW-3)不寫入、已存之值保留(來源未再列出者記 `notInResponse`),記入 `invalid: [{ unit, date, code, n: 1 }]`,status `failed`,紀錄 `can not take alternativeme report[fng] unit[月] code[...] days[n]`;該月之其他日、其他月與新日照存(當月亦然);該月之列全不合格者該月 `{ kind: 'invalid', code, request }`(記入 `failed`,帶全史請求之序號).`opt.dayStart` 每次皆生效.不可定位之列:存檔時其餘照存、`invalid` 記 `{ unit: null, date: null, code: 'unlocatedRow', n }`、status `failed`;下載時不合格之日在區間內、或有不可定位之列者回 `undefined`.測試:S8、S8b、S8c、S9、S17、D6、D7.
- **FNG-SAVE-4 不完整之回應不寫**(H1):FNG-RESP-1 之 `incomplete` 重試後失敗,一個檔都不寫、已存者不動.測試:S10、S11、D5.
- **FNG-SAVE-5 不刪舊日**(G13):已存而來源未再列出之日保留,記入 `notInResponse`(底層).測試:S12.
- **FNG-SAVE-6 互斥與來源**:同一行程內同一資料夾之存檔依序(底層 `pmKeyMutex`,G14);表頭記端點(G15).測試:S19、S1.
- **FNG-SAVE-7 無從重建者不覆寫**(底層 1.0.2):不合格之已存檔(本體解不開、內容不合)而回應無該月之列時,原檔原樣保留、不寫記號,`failed` 記 `kind: 'unrepaired'`(已過之月與當月皆然);刪除該月兩檔後下次存檔即重建.只剩本體(表頭遺失)而本體仍可解析者為依鍵合併之基準:回應有該月即重建表頭,無則本體保留、記 `notInResponse`.測試:S24、S25.
- **FNG-SAVE-8 取得時刻**:各月(含記號)之表頭 `fetchedAt` 不晚於本輪全史請求之時刻(`obtain` 帶回快取之 `fetchedAt`;底層取其與單位開始時刻之較早者),不是各月之處理時刻;開放中之月內容不變而於該輪中跨月者只更新表頭;回應缺其舊日者沿用原取得時刻(底層).測試:S26.

## FNG-DL、FNG-READ、FNG-SYNC

- **FNG-DL-1** `downloadFng(dateStart, dateEnd, opt)`:起迄 `undefined`/`null` 為不設界(起 2018-02-01、迄 UTC 今日);區間所涉之月任一失敗(含不可定位之列)回 `undefined`(不回部分);區間外之不合格月不影響;逐列不合之失敗紀錄 `kind[invalid]`.測試:D1~D7.
- **FNG-READ-1** `readFng(fdData, name, opt)`:經底層 `runRead`(單位檔之核對;不合 reject 固定訊息,不含路徑;只有本體之月亦 reject,不靜默少列);起迄顛倒即拒(G17,與下載一致).測試:R1、S5、S25.
- **FNG-SYNC-1** `syncFng`:建立時檢測與快照(無效同步拋),底層 `createSync`(`label` 為 `alternativeme`;事件 `syncRun`、`syncDone`(n、status、kind)、`syncSkip`;stop 後不再呼叫觀察回調).測試:Y1~Y3(以底層 `stopAtSyncDone` 停止).

## FNG-OPT 收拒(dspec〈輸入參數之檢測機制〉)

- **FNG-OPT-1** 一般參數(K2):`name`(chkPath segment)、`downloadFng` 之起迄(`undefined`/`null` 為不設界,給了須為存在之曆日、迄不早於起)、`readFng` 之 `fdData`(chkPath)無效即拒.測試:O1、R1.
- **FNG-OPT-2** `opt` 非一般物件即拒(V4,`rejectOpt`);`opt.proxy` 給了即拒(§11 第 655 行,`rejectProxy`).測試:O2、O3.
- **FNG-OPT-3** 嚴格鍵(§11 第 656、660 行):`endpoint`、`dayStart`、`dayEnd`(迄不早於起,原則 4)、`fdData`(寫入).測試:O4、O5.
- **FNG-OPT-4** 家族之重抓選項 `refetchDays`、`refetchRecent`、`recheckMissing` 給了(`undefined`/`null` 以外)即拒(本套件每次全部核對;不靜默忽略).測試:O6.
- **FNG-OPT-5** 執行參數(K3、K4、V5)無效改用預設,`opt.debug` 經 `funLog` 警告(不帶值).測試:O7.
- **FNG-OPT-6** 檢測先於任何連網、建夾、寫檔(V17);訊息不帶輸入值(V19、V20).測試:O1~O6 之「請求 0、資料夾不存在」與「訊息不含 SECRET」之斷言.

## FNG-LOG 紀錄(V20 ⑦)

- **FNG-LOG-1** 紀錄只含來源代號、報表、月(`showId`)與代碼(`showCode`);不含資料名稱、儲存路徑、網址與主機.本套件自印者:`can not get alternativeme report[fng] kind[...]`(下載失敗)、`can not locate alternativeme report[fng] rows[n]`、`revised alternativeme report[fng] unit[月] days[n] ...`.測試:L1、S8、S13、S17.

## 改動範圍與測試

- 本套件無瀏覽器 e2e 檔,亦無分層對照之必要:任何改動皆跑全部測試檔(`npm test`,1 分多鐘);相依(`w-dwdata-source`、`wsemi`)升版亦同,另重建 dist 並以 `npm pack` 於乾淨目錄驗匯出.
- 乾淨目錄驗匯出之腳本取自身路徑用 `fileURLToPath(import.meta.url)`(本庫路徑含非 ASCII 字元;用 `new URL(...).pathname` 會得百分號編碼而寫到庫外).

## 鉤子之契約

- **FNG-CON-1** 本來源之鉤子須過底層 `checkAdapterContract`(單位鍵依日期遞增;本體過 `checkStored`;`keysOf` 穩定、不重複、非空本體不得空鍵;合併後之鍵為新舊聯集、`changed` 為兩者皆有者);記號之本體須為空.測試:`unit-adapter` H1、H2.

## 變異驗證

- 腳本為一次性(結案即刪),清單與結果記於 `exp/experience.md`〈2026-12-03 變異〉與〈2026-12-03 改用 w-dwdata-source 1.0.2〉;要重跑時依該節重寫(鏡像根:複製 `src`、`test`(不含 `_tmp`)、`package.json` 至 `./tmp/<案>/mirror`,裸名匯入向上解析至套件之 `node_modules`;以鏡像根為工作目錄跑 `test/*.test.mjs`).

## 連網之核對

- `node test/tools/liveNetwork.mjs`(N1~N6;至多 4 個請求、不重試、任兩次送出相隔 ≥ 5 秒).來源修訂歷史資料時須更新其固定之斷言.

## 破壞性變更紀錄

- 改用 w-dwdata-source 1.0.2(2026-12-03;本套件之版號由發布流程定):①不合格之已存檔而回應無該月之列,由「以空回應之記號覆寫(status `saved`、`missing`)」改為保留原檔、`failed` 記 `unrepaired`(status `failed`);②`readFng` 遇只有本體之月由靜默少列改為 reject;③`failed` 每筆多 `request`;④下載之逐列不合,紀錄由 `kind[obtainError]` 改為 `kind[invalid]`;⑤「本輪開始時之已存末日」不計不合格之檔,其後之月另有不合格或無法讀取之檔時該輪無可取代之日:末月之表頭損毀、遺失或端點改變(或末月本體損毀)時,該輪末日之改值列 `revised`(原:表頭類者取代;本體損毀者退至前月末日、月初時取代),修復後之下一輪才依規則取代;⑥同一注入之時鐘跨呼叫共用節制與冷卻(只影響測試接縫).

- 1.0.0(新建):相對提案之原型(未發布)——存檔由 `<name>/fng/YYYYMM.csv` 改為底層之單位檔;`saveFng` 之回傳改為底層之結果物件加 `revised`、`invalid`(原 `timeFrom`、`timeLast`、`segments`、`complete` 取消);續抓由「自最新合格月檔之末日起」改為每次逐日核對全部之月;`readFng` 改為 async;`syncFng` 之事件改為底層之 `syncRun`、`syncDone(n、status、kind)`、`syncSkip`(取消 `syncError` 與帶完整結果之 `syncDone`);`opt.timeRequestGap` 之節制改依主機、自送出起算.
