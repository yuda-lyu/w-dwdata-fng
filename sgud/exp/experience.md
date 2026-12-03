# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.過長時抽出舊者為`experience_<年月日>.md`,並於本檔註明何時抽出.

## 2026-12-03 新建(建於 w-dwdata-source 1.0.1)

- **全史型來源接底層之要點**:一個請求取全史,於 `obtain` 內以 `env.cache.get('all')` 快取(失敗亦快取,否則每月各重送一次);分月後各月之原列為該月之本體;`commit: 'merge'` 以日期為鍵.底層之 `KINDS` 為固定集合,來源自有之錯誤種類(原型之 `apiError`、`invalidSchema`)須對映為 `badRequest`、`unknownFormat`、`invalidResponse` 並以 `code` 區分;逐列之不合格改由 `obtain` 回 `{ kind: 'invalid', code }`(只該月失敗).
- **全部之月逐日核對之作法**:底層只重取「缺、壞、開放中、重抓指定」之單位;全史型每輪本就取得全史,故以 `refetchRecent: Number.MAX_SAFE_INTEGER` 使範圍內全部之月皆重取(`lu.units.slice(-N)` 取全部),位元組相同者底層不重寫.106 個月一輪於本機約 0.1~0.3 秒.
- **「本輪開始時之已存末日」之取得**(1.0.1 之作法,1.0.2 起已改,見〈改用 w-dwdata-source 1.0.2〉):底層之第一段(判斷略過與否)以空 `Set` 為 `codes` 呼叫 `checkStored`,且全部單位之第一段先於任何 `obtain`、`mergeBodies`;故在 `checkStored` 收到 `Set` 時記錄最大日即為本輪開始時之已存末日.第二段(新本體、合併後之本體)以 `null` 呼叫,不得計入(變異 M15:計入時「新日與末日修訂同時到來」之案轉紅).
- **isOpen 於全部核對下等價**:強制重取全部之月後,`isOpen` 不再影響存檔(變異 M17 存活);與 M16(不強制)成對移除即紅(M17b),證兩者互為備援.保留 isOpen 為當前 UTC 月(契約之鉤子).
- **末日取代須限近期**(內部複審指出):只以「第一段之最大日」為可取代之日時,以 `opt.dayEnd` 限縮範圍或最新之月壞檔,最大日退為歷史日而被靜默取代.加「不早於 UTC 昨日」後改為回報 `revised`(S14c、變異 M41).
- **G3 之隔離粒度**:底層之失敗單位為月,若「有不合格之列即該月失敗」,當月出現一日不合格即整月停滯(新日不入庫至換月);改為鉤子內逐日分流(`splitRows`),不合格之日只排除該日,其餘照存(S8b、變異 M42).已存之日於回應中不合格時,新本體缺該日,底層記 `notInResponse`、已存值保留.
- **已存之當月整月缺席**:`classifyEmpty` 只收 `(unit, emptyResult, now)`,看不到是否已存;當月回 `transient` 時底層在判斷已存之前即計 pending,已存之日不報 `notInResponse`.以 `obtain` 之 `emptyResult` 帶 `stored`(1.0.2 起取自 `env.stored`)使已存之月回 `unconfirmed`,交底層之已存分支(S12b、變異 M43).
- **H1 之最早日須「恰為」已知之最早日**:只驗「不晚於」時,截短之回應夾一列年代不合之時刻(如 0 即 1970-01-01)即通過;且早於 2018-02 之列不在列舉之月內而被靜默忽略(P3、變異 M44).
- **測試之時鐘**:`createFng({ timers })` 注入「牆鐘固定、其餘為真計時器」之物件(`test/tools/fixture.mjs` `fixedTimers`),使「UTC 今日」決定性;重試與節制以 `timeRetry: 0`、`timeRequestGap: 0` 免等待.每個測試以 `resetGates()` 重設節制狀態:不完整之回應用盡重試即停抓該主機(冷卻 10 分鐘),不重設則其後之測試皆為 `notRequested`.
- **注入之時鐘與節制**(1.0.1;1.0.2 起已改):底層 1.0.1 對注入之 `timers` 取兩次快照,節制之狀態每次執行各一份;1.0.2 起同一注入物跨呼叫共用,A4 改用假時鐘驗之.
- **同步之測試須於 syncDone 之回調內同步地 stop**(變異之負載下現形):以 `waitUntil` 輪詢到 syncDone 後才 stop,其間計時器可起新一輪,其請求與寫檔落入其後之測試(Y3、Y5、O6 於多項無關之變異下同時失敗).各輪不重疊,於 syncDone 之回調內 stop 即無進行中之輪(1.0.2 起用底層 `test/tools/syncStop.mjs` 之 `stopAtSyncDone`).
- **「略過」事件可早於請求之到達**:扣住回應以測不重入時,`syncSkip` 可在第一輪之請求到達假伺服器之前即出現;同步點須同時等「請求已到」與「已略過 ≥ 2 次」,再斷言請求數為 1(Y3;變異之負載下現形為 `0 !== 1`).
- **節制之等待事件不釘次數**:底層等待後再驗,計時器之毫秒取整使其可再發一個極短之 `wait`;斷言改為「首個 wait 不超過間隔、兩次送出(attempt 事件之時刻)相隔 ≥ 間隔」(A4;20 次連跑首見於第 9 次).
- **內建 fetch 之預設 UA**:不自設 `User-Agent` 時,Node 之 fetch 仍送 `user-agent: node`;測試斷言「未自設」須允許此預設.
- **mocha 之 `assert.throws(fn, /re/)`** 以 `String(err)`(含 `Error: ` 前綴)比對;以 `^invalid` 起首之正則須改用 `{ message: /re/ }`.

## 2026-12-03 改用 w-dwdata-source 1.0.2

- **移除之權宜 → 對應之底層介面**:`checkStored` 收 `codes instanceof Set` 時記已存月與末日 → `env.stored`、`env.storedKeys`、`env.readStored`;A4 以真時鐘驗節制 → 假時鐘(`createFakeTimers`＋`traceAdvance`),同一注入物跨呼叫共用節制與冷卻;自寫 `stopAt` → `test/tools/syncStop.mjs` 之 `stopAtSyncDone`.
- **取「本輪開始時之已存末日」之位置**:只能在 `obtain`(`mergeBodies` 無 `env`);`env.readStored` 讀的是當下之磁碟,故須於本輪第一次寫入前取一次(底層於 `obtain` 回傳後才寫);放在請求之後,讀磁碟不使表頭之取得時刻早於請求.下載之 `env.stored` 恆為 `null`、`storedKeys` 為空.
- **末月壞檔時不可「退至前一個合格月」**(外審指出):月初時前月末日恰為 UTC 昨日,退回即放寬覆寫權限(比 1.0.1 之作法寬).改為末月之後另有 `bad` 或 `error` 之檔者無可取代之日(S27、變異 M18、M20、M21).
- **`env.stored` 之 `bad` 不分「只有端點不同之合格記號」與壞檔**;`env.readStored` 對 `bad` 一律回 `null`(本體可作合併基準者亦然).
- **驗取得時刻之法**:時鐘之 `now` 取自可變之變數,於假伺服器回應時把它推到下個月;未帶回 `fetchedAt` 時,第一個單位以外之表頭記處理時刻(S26).第一個單位之表頭本即取單位開始時刻,只驗第一個單位分不出.
- **停抓冷卻之界線**:`timeRetryMax: 0` 使剩餘之冷卻一律不等,於到期前 1 毫秒斷言零送出、再進 1 毫秒送出(A4).
- **修前紅之鏡像**:舊 `src`(HEAD)＋新 `test`;`unit-adapter` 於舊 `src` 之紅為鏡像所致(舊 `checkStored` 依賴呼叫端 `ctx` 之形狀),不作為缺陷證據.
- **外審發現之底層現象(未改,見 feedback)**:於 `gate`、`attempt` 之觀察回調內同步 `stop()`,該次請求仍送出.
- **變異(本輪最終,21 項全殺,基準 78 綠;腳本一次性,作法同下節,改跑 `test/*.test.mjs`)**:M01 末日取最早一月、M02 末日不限近期、M03 恆無可取代之日、M04 已有存檔只認 `data`、M05 恆無存檔、M06 任何狀態皆算存檔、M07 資料不帶 `fetchedAt`、M08 快取不存 `fetchedAt`、M09 空回應不帶 `fetchedAt`、M10 `invalid` 不帶 `request`、M11 不取末日、M12 `keysOf` 回空、M13 記號本體不驗空、M14 下載每次用新的時鐘物件、M15 節制預設 0、M16 只重取最新一月、M17 `isOpen` 恆 `false`(1.0.2 起不再等價:S26)、M18 不看末月之後之壞檔、M19 昨日不算、M20 只看 `bad`、M21 只看 `error`.

## 2026-12-03 日期改用 wsemi

- **改寫**:`monthsOf`(含同月之補丁)移除,`listUnits` 直接 `getTimeBetween(起月, 迄月, 'months')`(wsemi 1.9.97 起同月回 `[tstart]`;1.9.96 仍回 `[]`,已取包核對);`prevDay` 移除,改 `addDay(today, -1)`;`dayOfRaw` 之 unix 秒轉 UTC 日維持(wsemi 無對應).
- **`''` 之回傳是放寬方向**:舊 `prevDay` 遇無效日拋 `RangeError`,`addDay` 回 `''`,而 `last >= ''` 恆真(任何舊日皆可被取代);故 `''` 須另擋(H5、變異 M01).改用回 `''` 之函數時,先看該值落在比較式之哪一邊.
- **新舊對拍**(一次性):各月列舉以 2018-02~2031-12 之全部月對 27,889 組 0 差;前一日以 0000-01-01~9999-12-31 之 3,652,425 日只差 `0000-01-01` 一日(舊回 `'-000001-12'`、新回 `''`).舊寫法經 ISO 字串之 `Date.parse`,不用 `Date.UTC`,故無年份 0~99 之缺陷.
- **修前紅**:舊 `src`＋新測試只 H5 紅;H3、H4、S14e 為行為不變之證據.
- **變異 9 項全殺**(一次性;鏡像根作法同下節,跑 `unit-adapter`、`api-fng`):M01 `''` 不擋、M02 昨日改今日、M03 昨日改前日、M04 界線不含昨日、M05 同月回空、M06 拿掉起晚於迄之空回傳、M07 漏給 `'months'`、M08 少列起月、M09 擅加上界(末日晚於今日者不取代;外審指出原案例放過,H4 補一斷言).改前之測試檔放過 M01、M03.
- **「不早於昨日」只有下界**:界線類條件之案例須含界內、界下與界上(未來日)三類,否則擅加之上界測不到.
- **夾具之限度**:`test/tools/fixture.mjs` 之 `addDays`、`days` 於 `9999-12-31` 之後不收斂(`toISOString` 之年份擴展被截);現有案例皆 2018~2027,要測年份上界時給固定列,不經 `days`.
- **wsemi 1.9.95 → 1.9.97 之升版核對**:使用端(本套件與 w-dwdata-source 之 src)實際載入之遞移封閉集 66 檔,有程式改動者 `getTimeBetween`、`_tz`(增 `utcDay`)、`isfun`(改 `typeof`)、`_slotKind`(增匯出),另新增 `addDay`;破壞性紀錄第 102~105 項,只第 105 項與本套件有關.第 104 項(`opt.onTrace`、`opt.funLog` 給 async generator 或已撤銷之函數 Proxy 者改為被呼叫)經本機假伺服器實跑,下載結果不受影響、無未處理之拒絕.
- **乾淨目錄安裝解析到之底層版本可能高於本庫**(本次乾淨安裝為 w-dwdata-source 1.0.4,本庫與 `dist` 內嵌 1.0.3):回報驗證結果時分寫.
- **本庫路徑含非 ASCII 字元**:一次性腳本以 `new URL(import.meta.url).pathname` 取自身目錄會得百分號編碼,寫檔落到庫外;一律用 `fileURLToPath`.

## 2026-12-03 變異

- 腳本一次性(結案即刪).鏡像根:複製 `src`、`test`(不含 `_tmp`)、`package.json` 至 `./tmp/<案>/mirror/w0`、`w1`(2 個工作者、子行程降優先權);每項錨點須恰出現 1 次(先以只核對錨點之模式驗);以鏡像根為工作目錄跑 `unit-parseFng`、`api-fng`(單案 30 秒、行程 300 秒;mocha 之 JSON reporter 以 `--reporter-option output=<檔>` 寫檔,不從 stdout 解析——stdout 夾有被測物之紀錄行,第 1 輪因此 3 項 UNDECIDED).
- 清單(53 項,含 M00 無變異之基準):M01 不驗涵蓋(H1)、M02 不驗 name(G8)、M03 apiError 重試、M04 空全史不重試、M05 上限失效、M06 同日兩列不拒、M07 不驗 00:00、M08 checkRows 不驗屬該月、M09 值不限 0~100、M10 本體不排序、M11 已存本體不限三欄、M12 時刻上限失效、M13 修訂一律覆寫、M14 末日不可取代、M15 末日之判定混入新本體、M16 不重取全部之月(G2 類原型形)、M17 isOpen 恆 false、M17b M16＋M17、M18 未存之當月之空寫記號、M19 已過之月之空不記 missing、M20 全史任一列不合格即全部失敗(G3 原型形)、M21 下載忽略不可定位之列、M22 存檔不記不可定位之列、M23 起日不裁至 2018-02-01、M24 迄日不裁至今日、M25 不分桶、M26 合併不補新日、M27 不用 cache(每月一請求)、M28 不送 Accept、M29 請求最新 10 筆、M30 重抓選項靜默忽略、M31 下載起迄顛倒不拒、M32 有修訂而 status 不為 anomaly、M33 有不採之日或不可定位之列而 status 不為 failed、M34 readFng 不檢 fdData、M35 下載之迄日預設錯、M36 存檔不用 dayStart、M37 偽裝瀏覽器之 UA、M38 時鐘不注入、M40 invalid 不記不可定位之列、M41 末日不限近期、M42 月粒度(有不合格日即整月失敗)、M43 已存之當月缺席以 pending 掩蓋、M44 不驗早於最早日、M45 data 之檢查先於 metadata.error、M47 不記已存之月、M48 下載忽略區間內之不合格日、M49 存檔不記不採之日、M50 有不採之日而 status 不為 failed、M51 時刻收前導零、M52 只處理最新之月(G1 原型形)、M53 同月列不出該月(wsemi getTimeBetween 之起迄相同回 [])。
- 結果:最終之碼與測試 51/53 殺死;M00 存活(基準);M17 存活為等價(底層 `forced = force.has(key) || open`,而 `refetchRecent` 取全部使 `force` 含全部之月;M17b 成對移除即紅 14 案).
- 判讀之教訓:數項無關之變異下同一組測試(Y3、Y5、O6)同時失敗,是測試端之偶發(同步之測試留下進行中之輪、syncSkip 早於請求之到達),非變異之效果;以 JSON reporter 之失敗訊息(`0 !== 1` 等)定位.
