# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.過長時抽出舊者為`experience_<年月日>.md`,並於本檔註明何時抽出.

## 2026-12-03 新建(建於 w-dwdata-source 1.0.1)

- **全史型來源接底層之要點**:一個請求取全史,於 `obtain` 內以 `env.cache.get('all')` 快取(失敗亦快取,否則每月各重送一次);分月後各月之原列為該月之本體;`commit: 'merge'` 以日期為鍵.底層之 `KINDS` 為固定集合,來源自有之錯誤種類(原型之 `apiError`、`invalidSchema`)須對映為 `badRequest`、`unknownFormat`、`invalidResponse` 並以 `code` 區分;逐列之不合格改由 `obtain` 回 `{ kind: 'invalid', code }`(只該月失敗).
- **全部之月逐日核對之作法**:底層只重取「缺、壞、開放中、重抓指定」之單位;全史型每輪本就取得全史,故以 `refetchRecent: Number.MAX_SAFE_INTEGER` 使範圍內全部之月皆重取(`lu.units.slice(-N)` 取全部),位元組相同者底層不重寫.106 個月一輪於本機約 0.1~0.3 秒.
- **「本輪開始時之已存末日」之取得**:底層之第一段(判斷略過與否)以空 `Set` 為 `codes` 呼叫 `checkStored`,且全部單位之第一段先於任何 `obtain`、`mergeBodies`;故在 `checkStored` 收到 `Set` 時記錄最大日即為本輪開始時之已存末日.第二段(新本體、合併後之本體)以 `null` 呼叫,不得計入(變異 M15:計入時「新日與末日修訂同時到來」之案轉紅).
- **isOpen 於全部核對下等價**:強制重取全部之月後,`isOpen` 不再影響存檔(變異 M17 存活);與 M16(不強制)成對移除即紅(M17b),證兩者互為備援.保留 isOpen 為當前 UTC 月(契約之鉤子).
- **末日取代須限近期**(內部複審指出):只以「第一段之最大日」為可取代之日時,以 `opt.dayEnd` 限縮範圍或最新之月壞檔,最大日退為歷史日而被靜默取代.加「不早於 UTC 昨日」後改為回報 `revised`(S14c、變異 M41).
- **G3 之隔離粒度**:底層之失敗單位為月,若「有不合格之列即該月失敗」,當月出現一日不合格即整月停滯(新日不入庫至換月);改為鉤子內逐日分流(`splitRows`),不合格之日只排除該日,其餘照存(S8b、變異 M42).已存之日於回應中不合格時,新本體缺該日,底層記 `notInResponse`、已存值保留.
- **已存之當月整月缺席**:`classifyEmpty` 只收 `(unit, emptyResult, now)`,看不到是否已存;當月回 `transient` 時底層在判斷已存之前即計 pending,已存之日不報 `notInResponse`.以 `obtain` 之 `emptyResult` 帶 `stored`(第一段所記)使已存之月回 `unconfirmed`,交底層之已存分支(S12b、變異 M43).
- **H1 之最早日須「恰為」已知之最早日**:只驗「不晚於」時,截短之回應夾一列年代不合之時刻(如 0 即 1970-01-01)即通過;且早於 2018-02 之列不在列舉之月內而被靜默忽略(P3、變異 M44).
- **測試之時鐘**:`createFng({ timers })` 注入「牆鐘固定、其餘為真計時器」之物件(`test/tools/fixture.mjs` `fixedTimers`),使「UTC 今日」決定性;重試與節制以 `timeRetry: 0`、`timeRequestGap: 0` 免等待.每個測試以 `resetGates()` 重設節制狀態:不完整之回應用盡重試即停抓該主機(冷卻 10 分鐘),不重設則其後之測試皆為 `notRequested`.
- **注入之時鐘與節制**:底層對注入之 `timers` 取兩次快照,節制之狀態每次執行各一份;要測「行程內相鄰兩次請求之節制」須用真時鐘(`WDwdataFng()`;A4),注入之時鐘只用於決定「今日」與免等待.
- **同步之測試須於 syncDone 之回調內同步地 stop**(變異之負載下現形):以 `waitUntil` 輪詢到 syncDone 後才 stop,其間計時器可起新一輪,其請求與寫檔落入其後之測試(Y3、Y5、O6 於多項無關之變異下同時失敗).各輪不重疊,於 syncDone 之回調內 stop 即無進行中之輪(`test/api-fng.test.mjs` 之 `stopAt`).
- **「略過」事件可早於請求之到達**:扣住回應以測不重入時,`syncSkip` 可在第一輪之請求到達假伺服器之前即出現;同步點須同時等「請求已到」與「已略過 ≥ 2 次」,再斷言請求數為 1(Y3;變異之負載下現形為 `0 !== 1`).
- **節制之等待事件不釘次數**:底層等待後再驗,計時器之毫秒取整使其可再發一個極短之 `wait`;斷言改為「首個 wait 不超過間隔、兩次送出(attempt 事件之時刻)相隔 ≥ 間隔」(A4;20 次連跑首見於第 9 次).
- **內建 fetch 之預設 UA**:不自設 `User-Agent` 時,Node 之 fetch 仍送 `user-agent: node`;測試斷言「未自設」須允許此預設.
- **mocha 之 `assert.throws(fn, /re/)`** 以 `String(err)`(含 `Error: ` 前綴)比對;以 `^invalid` 起首之正則須改用 `{ message: /re/ }`.

## 2026-12-03 變異

- 腳本一次性(結案即刪).鏡像根:複製 `src`、`test`(不含 `_tmp`)、`package.json` 至 `./tmp/<案>/mirror/w0`、`w1`(2 個工作者、子行程降優先權);每項錨點須恰出現 1 次(先以只核對錨點之模式驗);以鏡像根為工作目錄跑 `unit-parseFng`、`api-fng`(單案 30 秒、行程 300 秒;mocha 之 JSON reporter 以 `--reporter-option output=<檔>` 寫檔,不從 stdout 解析——stdout 夾有被測物之紀錄行,第 1 輪因此 3 項 UNDECIDED).
- 清單(53 項,含 M00 無變異之基準):M01 不驗涵蓋(H1)、M02 不驗 name(G8)、M03 apiError 重試、M04 空全史不重試、M05 上限失效、M06 同日兩列不拒、M07 不驗 00:00、M08 checkRows 不驗屬該月、M09 值不限 0~100、M10 本體不排序、M11 已存本體不限三欄、M12 時刻上限失效、M13 修訂一律覆寫、M14 末日不可取代、M15 末日之判定混入新本體、M16 不重取全部之月(G2 類原型形)、M17 isOpen 恆 false、M17b M16＋M17、M18 未存之當月之空寫記號、M19 已過之月之空不記 missing、M20 全史任一列不合格即全部失敗(G3 原型形)、M21 下載忽略不可定位之列、M22 存檔不記不可定位之列、M23 起日不裁至 2018-02-01、M24 迄日不裁至今日、M25 不分桶、M26 合併不補新日、M27 不用 cache(每月一請求)、M28 不送 Accept、M29 請求最新 10 筆、M30 重抓選項靜默忽略、M31 下載起迄顛倒不拒、M32 有修訂而 status 不為 anomaly、M33 有不採之日或不可定位之列而 status 不為 failed、M34 readFng 不檢 fdData、M35 下載之迄日預設錯、M36 存檔不用 dayStart、M37 偽裝瀏覽器之 UA、M38 時鐘不注入、M40 invalid 不記不可定位之列、M41 末日不限近期、M42 月粒度(有不合格日即整月失敗)、M43 已存之當月缺席以 pending 掩蓋、M44 不驗早於最早日、M45 data 之檢查先於 metadata.error、M47 不記已存之月、M48 下載忽略區間內之不合格日、M49 存檔不記不採之日、M50 有不採之日而 status 不為 failed、M51 時刻收前導零、M52 只處理最新之月(G1 原型形)、M53 同月列不出該月(wsemi getTimeBetween 之起迄相同回 [])。
- 結果:最終之碼與測試 51/53 殺死;M00 存活(基準);M17 存活為等價(底層 `forced = force.has(key) || open`,而 `refetchRecent` 取全部使 `force` 含全部之月;M17b 成對移除即紅 14 案).
- 判讀之教訓:數項無關之變異下同一組測試(Y3、Y5、O6)同時失敗,是測試端之偶發(同步之測試留下進行中之輪、syncSkip 早於請求之到達),非變異之效果;以 JSON reporter 之失敗訊息(`0 !== 1` 等)定位.
