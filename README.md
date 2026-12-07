# w-dwdata-fng
A download tool for the Crypto Fear & Greed Index (alternative.me): daily values with download, save, verification against the full history, sync and read, built on w-dwdata-source.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-dwdata-fng.svg?style=flat)](https://npmjs.org/package/w-dwdata-fng) 
[![license](https://img.shields.io/npm/l/w-dwdata-fng.svg?style=flat)](https://npmjs.org/package/w-dwdata-fng) 
[![npm download](https://img.shields.io/npm/dt/w-dwdata-fng.svg)](https://npmjs.org/package/w-dwdata-fng) 
[![npm download](https://img.shields.io/npm/dm/w-dwdata-fng.svg)](https://npmjs.org/package/w-dwdata-fng) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-dwdata-fng.svg)](https://www.jsdelivr.com/package/npm/w-dwdata-fng)

## 定位
加密貨幣恐慌與貪婪指數之下載、落檔與續抓工具

## 何時用 / 不適用
- 適用:下載 alternative.me 之加密貨幣恐慌與貪婪指數(Crypto Fear & Greed Index)每日值(`downloadFng`).
- 適用:把全史存於本機並定時更新(`saveFng`、`syncFng`、`readFng`):已存缺漏之日於下次存檔補回,來源改動舊日之值時保留已存值並回報.
- 不適用:盤中或分鐘級之情緒資料;來源每日一值.
- 不適用:各幣種個別之指數;來源之指數以比特幣為主.
- 不適用:幣價 K 線等行情,請用 `w-dwdata-binance`.

## API 一覽
<!-- wpt:api:start files=WDwdataFng.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WDwdataFng |  | 建立恐慌與貪婪指數(Crypto Fear & Greed Index；alternative.me)之下載、存檔、同步與讀取之函數(建於w-dwdata-source之單位迴圈)。 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-dwdata-fng
```

Node.js 18 or later (built-in `fetch`). Runtime dependencies: `wsemi`, `w-dwdata-source`(請求、節制、重試、單位檔、依鍵提交與同步之共用底層).

#### Example:
```alias
import WDwdataFng from 'w-dwdata-fng'

async function test() {

    let wdd = WDwdataFng()

    //下載(起迄皆含; undefined 或 null 為不設界): 2018年2月1日至3日
    let rows = await wdd.downloadFng('2018-02-01', '2018-02-03')
    console.log(rows)
    // => [
    //   { date: '2018-02-01', value: 30, classification: 'Fear' },
    //   { date: '2018-02-02', value: 15, classification: 'Extreme Fear' },
    //   { date: '2018-02-03', value: 40, classification: 'Fear' }
    // ]

    //存檔(每UTC月一個單位; 每次以全史逐日核對全部之月)
    let r = await wdd.saveFng('alternative', { fdData: './data' })
    console.log(r.status, r.revised, r.failed)
    // => 'saved' [] [](首次); 之後為'upToDate'、'saved'或'anomaly'(有修訂或來源未再列出之日)

    //讀取已存之各列(不連網)
    let saved = await wdd.readFng('./data', 'alternative', { dayStart: '2026-07-01' })

    //定時同步(預設每1小時存檔一次)
    let s = wdd.syncFng('alternative', { fdData: './data' })
    s.run()
    // ...
    s.stop()

}
test()
```

## 用法
以本機假伺服器代替來源(經 `opt.endpoint`),離線可跑;實際使用時不給 `endpoint`,即向 alternative.me 請求(需連網).執行後於工作目錄產生 `./data`.

```alias
import http from 'http'
import WDwdataFng from 'w-dwdata-fng/src/WDwdataFng.mjs'

//假伺服器回2018年2月1日至3日(來源之回應格式, 由新到舊)
let body = {
    name: 'Fear and Greed Index',
    data: [
        { value: '40', value_classification: 'Fear', timestamp: '1517616000' },
        { value: '15', value_classification: 'Extreme Fear', timestamp: '1517529600' },
        { value: '30', value_classification: 'Fear', timestamp: '1517443200' },
    ],
    metadata: { error: null },
}
let srv = http.createServer((req, res) => res.end(JSON.stringify(body)))
await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
let endpoint = `http://127.0.0.1:${srv.address().port}/fng/`

let wdd = WDwdataFng()

//下載期間之各列
console.log(await wdd.downloadFng('2018-02-01', '2018-02-02', { endpoint }))
// => [
// =>   { date: '2018-02-01', value: 30, classification: 'Fear' },
// =>   { date: '2018-02-02', value: 15, classification: 'Extreme Fear' }
// => ]

//存檔(每UTC月一個單位; 此例只處理2018年2月)後讀回
let r = await wdd.saveFng('alternative', { endpoint, fdData: './data', dayEnd: '2018-02-28' })
console.log(r.status, r.nSaved)
// => saved 1
console.log(await wdd.readFng('./data', 'alternative', { dayStart: '2018-02-03' }))
// => [ { date: '2018-02-03', value: 40, classification: 'Fear' } ]

srv.close()
```

## Data source
alternative.me 之公開 API(不需金鑰),`GET https://api.alternative.me/fng/`。本套件之請求固定為 `?limit=0&format=json`(全部歷史,單一請求;2026-12-02 實測約 300 KB、約 1 秒),不送 `date_format`。明給之標頭只有 `Accept: application/json`;不自設 `User-Agent`(實測不需要,不偽裝瀏覽器;`opt.userAgent` 給了才送)。轉址不跟隨(3xx 視為不合格之回應)。

回應(各值皆為字串,`data` 由新到舊,只有最新一列有 `time_until_update`):
```alias
{ "name": "Fear and Greed Index",
  "data": [ { "value": "12", "value_classification": "Extreme Fear", "timestamp": "1796169600", "time_until_update": "37585" }, { "value": "12", "value_classification": "Extreme Fear", "timestamp": "1796083200" }, ... ],
  "metadata": { "error": null } }
```

實測(2026-12-02,全史 3,223 列;2026-12-03 以 `test/tools/liveNetwork.mjs` 再核):
- 最早日 2018-02-01,最新日為 UTC 今日;每日一值;`timestamp` 皆為該日 UTC 00:00;值為 5 ~ 95 之整數;分類 5 種,與值之區間一致:`Extreme Fear`(≤ 25)、`Fear`(26 ~ 46)、`Neutral`(47 ~ 54)、`Greed`(55 ~ 75)、`Extreme Greed`(≥ 76)。
- **缺日 4 日(來源無該日之值,本套件不補)**:2018-04-14、2018-04-15、2018-04-16、2024-10-26;無重複日。
- 參數錯誤亦為 HTTP 200,錯誤在 `metadata.error`、`data` 為空陣列(例:`limit=-1` 回 `"invalid 'limit' qualifier"`);本套件視為失敗(不重試)。來源無日期區間之參數,故一律取全史後於本地依月與日篩選。
- 頻率限制(來源之 API 文件頁 https://alternative.me/crypto/api/ 之通則):每分鐘 60 個請求,以 10 分鐘為窗,並請避免不必要之請求;預設 `timeRequestGap` 為 2000 毫秒(同一主機至多每分鐘 30 個)。

## Timing and alignment(回測必讀)
- `date` 為 **UTC 日**(`YYYY-MM-DD`)。來源之 `timestamp` 恆為該日 UTC 00:00。
- **該日之值於該日 UTC 00:00 前後才公布**:2026-12-02 13:33:42(UTC)之請求回 `time_until_update` 為 37578 秒,加上去恰為次日 00:00:00(UTC),即每日 UTC 00:00 更新一次,更新後該日之列即出現。公布之確切時刻(是否有數分鐘之延遲)**未實測**(須於 UTC 00:00 前後輪詢),故本套件不提供「可得時刻」欄位。
- 回測時須以公布時刻對位,不可把 `date = D` 之值當成 D 日以前已知:
    - 以 UTC 日線(開於 00:00Z)回測:D 日之值最早可用於 D 日之開盤之後;用於 D-1 日收盤(= D 日 00:00Z)之決策即偷看(與公布同時刻,實務上有延遲)。保守作法:以 D 日之值決策 D+1 日,或於 D 日 00:00Z 後加上使用端認定之延遲。
    - 以其他時區之日線對位:台北日 T 之開盤(00:00)為 UTC T-1 日 16:00,其時已公布之最新值為 `date = T-1`;`date = T` 之值於台北 08:00 才公布。
- 缺日不補值:4 日缺口之處理(略過、沿用前值等)由使用端決定。
- 本輪開始時之已存末日(且不早於 UTC 昨日)若於來源改值,以來源之新值取代(來源當日之值可能尚在更新);其餘之日之改值只回報(`revised`)、不覆寫,回測之已存資料因而可重現。

## Terms of use(標示來源)
來源之〈Fear and Greed Index API〉規則(2026-12-02 讀自 https://alternative.me/crypto/fear-and-greed-index/ ,**以來源之原文為準**):不得用其資料冒充來源或建立易與其混淆之服務;**須適當標示資料來源並明顯引用**;商業使用須於資料之展示處緊鄰標示來源;適用於其全部恐慌與貪婪資料(不限 API)。API 文件頁另載:不保證服務,來源可隨時更改或停止。本套件只下載與存檔(存檔之表頭記來源之端點),不負責標示;使用端於展示或發布(報告、圖表、網頁等)時須於資料旁標示,例如 `Data from alternative.me`。

## API

| 函數 | 作用 | 回傳 |
|---|---|---|
| `downloadFng(dateStart, dateEnd, opt)` | 下載區間內之各列(`undefined` 與 `null` 為不設界;起日不設為 2018-02-01、迄日不設為 UTC 今日) | Promise:各列之陣列(區間內無資料為 `[]`);取得或檢核失敗為 `undefined`(不回傳部分) |
| `saveFng(name, opt)` | 存檔:每 UTC 月一個單位,每次以全史逐日核對範圍內之全部之月 | Promise:結果物件(見下) |
| `syncFng(name, opt)` | 每 `opt.timeSyncInterval` 毫秒存檔一輪;上一輪未結束時略過 | `{ run, stop }` |
| `readFng(fdData, name, opt)` | 讀取已存之各列(不連網、不寫檔);`opt.dayStart`、`opt.dayEnd` 篩選 | Promise:各列之陣列;資料夾不存在為 `[]`;單位檔不合格(含只有本體而無表頭之月)時 reject `invalid data file: ... report[fng] unit[YYYY-MM]`(再存檔即補回;來源已無該月之列者見〈Storage〉) |

四者亦掛於 `WDwdataFng()` 回傳之物件。

**列**:`{ date, value, classification }`。`date` 為 UTC 日;`value` 為 0 至 100 之整數;`classification` 為來源之分類字串(原樣,不依值重算)。來源之 `time_until_update` 不取。

**saveFng 之回傳**(w-dwdata-source 之結果物件加上 `revised`、`invalid`):

| 欄 | 說明 |
|---|---|
| `status` | `'failed'`(有失敗之月,或有時刻無法解析之列)、`'anomaly'`(無失敗而有 `notInResponse` 或 `revised`)、`'saved'`(有寫檔)、`'upToDate'` |
| `added`、`changed` | `[{ source, report, unit, n }]`:各月新增之日數、被取代之日數(只有本輪開始時之已存末日且不早於 UTC 昨日者會被取代) |
| `revised` | `[{ date, old: { value, classification }, new: { value, classification } }]`:已存之日於來源改值者(**保留已存之值**;每輪皆報;要改採新值者刪除該月之兩個單位檔後再存檔) |
| `notInResponse` | `[{ source, report, unit, n }]`:已存而來源未再列出之日數(保留不刪;每輪皆報) |
| `failed` | `[{ source, report, unit, kind, httpStatus, attempts, request }]`:失敗之月。`kind` 為請求之分類、`'invalid'`(該月之列全不合格)、`'unrepaired'`(不合格之已存檔而來源無該月之列,原檔保留)、`'saveError'`、`'readError'` 等;`request` 為所屬之請求於本次呼叫內之序號(全史請求失敗或由全史判定不合格之各月同號),非請求之失敗為 `null` |
| `invalid` | `[{ unit, date, code, n }]`:不採之日(`code` 為 `'invalidRow'`:值、分類、時刻不合格;`'duplicateDate'`:同日兩列以上,該日全不採;`n` 為 1),或 `'unlocatedRow'`(時刻無法解析而無法歸月;`unit`、`date` 為 `null`、`n` 為列數);有任一者 `status` 為 `'failed'` |
| `missing` | `[{ dataset, unit }]`:來源無資料之已過之月(寫記號,下次存檔仍重驗) |
| `nSaved`、`nMarked`、`nSkipped`、`nUnchanged`、`nPending`、`first`、`last`、`kind`、`httpStatus`、`attempts`、`halted`、`haltedKeys`、`haltedSources`、`stopped`、`shrunk`、`unavailable`、`datasets`、`fd` | 同 w-dwdata-source 之 `runSave`(`fd` 含資料名稱之路徑、`haltedKeys` 為主機,勿整份印入紀錄) |

## Storage
`<fdData>/<name>/alternativeme/fng/<YYYY>/<YYYY-MM>.body.gz` 與 `<YYYY-MM>.head.json`(月為 UTC 月;w-dwdata-source 之單位檔)。本體為該月之來源原列(`value`、`value_classification`、`timestamp` 三欄,依日期遞增之 JSON,gzip);表頭記來源代號、報表、月、端點、取得時刻、大小與 SHA-256。取得時刻不晚於該輪全史請求之時刻(一輪跨月結束時不記處理時刻);回應缺該月之已存日(`notInResponse`)而該月於該輪開始時仍未結束者,沿用原取得時刻。內容不變者不重寫(當月內容不變而於該輪中跨過月結束者只更新表頭)。全史約 107 個月。

- **每次存檔之核對**:以單一請求取全史,範圍內(`opt.dayStart`、`opt.dayEnd` 所在之月,未給為 2018-02 至當前之月)之**全部之月**皆與已存者逐日核對:已存無而來源有之日補上(中間之月被刪除、損毀,或來源事後補上缺日或整月者,下次存檔即補回);同日而改值者保留已存值並回報 `revised`(本輪開始時之已存末日且不早於 UTC 昨日者除外);已存而來源未再列出者(含已存之月整月缺席、當月亦然)保留並回報 `notInResponse`。
- **不合格之處置**:不合格之日(值、分類、時刻、同日兩列)只排除該日(不寫入,已存之值保留),記入 `invalid`、`status` 為 `'failed'`,該月之其他日與其他月照存;某月之列全不合格者該月失敗(`failed`);回應不完整(可定位之最早日不為 2018-02-01)、`metadata.error` 非 null、`name` 不符、非 JSON 者一個檔都不寫。
- **單位檔不合格**(大小、雜湊、表頭、逐列檢核;只有本體而無表頭者亦是):`readFng` 讀到即 reject(訊息指出月,不含路徑)。再存檔時依本體與來源而定:
    - 來源有該月之列:重取並補回;表頭不符或遺失而本體仍可解析者,以其本體為依鍵合併之基準(不因壞表頭而丟失已存之日),改值保留舊值列 `revised`。
    - 來源無該月之列、本體仍可解析:本體保留、列 `notInResponse`,表頭不修(`readFng` 仍 reject)。
    - 來源無該月之列、本體無從作基準(解不開、內容不合):原檔原樣保留、不寫記號,列入 `failed`(`kind` 為 `'unrepaired'`)。
    - 後二者確認可棄時,刪除該月之兩個單位檔後再存檔即重建(來源仍無該月者:已過之月寫記號、列 `missing`,當月計入 `nPending`)。
- **本輪開始時之已存末日**(唯一可能被來源新值取代之日)只計合格之已存資料;其後之月另有不合格或無法讀取之檔時末日不可知,該輪不取代任何日(改值一律列 `revised`)。
- 同一行程內同一資料夾之存檔依序執行;不同行程同時寫同一資料夾不受保護(請只由一個行程寫入)。

## Options
下列選項皆為一般物件 `opt` 之自有屬性;`undefined`、`null` 視為未給。

| 選項 | 預設 | 適用 | 說明 |
|---|---|---|---|
| `endpoint` | `'https://api.alternative.me/fng/'` | download、save、sync | 資料來源(http 或 https,不含帳密、查詢字串、片段與空白);**給了而無效即拒絕** |
| `dayStart`、`dayEnd` | — | save、sync(以所在之月為單位);read(逐日篩選) | `YYYY-MM-DD`(UTC 日);**給了而無效、或迄日早於起日即拒絕**;每次存檔皆生效(範圍外之已存月不動) |
| `fdData` | `'./data'` | save、sync | 儲存之根資料夾;**給了而無效即拒絕**(非字串、空字串、含 NUL) |
| `proxy` | — | download、save、sync | 不支援;給了即拒絕(代理為行程層級之設定,請以 `NODE_USE_ENV_PROXY=1` 搭配 `HTTPS_PROXY`) |
| `refetchDays`、`refetchRecent`、`recheckMissing` | — | save、sync | 不提供(每次存檔皆逐日核對全部之月);給了即拒絕 |
| `retryTimes` | `3` | download、save、sync | 重試次數;第 i 次重試前等待 `timeRetry*3^(i-1)` 毫秒 |
| `timeRetry`、`timeRetryMax` | `1000`、`60000` | 同上 | 重試之間隔基數與每次等待之上限(429 之 `Retry-After` 超過上限即停止重試並暫停該主機) |
| `timeRequest` | `30000` | 同上 | 單一請求之逾時(毫秒,1 ~ 300000) |
| `timeRequestGap` | `2000` | 同上 | 同一主機任兩次送出至少相隔之毫秒數(行程內共用;0 為不節制) |
| `netFailTimes` | `3` | 同上 | 同一主機連續連線失敗幾次即於本次停抓 |
| `userAgent` | 不送 | 同上 | `User-Agent` 標頭 |
| `timeSyncInterval` | `3600000` | sync | 同步間隔(毫秒) |
| `onTrace` | — | download、save、sync | 觀察回調(凍結之事件;不含網址與主機):請求之 `wait`、`gate`、`attempt`、`result`、`retry`、`halt`、`done`;存檔之各月 `unit`;同步之 `syncRun`、`syncDone`(n、status、kind)、`syncSkip` |
| `useShowLog`、`debug`、`funLog` | `false`、`false`、`console.warn` | 同上 | 進度紀錄與警告(`debug: true` 時,被預設取代之執行參數輸出警告,不含傳入之值) |

決定資料口徑、寫入目標或來源者(`endpoint`、`dayStart`、`dayEnd`、`fdData`、`proxy`、重抓選項、起迄日、`name`、`readFng` 之 `fdData`)給了而無效即拒絕;其餘為執行參數,給了而無效改用預設;整數類接受數字字串。拒絕皆先於任何連網、建夾與寫檔:`syncFng` 同步拋錯,其餘之 Promise reject;訊息格式為 `invalid <名稱>: must ...`,不帶傳入之值。紀錄只含來源代號(`alternativeme`)、報表(`fng`)、月與代碼,不含資料名稱、儲存路徑與網址。

## Request classification
| 回應 | 處置 |
|---|---|
| HTTP 2xx 且合格 | 取得 |
| HTTP 2xx 而 `metadata.error` 非 null | `badRequest`(code `apiError`),不重試 |
| HTTP 2xx 而 `name` 不為 `Fear and Greed Index` | `unknownFormat`(code `name`),不重試(非本來源之回應) |
| HTTP 2xx 而非 JSON、結構不符、全史為空、可定位之最早日晚於 2018-02-01(不完整)或早於之(年代不合) | `invalidResponse`(code `json`、`structure`、`empty`、`incomplete`、`firstDay`),重試;用盡即暫停該主機 |
| 本體逾 16 MiB | `tooLarge`,不重試 |
| 某日之列不合格(值非 0 ~ 100 之整數字串、分類非英文字母、`timestamp` 非 UTC 00:00、同日兩列) | 存檔只排除該日(`invalid`);下載之區間含該日者回 `undefined`;不重試 |
| 429(`Retry-After`)、403、5xx、逾時、連線錯誤、3xx | 重試(依 w-dwdata-source) |
| 400、404 與其餘 4xx | 不重試 |

## Tests
`npm test`(只連本機之假伺服器;對外連線一律擋下並於結束時斷言 0 次)。

| 檔 | 案數 | 內容 |
|---|---|---|
| `unit-parseFng` | 16 | 回應之分類(結構、name、apiError、空、不完整、年代不合、上限)、分月、逐日分流、逐列檢核、本體 |
| `unit-adapter` | 5 | 鉤子之契約(w-dwdata-source 之 `checkAdapterContract`)、已存本體與記號之檢核、各月之列舉與 UTC 昨日之界線(跨月、跨年、閏年、無效日期) |
| `api-fng` | 61 | 請求之形狀、節制與停抓冷卻、下載、存檔與補回(中間之月被刪或損毀、來源暫缺後補齊、不合格之日只排除該日、不完整之回應不寫、修訂不覆寫、來源未再列出者保留、不合格之已存檔無從重建者保留、只剩本體之月、取得時刻、寫檔失敗、跨年)、讀取、同步、收拒、紀錄 |

連網之手動核對:`node test/tools/liveNetwork.mjs`(至多 4 個請求、不重試、任兩次送出相隔 ≥ 5 秒;全部通過離開碼 0;`--only N4` 只跑一案)。

## Known limitations
- 資料為來源之原樣,不補值、不剔除、不重算分類、不換時區。
- 來源為非契約性之公開 API(「may at any time change or discontinue」);回應之欄位或值域改變時,不合格者視為失敗而非靜默取得。來源已知之最早日(2018-02-01)寫死於本套件,來源刪除該日之資料時存檔與下載皆會失敗(不完整之回應)。
- 每次存檔與下載皆取全史(約 300 KB),無「只取最新」之模式。
- 公布之確切時刻未實測(見〈Timing and alignment〉)。
- 來源之指數以比特幣為主(其頁面說明),不是各幣種之指數。

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-dwdata-fng/global.html).
