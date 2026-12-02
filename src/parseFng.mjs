import isPlainObj from 'wsemi/src/isPlainObj.mjs'


//恐慌與貪婪指數之回應之分類、定位(分月)與逐列嚴格檢核(內部使用; 來源之語意之單一擁有者)
//回應(2026-12-02實測): { name: 'Fear and Greed Index', data: [{ value, value_classification, timestamp, time_until_update? }, ...], metadata: { error } }; data由新到舊, 各值皆為字串; timestamp為UTC日之00:00之unix秒; 只有最新一列有time_until_update(本套件不取)


//NAME, 回應之頂層name(實測值; 不符即非本來源之回應, G8)
let NAME = 'Fear and Greed Index'


//FIRST_DAY, 來源已知之最早日(2026-12-02實測全史之首列); 全史之回應須涵蓋之, 否則視為不完整(H1)
let FIRST_DAY = '2018-02-01'


//MAX_BODY, 回應本體之上限位元組數(實測全史約300 KB; 逾此者不合格且不重試)
let MAX_BODY = 16 * 1024 * 1024


//reValue, 值: 0至100之整數字串(不收前導零、小數、指數、正負號)
let reValue = /^(?:0|[1-9]\d?|100)$/


//reClass, 分類: 英文字母之字(以單一空白分隔), 至多32字元(Extreme Fear、Fear、Neutral、Greed、Extreme Greed)
let reClass = /^[A-Za-z]+(?: [A-Za-z]+)*$/
let CLASS_MAX = 32


//reTs, 時刻(unix秒): 整數字串(不收前導零, 使同一日只有一種寫法); TS_MAX為9999-12-31之00:00(UTC)
let reTs = /^(?:0|[1-9]\d*)$/
let TS_MAX = 253402214400


//isValue, isClass, 值與分類之判定(回應與已存之本體同一判定)
let isValue = (v) => typeof v === 'string' && reValue.test(v)
let isClass = (v) => typeof v === 'string' && v.length <= CLASS_MAX && reClass.test(v)


//dayOfRaw, 列之UTC日(可定位者): 列須為一般物件且timestamp為不超過TS_MAX之整數字串; 不可定位回傳null(非UTC 00:00之時刻仍可定位, 於逐列檢核時不合格)
let dayOfRaw = (x) => {
    if (!isPlainObj(x) || typeof x.timestamp !== 'string' || !reTs.test(x.timestamp)) {
        return null
    }
    let ts = Number(x.timestamp)
    if (ts > TS_MAX) {
        return null
    }
    return new Date(Math.floor(ts / 86400) * 86400000).toISOString().slice(0, 10)
}


/**
 * 依可定位之列分UTC月(內部使用)：data之各列以dayOfRaw定其UTC日，依'YYYY-MM'分組(各組保留來源之原列)；不可定位之列(非一般物件、timestamp非整數字串或超過9999-12-31)計入unlocated。first為可定位之最早日(無則null)。
 *
 * @function locateRows
 * @param {Array} data - 回應之data
 * @returns {Object} 回傳 { months(Map: 'YYYY-MM' → 原列之陣列), unlocated(不可定位之列數), first }
 */
let locateRows = (data) => {
    let months = new Map()
    let unlocated = 0
    let first = null
    for (let x of data) {
        let d = dayOfRaw(x)
        if (d === null) {
            unlocated++
            continue
        }
        let k = d.slice(0, 7)
        if (!months.has(k)) {
            months.set(k, [])
        }
        months.get(k).push(x)
        if (first === null || d < first) {
            first = d
        }
    }
    return { months, unlocated, first }
}


/**
 * 全史之回應之分類(內部使用；交底層請求端之classify)：本體逾16 MiB為'tooLarge'(不重試)；非JSON或結構不符(非物件、metadata非物件或無error鍵)為'invalidResponse'(code為'json'或'structure'，重試)；頂層name不為'Fear and Greed Index'為'unknownFormat'(code為'name'，不重試；非本來源之回應)；metadata.error非null為'badRequest'(code為'apiError'，來源回報之錯誤，先於data之檢查，不重試；來源之錯誤原文不外露)；data非陣列為'invalidResponse'(code為'structure')；data為空為'invalidResponse'(code為'empty'，重試；全史不應為空)；可定位之最早日不為2018-02-01者為'invalidResponse'(重試；晚於或無可定位之列為'incomplete'，不完整之回應不當成功，H1；早於者為'firstDay'，來源已知之最早日改變或回應有年代不合之列)；其餘為'ok'(result為 { data })。逐列之檢核於分月後依月為之(見splitRows)。
 *
 * @function classifyFng
 * @param {Buffer} body - 回應之本體
 * @returns {Object} 回傳 { kind, retry, code, result }
 */
let classifyFng = (body) => {
    if (body.length > MAX_BODY) {
        return { kind: 'tooLarge', code: 'maxBodyBytes' }
    }
    let j = null
    try {
        j = JSON.parse(body.toString('utf8'))
    }
    catch (err) {
        return { kind: 'invalidResponse', retry: true, code: 'json' }
    }
    if (!isPlainObj(j) || !isPlainObj(j.metadata) || !Object.prototype.hasOwnProperty.call(j.metadata, 'error')) {
        return { kind: 'invalidResponse', retry: true, code: 'structure' }
    }
    if (j.name !== NAME) {
        return { kind: 'unknownFormat', code: 'name' }
    }
    if (j.metadata.error !== null) {
        return { kind: 'badRequest', code: 'apiError' }
    }
    if (!Array.isArray(j.data)) {
        return { kind: 'invalidResponse', retry: true, code: 'structure' }
    }
    if (j.data.length === 0) {
        return { kind: 'invalidResponse', retry: true, code: 'empty' }
    }
    let lr = locateRows(j.data)
    if (lr.first === null || lr.first > FIRST_DAY) {
        return { kind: 'invalidResponse', retry: true, code: 'incomplete' }
    }
    if (lr.first < FIRST_DAY) {
        return { kind: 'invalidResponse', retry: true, code: 'firstDay' }
    }
    return { kind: 'ok', result: { data: j.data } }
}


/**
 * 一月之原列之逐列嚴格檢核(內部使用；回應之分月與已存之本體同一判定)：各列須為一般物件，value為0至100之整數字串、value_classification為英文字母之字(至多32字元)、timestamp為UTC 00:00之unix秒(整數字串，至多9999-12-31)且其UTC日屬key之月；同一日出現兩列以上為'duplicateDate'(先依日計數，不猜哪一列為準)，其餘不合格為'invalidRow'。合格者回傳依日期遞增之列 { date, value, classification } 與對應之原列(同序)。
 *
 * @function checkRows
 * @param {Array} raws - 原列
 * @param {String} key - 月'YYYY-MM'
 * @returns {Object} 回傳 { ok: true, rows, raw } 或 { ok: false, code }
 */
let checkRows = (raws, key) => {
    let byDay = new Map()
    for (let x of raws) {
        let d = dayOfRaw(x)
        if (d === null || d.slice(0, 7) !== key) {
            return { ok: false, code: 'invalidRow' }
        }
        byDay.set(d, (byDay.get(d) || 0) + 1)
    }
    for (let n of byDay.values()) {
        if (n > 1) {
            return { ok: false, code: 'duplicateDate' }
        }
    }
    let ps = []
    for (let x of raws) {
        if (!isValue(x.value) || !isClass(x.value_classification) || Number(x.timestamp) % 86400 !== 0) {
            return { ok: false, code: 'invalidRow' }
        }
        ps.push({ date: dayOfRaw(x), raw: { value: x.value, value_classification: x.value_classification, timestamp: x.timestamp } })
    }
    ps.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    return {
        ok: true,
        rows: ps.map((p) => ({ date: p.date, value: Number(p.raw.value), classification: p.raw.value_classification })),
        raw: ps.map((p) => p.raw),
    }
}


/**
 * 回應之一月之原列之逐日分流(內部使用；存檔與下載用之；已存之本體則以checkRows全有全無)：先依日計數，同一日出現兩列以上者該日之全部列皆不採('duplicateDate'；不猜哪一列為準，一列合格一列不合格亦然)；其餘各列以checkRows之同一判定逐列檢核，不合格者不採('invalidRow'；時刻非UTC 00:00者亦是)。只排除不合格之日，其餘照採(G3)。
 *
 * @function splitRows
 * @param {Array} raws - 回應中屬key之月之原列(locateRows之分組)
 * @param {String} key - 月'YYYY-MM'
 * @returns {Object} 回傳 { rows(合格之列，依日期遞增), raw(對應之原列), bad([{ date, code }]，依日期遞增；date於無法定位時為null) }
 */
let splitRows = (raws, key) => {
    let groups = new Map()
    let bad = []
    for (let x of raws) {
        let d = dayOfRaw(x)
        if (d === null) {
            bad.push({ date: null, code: 'invalidRow' }) //不可定位(locateRows之分組不會有; 防禦)
            continue
        }
        if (!groups.has(d)) {
            groups.set(d, [])
        }
        groups.get(d).push(x)
    }
    let good = []
    for (let [d, xs] of groups) {
        let c = checkRows(xs, key) //同日兩列以上者checkRows先計數而為duplicateDate(不驗值)
        if (!c.ok) {
            bad.push({ date: d, code: c.code })
            continue
        }
        good.push(c.raw[0])
    }
    let c = checkRows(good, key)
    bad.sort((a, b) => (String(a.date) < String(b.date) ? -1 : String(a.date) > String(b.date) ? 1 : 0))
    return { rows: c.rows, raw: c.raw, bad }
}


/**
 * 一月之本體(內部使用)：原列只取value、value_classification、timestamp三欄，依timestamp遞增之JSON(UTF-8)；同內容同位元組(底層據以判斷是否重寫)。
 *
 * @function serRaws
 * @param {Array} raws - 已檢核之原列
 * @returns {Buffer} 回傳本體
 */
let serRaws = (raws) => {
    let rs = raws.map((x) => ({ value: x.value, value_classification: x.value_classification, timestamp: x.timestamp }))
    rs.sort((a, b) => Number(a.timestamp) - Number(b.timestamp))
    return Buffer.from(JSON.stringify(rs), 'utf8')
}


/**
 * 已存之一月之本體之解析(內部使用)：須為JSON陣列、至少一列、各列恰為value、value_classification、timestamp三個字串欄且過checkRows；不合回傳null。
 *
 * @function parseUnitBody
 * @param {Buffer} body - 本體
 * @param {String} key - 月'YYYY-MM'
 * @returns {Object|null} 回傳 { rows, raw } 或null
 */
let parseUnitBody = (body, key) => {
    let j = null
    try {
        j = JSON.parse(body.toString('utf8'))
    }
    catch (err) {
        return null
    }
    if (!Array.isArray(j) || j.length < 1) {
        return null
    }
    for (let x of j) {
        if (!isPlainObj(x) || Object.keys(x).length !== 3) {
            return null
        }
    }
    let c = checkRows(j, key)
    return c.ok ? { rows: c.rows, raw: c.raw } : null
}


export { NAME, FIRST_DAY, MAX_BODY, TS_MAX, CLASS_MAX, isValue, isClass, dayOfRaw, locateRows, classifyFng, checkRows, splitRows, serRaws, parseUnitBody }
