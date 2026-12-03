import path from 'path'
import isday from 'wsemi/src/isday.mjs'
import chkPath from 'wsemi/src/chkPath.mjs'
import { runSave, runDownload, runRead, createSync, readerOf, rejectOpt, rejectProxy, readRun, readEndpoint, readFdWrite, readDayRange, checkName, showId, realTimers, RUN_KEYS } from 'w-dwdata-source/src/WDwdataSource.mjs'
import { SOURCE, DATASET, UTC, makeFngAdapter } from './adapter.mjs'
import { FIRST_DAY } from './parseFng.mjs'


//恐慌與貪婪指數之下載、存檔、讀取與同步之入口(內部使用; 單一擁有者): 選項之讀取、請求、節制、單位檔與依鍵提交經w-dwdata-source; 本檔只定本來源之預設、範圍與回傳之形狀


//PKG, 警告之前綴
let PKG = 'w-dwdata-fng'


//ENDPOINT, 來源之端點(預設)
let ENDPOINT = 'https://api.alternative.me/fng/'


//RUN_DEFAULTS, 執行參數之預設(來源所定): 節制2秒(來源載明每分鐘60個請求)、逾時30秒、無公布寬限、不送User-Agent(實測不需要, 不偽裝瀏覽器)
let RUN_DEFAULTS = { timeRequestGap: 2000, timeRequest: 30000, timeGrace: 0, userAgent: null }


//SYNC_INTERVAL, 同步間隔之預設(1小時; 來源每日UTC 00:00更新一次)
let SYNC_INTERVAL = 3600000


//NO_REFETCH, 家族之重抓選項(本套件每次存檔皆以全史逐日核對全部之月, 不提供; 給了即拒, 不靜默忽略)
let NO_REFETCH = ['refetchDays', 'refetchRecent', 'recheckMissing']


//KEYS_DOWNLOAD, KEYS_SAVE, KEYS_READ, 各入口預讀之鍵(V11快照)
let KEYS_DOWNLOAD = ['proxy', 'endpoint', ...RUN_KEYS]
let KEYS_SAVE = ['proxy', 'endpoint', 'fdData', 'dayStart', 'dayEnd', ...NO_REFETCH, ...RUN_KEYS]
let KEYS_READ = ['dayStart', 'dayEnd']


//MSG_NO_REFETCH, 重抓選項之拒收訊息
let msgNoRefetch = (k) => `invalid opt.${k}: must be absent (every save verifies all months against the full history)`


//rejectRefetch, 重抓選項給了(undefined與null以外; 含讀取拋錯)即拒
let rejectRefetch = (rd) => {
    for (let k of NO_REFETCH) {
        let st = rd.status(k)
        if (st === 'absent') {
            continue
        }
        if (st === 'given') {
            let v = rd.read(k)
            if (v === undefined || v === null) {
                continue
            }
        }
        throw new Error(msgNoRefetch(k))
    }
}


//checkDayArg, 一般參數之日期(K2): undefined與null為不設界(回傳null); 給了須為存在之曆日'YYYY-MM-DD'
let checkDayArg = (v, name) => {
    if (v === undefined || v === null) {
        return null
    }
    if (!isday(v)) {
        throw new Error(`invalid ${name}: must be a date string YYYY-MM-DD`)
    }
    return v
}


//newCtx, 一次呼叫之收集處(見adapter.mjs)
let newCtx = (mode) => ({ mode, revised: [], invalid: [], unlocated: 0, replaceable: undefined, today: null })


//countBy, 依鍵計數(保留首見之序)
let countBy = (arr, keyOf) => {
    let m = new Map()
    for (let v of arr) {
        let k = keyOf(v)
        m.set(k, (m.get(k) || 0) + 1)
    }
    return m
}


//finish, 底層之結果加上本來源之欄位: revised(保留已存值之修訂)、invalid(不採之日, 與不可定位之列); 有不採之日或不可定位之列者status為'failed', 有revised而無失敗者為'anomaly'; 紀錄依月彙總(只含來源代號、報表、月、代碼與日數)
let finish = (res, ctx) => {
    let invalid = ctx.invalid.map((v) => ({ unit: v.unit, date: v.date, code: v.code, n: 1 }))
    for (let [k, n] of countBy(ctx.invalid, (v) => `${v.unit}|${v.code}`)) {
        let [u, code] = k.split('|')
        console.log(`can not take ${SOURCE} report[${DATASET}] unit[${showId(u)}]`, `code[${code}] days[${n}]`)
    }
    if (ctx.unlocated > 0) {
        invalid.push({ unit: null, date: null, code: 'unlocatedRow', n: ctx.unlocated })
        console.log(`can not locate ${SOURCE} report[${DATASET}]`, `rows[${ctx.unlocated}]`)
    }
    for (let [k, n] of countBy(ctx.revised, (v) => v.date.slice(0, 7))) {
        console.log(`revised ${SOURCE} report[${DATASET}] unit[${showId(k)}]`, `days[${n}] kept the stored values`)
    }
    let status = res.status
    if (invalid.length > 0) {
        status = 'failed'
    }
    else if (ctx.revised.length > 0 && (status === 'saved' || status === 'upToDate')) {
        status = 'anomaly'
    }
    return { ...res, status, revised: ctx.revised.map((v) => ({ ...v })), invalid }
}


/**
 * 建立入口函數(內部使用；inj.timers為時鐘之注入，供測試；未給用真時鐘)。WDwdataFng以預設建立之。
 *
 * @function createFng
 * @param {Object} [inj={}] - { timers }
 * @returns {Object} 回傳 { downloadFng, saveFng, syncFng, readFng }
 */
let createFng = (inj = {}) => {
    let timers = inj.timers === undefined ? realTimers : inj.timers

    //readSave, 存檔與同步之選項(先於任何連網、建夾、寫檔)
    let readSave = (fn, name, opt, sync) => {
        let rd = readerOf(PKG, fn, opt, KEYS_SAVE)
        rejectOpt(rd)
        rejectProxy(rd)
        checkName(name)
        let endpoint = readEndpoint(rd, ENDPOINT)
        let fdData = readFdWrite(rd)
        let { dayStart, dayEnd } = readDayRange(rd)
        rejectRefetch(rd)
        let run = readRun(rd, sync ? { ...RUN_DEFAULTS, timeSyncInterval: SYNC_INTERVAL } : RUN_DEFAULTS)
        return { root: path.resolve(fdData, name), endpoint, dayStart, dayEnd, run }
    }

    //saveCore, 存檔一輪
    let saveCore = async (s, signal) => {
        let ctx = newCtx('save')
        let adapter = makeFngAdapter(ctx)
        let res = await runSave([{ adapter, datasets: [DATASET] }], {
            root: s.root,
            endpoints: { [SOURCE]: s.endpoint },
            from: s.dayStart,
            to: s.dayEnd,
            refetchDays: [],
            refetchRecent: Number.MAX_SAFE_INTEGER, //全部之月皆重取(全史已於同一請求取得), 逐日核對已存者(底層README所定全史型之寫法)
            recheckMissing: false,
            run: s.run,
            timers,
        }, signal)
        return finish(res, ctx)
    }

    /**
     * 下載恐慌與貪婪指數(Crypto Fear & Greed Index；alternative.me)之每日值：以單一請求取來源之全史(GET <endpoint>?limit=0&format=json)，回傳日期在[dateStart, dateEnd]內之各列(依日期遞增)。來源於展示處須標示(見README〈Terms of use〉)。
     * 各列 { date, value, classification }：date為UTC日'YYYY-MM-DD'(來源之時刻恆為各日UTC 00:00；該日之值於該日UTC 00:00前後才公布，回測時須以公布時刻對位，見README〈Timing and alignment〉)，value為0至100之整數，classification為來源之分類字串原樣('Extreme Fear'、'Fear'、'Neutral'、'Greed'、'Extreme Greed'；不依值重算)。缺日不補(實測全史缺2018-04-14~16與2024-10-26)。
     * 回應之檢核：頂層name須為'Fear and Greed Index'、metadata.error須為null、全史非空且可定位之最早日恰為2018-02-01(不完整之回應不當成功)；各列逐列嚴格檢核(值、分類、UTC 00:00之時刻、同日不得兩列)，不合格之日落在區間內、或有時刻無法解析之列者，回傳undefined(不回傳部分之結果)；區間外之不合格日不影響。重試、節制與分類見README〈Request classification〉。
     *
     * @async
     * @function downloadFng
     * @param {String} [dateStart] - 起日'YYYY-MM-DD'(含，UTC日)；undefined與null為不設起日；給了而非存在之曆日即reject
     * @param {String} [dateEnd] - 迄日'YYYY-MM-DD'(含，UTC日)；undefined與null為不設迄日(至UTC今日)；給了而無效或早於dateStart即reject
     * @param {Object} [opt={}] - 可選參數設定(一般物件；undefined與null視為未給；非一般物件即reject)
     * @param {*} [opt.proxy] - 不支援：給了(undefined與null以外)即reject；代理為行程層級之設定(NODE_USE_ENV_PROXY=1搭配HTTPS_PROXY)
     * @param {String} [opt.endpoint='https://api.alternative.me/fng/'] - 來源之端點(http或https，不含帳密、查詢字串、片段與空白)；決定資料來源，給了而無效即reject
     * @param {Integer} [opt.retryTimes=3] - 重試次數(非負整數)；第i次重試前等待timeRetry*3^(i-1)毫秒(不超過timeRetryMax)
     * @param {Integer} [opt.timeRetry=1000] - 重試間隔之基數毫秒數
     * @param {Integer} [opt.timeRetryMax=60000] - 每次等待之上限毫秒數；429之Retry-After超過此值即停止重試
     * @param {Integer} [opt.timeRequest=30000] - 單一請求之逾時毫秒數(1~300000)
     * @param {Integer} [opt.timeRequestGap=2000] - 同一主機任兩次送出之最短間隔毫秒數(行程內共用；0為不節制)
     * @param {Integer} [opt.netFailTimes=3] - 同一主機連續連線失敗幾次即於本次停抓
     * @param {String} [opt.userAgent] - User-Agent(未給不送)
     * @param {Boolean} [opt.useShowLog=false] - 是否輸出進度紀錄(只含來源代號、月與代碼；不含網址、路徑與資料名稱)
     * @param {Function} [opt.onTrace] - 請求之觀察回調(凍結之事件：wait、gate、attempt、result、retry、halt、done；不含網址與主機)
     * @param {Boolean} [opt.debug=false] - 執行參數因無效而改用預設時是否警告(不印傳入之值)
     * @param {Function} [opt.funLog] - 警告之出口(未給用console.warn)
     * retryTimes、timeRetry、timeRetryMax、timeRequest、timeRequestGap、netFailTimes、userAgent、useShowLog為執行參數：undefined與null視為未給(用預設)，給了而無效改用預設、不reject；整數類接受數字字串。
     * @returns {Promise} 回傳Promise，resolve為各列之陣列(區間內無資料為空陣列)；取得或檢核失敗(重試後仍失敗)為undefined；dateStart、dateEnd、opt、opt.endpoint、opt.proxy無效時於任何連網前reject，訊息為'invalid <名稱>: must ...'且不帶輸入值
     * @example
     *
     * import WDwdataFng from 'w-dwdata-fng'
     *
     * let rows = await WDwdataFng().downloadFng('2018-02-01', '2018-02-03')
     * console.log(rows)
     * // => [{ date: '2018-02-01', value: 30, classification: 'Fear' }, { date: '2018-02-02', value: 15, classification: 'Extreme Fear' }, { date: '2018-02-03', value: 40, classification: 'Fear' }]
     *
     */
    let downloadFng = async (dateStart, dateEnd, opt = {}) => {
        let ts = checkDayArg(dateStart, 'dateStart')
        let te = checkDayArg(dateEnd, 'dateEnd')
        if (ts !== null && te !== null && te < ts) {
            throw new Error('invalid dateEnd: must be a date string YYYY-MM-DD not earlier than dateStart')
        }
        let rd = readerOf(PKG, 'downloadFng', opt, KEYS_DOWNLOAD)
        rejectOpt(rd)
        rejectProxy(rd)
        let endpoint = readEndpoint(rd, ENDPOINT)
        let run = readRun(rd, RUN_DEFAULTS)
        let from = ts === null ? FIRST_DAY : ts
        let to = te === null ? UTC.dayOf(timers.now()) : te
        let adapter = makeFngAdapter(newCtx('download'))
        let r = await runDownload(adapter, { endpoint, from, to, dataset: DATASET, run, timers })
        if (!r.ok) {
            console.log(`can not get ${SOURCE} report[${DATASET}]`, `kind[${showId(r.kind)}]`)
            return undefined
        }
        return r.rows
    }

    /**
     * 下載並儲存恐慌與貪婪指數(每UTC月一個單位；經w-dwdata-source之單位檔與依鍵提交)。每次存檔以單一請求取全史，**逐日核對範圍內之全部之月**：
     * - 已存無而來源有之日補上(中間之月被刪除、損毀或來源事後補上者，下次存檔即補回)；
     * - 同日而值或分類與已存者不同時，**保留已存之值**並列於revised(含舊值與新值；不靜默改寫歷史)，唯本輪開始時之已存末日且不早於UTC昨日者(來源當日之值可能尚在更新)以來源之新值取代並計入changed；要改採來源之新值者，刪除該月之單位檔後再存檔即以來源為準；
     * - 已存而來源未再列出之日保留(不刪)，該月記入notInResponse(當月亦然)；
     * - 不合格之日(值、分類、時刻、同日兩列)只排除該日(不寫入、已存之值保留)，記入invalid且status為'failed'，該月之其他日與其他月照存；該月之列全不合格者該月失敗(記入failed)；有時刻無法解析之列者，其餘照存，status為'failed'並記入invalid；
     * - 回應不完整(可定位之最早日不為2018-02-01)、metadata.error非null、name不符者皆不寫；
     * - 已存之單位檔不合格(壞檔、只有本體等)者：本體仍可解析即為依鍵合併之基準(回應有該月之列即重建；無則本體保留、記入notInResponse，表頭不修)；本體無從作基準(解不開、內容不合)而回應無該月之列者，原檔原樣保留(不寫記號)，記入failed且kind為'unrepaired'。確認可棄者刪除該月之兩檔後再存檔即重建(來源仍無該月者：已過之月寫記號、當月計入nPending)。本輪開始時之已存末日只計合格之已存資料，其後之月另有不合格或無法讀取之檔者該輪不取代任何日。
     * 存於'<fdData>/<name>/alternativeme/fng/<YYYY>/'，各月為'YYYY-MM.body.gz'(該月之來源原列：value、value_classification、timestamp，依日期遞增之JSON，gzip)與'YYYY-MM.head.json'(表頭：端點、取得時刻、大小、SHA-256)；內容不變者不重寫。同一行程內同一資料夾之存檔依序執行；不同行程同時寫同一資料夾不受保護(請只由一個行程寫入)。
     *
     * @async
     * @function saveFng
     * @param {String} name - 資料名稱分類(儲存路徑之一段；非空、不含路徑分隔字元與控制字元、不為'.'與'..'等，wsemi之chkPath之segment規則)；無效即reject
     * @param {Object} [opt={}] - 可選設定參數(一般物件；非一般物件即reject)；請求相關之選項同downloadFng
     * @param {String} [opt.fdData='./data'] - 儲存的根資料夾路徑；決定寫入目標，給了而無效(非字串、空字串、含NUL)即reject
     * @param {String} [opt.dayStart] - 處理範圍之起日'YYYY-MM-DD'(UTC；以其所在之月起，整月處理)；每次皆生效；未給為來源之全部(2018-02-01起)；早於起日之已存月不動；決定資料口徑，給了而無效即reject
     * @param {String} [opt.dayEnd] - 處理範圍之迄日'YYYY-MM-DD'(UTC；至其所在之月，整月處理)；未給至UTC今日；給了而無效或早於opt.dayStart即reject
     * @param {*} [opt.refetchDays] - 不提供(每次存檔皆逐日核對全部之月)；給了即reject，opt.refetchRecent、opt.recheckMissing亦同
     * @returns {Promise} resolve回傳w-dwdata-source之結果物件加上revised與invalid：{ status, stopped, kind, httpStatus, attempts, halted, haltedKeys, haltedSources, datasets, fd, nSaved, nMarked, nSkipped, nUnchanged, nPending, first, last, added, changed, failed, missing, shrunk, notInResponse, unavailable, revised, invalid }。status依序為'failed'(有失敗之月、不採之日或不可定位之列)、'anomaly'(無失敗而有notInResponse或revised)、'saved'(有寫檔)、'upToDate'；first、last為本次寫入之最早與最晚之月；added、changed為 [{ source, report, unit, n }](n為日數)；failed為 [{ source, report, unit, kind, httpStatus, attempts, request }](kind為請求之分類、'invalid'(該月之列全不合格)、'unrepaired'(不合格之已存檔無從重建)、'saveError'等；request為所屬之請求於本次呼叫內之序號，全史請求失敗或由全史判定不合格之各月同號，非請求之失敗為null)；missing為來源無資料之已過之月 [{ dataset, unit }]；revised為 [{ date, old: { value, classification }, new: { value, classification } }]；invalid為 [{ unit, date, code, n }](code為'invalidRow'、'duplicateDate'(該日之列皆不採)或'unlocatedRow'；前二者為不採之日、n為1，後者unit與date為null、n為列數)；fd(含資料名稱之路徑)與haltedKeys(主機)為結構欄位，勿整份印入紀錄。name、opt之無效者於任何連網、建夾、寫檔前reject
     * @example
     *
     * import WDwdataFng from 'w-dwdata-fng'
     *
     * let r = await WDwdataFng().saveFng('alternative', { fdData: './data' })
     * console.log(r.status, r.added.reduce((a, v) => a + v.n, 0))
     * // => 'saved' 3223(首次; 之後為'upToDate'或'saved')
     *
     */
    let saveFng = async (name, opt = {}) => {
        let s = readSave('saveFng', name, opt, false)
        return saveCore(s, null)
    }

    /**
     * 讀取已存之恐慌與貪婪指數(saveFng之資料夾之各月)，不連網、不寫檔。各月之單位檔逐一核對(表頭之來源、月、大小、SHA-256與本體之逐列檢核)，任一不合格(含只有本體而無表頭之月，不靜默少列)即reject 'invalid data file: must be a complete file written by the save function (save again to fetch it), report[fng] unit[<月>]'(處置：再存檔即補回；來源已無該月之列者見saveFng之不合格檔之處置；訊息不含路徑)。
     *
     * @async
     * @function readFng
     * @param {String} fdData - 儲存的根資料夾路徑(同saveFng之opt.fdData)；非空字串且不含NUL，無效即reject
     * @param {String} name - 資料名稱分類(同saveFng)；無效即reject
     * @param {Object} [opt={}] - 可選設定參數(一般物件；非一般物件即reject)
     * @param {String} [opt.dayStart] - 篩選之起日'YYYY-MM-DD'(含)；給了而無效即reject
     * @param {String} [opt.dayEnd] - 篩選之迄日'YYYY-MM-DD'(含)；給了而無效或早於opt.dayStart即reject
     * @returns {Promise} resolve回傳各列之陣列(依日期遞增；同downloadFng之列)；資料夾不存在時為空陣列
     * @example
     *
     * import WDwdataFng from 'w-dwdata-fng'
     *
     * let rows = await WDwdataFng().readFng('./data', 'alternative', { dayStart: '2018-02-01', dayEnd: '2018-02-03' })
     * // => [{ date: '2018-02-01', value: 30, classification: 'Fear' }, ...]
     *
     */
    let readFng = async (fdData, name, opt = {}) => {
        let msg = chkPath(fdData, 'fdData')
        if (msg !== '') {
            throw new Error(msg)
        }
        checkName(name)
        let rd = readerOf(PKG, 'readFng', opt, KEYS_READ)
        rejectOpt(rd)
        let { dayStart, dayEnd } = readDayRange(rd)
        let adapter = makeFngAdapter(newCtx('read'))
        let r = await runRead(adapter, { root: path.resolve(fdData, name), from: dayStart, to: dayEnd, dataset: DATASET, codes: null })
        return r.rows
    }

    /**
     * 建立定時同步之任務：run()立即執行一輪saveFng並每opt.timeSyncInterval毫秒再執行一輪；上一輪未結束時略過該次(不重入)；stop()取消計時器，進行中之輪於下一個月之前停止送出請求(重試等待中亦立即結束)。
     * 建立時即檢測name與opt(同saveFng)，無效即同步拋錯(未啟動計時器)，並取opt之快照(建立後改opt不影響)。各輪之失敗只印固定詞彙與代碼(不含資料名稱、路徑與網址)。
     *
     * @function syncFng
     * @param {String} name - 資料名稱分類(同saveFng)
     * @param {Object} [opt={}] - 可選設定參數(同saveFng，另加下列)
     * @param {Integer} [opt.timeSyncInterval=3600000] - 同步間隔毫秒數(正整數，至多2147483647)；給了而無效改用預設
     * @param {Function} [opt.onTrace] - 觀察回調(凍結之事件)：'syncRun'(n)、'syncDone'(n、status、kind)、'syncSkip'(n：上一輪未結束而略過)，以及各月之'unit'事件與請求之事件；stop後不再呼叫；拋錯或reject被忽略
     * @returns {Object} 回傳 { run, stop }
     * @example
     *
     * import WDwdataFng from 'w-dwdata-fng'
     *
     * let s = WDwdataFng().syncFng('alternative', { fdData: './data' })
     * s.run()
     * //...
     * s.stop()
     *
     */
    let syncFng = (name, opt = {}) => {
        let s = readSave('syncFng', name, opt, true)
        return createSync((signal) => saveCore(s, signal), { timeSyncInterval: s.run.timeSyncInterval, label: SOURCE, timers, onTrace: s.run.onTrace })
    }

    return { downloadFng, saveFng, syncFng, readFng }
}


export { PKG, ENDPOINT, RUN_DEFAULTS, SYNC_INTERVAL, NO_REFETCH, createFng }
