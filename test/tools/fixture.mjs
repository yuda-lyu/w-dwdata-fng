import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { realTimers } from 'w-dwdata-source/src/WDwdataSource.mjs'


//測試夾具與模擬來源之共用工具(不帶.test.中綴, 不被runner當成測試檔)
//實查之回應(2026-12-02)置於test/fixtures/: fng_latest3_20261202.json為limit=3之回應原樣; fng_excerpt.json為全史回應之節錄(取原列、不改值; 含最早之5日與兩處缺日之前後與最新4日)
//模擬來源依日期區間逐日產生各列: 值由日期與版本(ver)決定(看值即知其日之雜湊), 分類依實查之區間; 用於存檔、補回、修訂之測試


let fx = (name) => fs.readFileSync(path.join(import.meta.dirname, '..', 'fixtures', name), 'utf8')
let fxJson = (name) => JSON.parse(fx(name))

let DAY_MS = 86400000
let toMs = (d) => Date.parse(`${d}T00:00:00Z`)
let addDays = (d, n) => new Date(toMs(d) + n * DAY_MS).toISOString().slice(0, 10)

//GAPS, 實查之缺日(來源無該日之值)
let GAPS = ['2018-04-14', '2018-04-15', '2018-04-16', '2024-10-26']

//classOf, 值之分類(依實查之全史: 5 ~ 25極度恐懼、26 ~ 46恐懼、47 ~ 54中立、55 ~ 75貪婪、76以上極度貪婪)
let classOf = (v) => (v <= 25 ? 'Extreme Fear' : v <= 46 ? 'Fear' : v <= 54 ? 'Neutral' : v <= 75 ? 'Greed' : 'Extreme Greed')

//valueOf, 某日於某版本之值(0 ~ 100之整數; 決定性; 相鄰之日幾乎皆不同)
let valueOf = (date, ver = 0) => {
    let h = 7
    for (let c of date) {
        h = (h * 31 + c.charCodeAt(0)) % 1009
    }
    return (h + ver * 13) % 101
}

//days, [from, to]之各日(含兩端), skip為略過之日
let days = (from, to, skip = []) => {
    let rs = []
    for (let d = from; d <= to; d = addDays(d, 1)) {
        if (!skip.includes(d)) {
            rs.push(d)
        }
    }
    return rs
}

//expectRows, 模擬來源於[from, to]之各列(依日期遞增); over為各日之覆寫值({ 日: 值 })
let expectRows = (from, to, ver = 0, skip = [], over = {}) => days(from, to, skip).map((date) => {
    let v = over[date] !== undefined ? over[date] : valueOf(date, ver)
    return { date, value: v, classification: classOf(v) }
})

//rawOf, 列轉為來源之原列(各值為字串)
let rawOf = (r) => ({ value: String(r.value), value_classification: r.classification, timestamp: String(toMs(r.date) / 1000) })

//fullBody, 模擬來源之回應(由新到舊, 各值為字串, 最新一列有time_until_update)
let fullBody = (from, to, ver = 0, skip = [], over = {}) => {
    let data = expectRows(from, to, ver, skip, over).reverse().map(rawOf)
    if (data.length > 0) {
        data[0].time_until_update = '37585'
    }
    return { name: 'Fear and Greed Index', data, metadata: { error: null } }
}

//jsonItem, 假伺服器之回應項(HTTP 200, JSON)
let jsonItem = (obj) => ({ status: 200, headers: { 'content-type': 'application/json' }, body: typeof obj === 'string' ? obj : JSON.stringify(obj) })

//errItem, 來源於metadata.error回報錯誤之回應項(HTTP 200, data為空陣列; 同實查之limit=-1)
let errItem = (msg = 'invalid \'limit\' qualifier') => jsonItem({ name: 'Fear and Greed Index', data: [], metadata: { error: msg } })

//fixedTimers, 牆鐘固定於nowIso(決定「UTC今日」與當前之月)、其餘為真時鐘(重試與節制以timeRetry、timeRequestGap為0不等待); 每次建立新物件, 節制之狀態依時基分開
let fixedTimers = (nowIso) => {
    let t = Date.parse(nowIso)
    return {
        now: () => t,
        mono: realTimers.mono,
        sleep: realTimers.sleep,
        timeout: realTimers.timeout,
        cancel: realTimers.cancel,
    }
}

//unitPaths, 單位檔之路徑(<fdData>/<name>/alternativeme/fng/<YYYY>/<YYYY-MM>.body.gz與.head.json)
let unitPaths = (fdData, name, month) => {
    let d = path.join(fdData, name, 'alternativeme', 'fng', month.slice(0, 4))
    return { body: path.join(d, `${month}.body.gz`), head: path.join(d, `${month}.head.json`) }
}

//readUnitBody, 讀單位之本體(解壓後之JSON)
let readUnitBody = (fdData, name, month) => JSON.parse(zlib.gunzipSync(fs.readFileSync(unitPaths(fdData, name, month).body)).toString('utf8'))

//readUnitHead, 讀單位之表頭
let readUnitHead = (fdData, name, month) => JSON.parse(fs.readFileSync(unitPaths(fdData, name, month).head, 'utf8'))

//listUnitFiles, 資料夾內之單位檔(相對路徑, 排序)
let listUnitFiles = (fdData, name) => {
    let base = path.join(fdData, name, 'alternativeme', 'fng')
    if (!fs.existsSync(base)) {
        return []
    }
    let r = []
    for (let y of fs.readdirSync(base)) {
        for (let f of fs.readdirSync(path.join(base, y))) {
            r.push(`${y}/${f}`)
        }
    }
    return r.sort()
}

//sumN, added、changed等[{ n }]之和
let sumN = (arr) => arr.reduce((a, v) => a + v.n, 0)

//captureLog, 收集console.log之輸出(fn執行期間)
let captureLog = async (fn) => {
    let logs = []
    let orig = console.log
    console.log = (...a) => {
        logs.push(a.map((v) => String(v)).join(' '))
    }
    try {
        let r = await fn()
        return { r, logs }
    }
    finally {
        console.log = orig
    }
}


export { fx, fxJson, toMs, addDays, GAPS, classOf, valueOf, days, expectRows, rawOf, fullBody, jsonItem, errItem, fixedTimers, unitPaths, readUnitBody, readUnitHead, listUnitFiles, sumN, captureLog }
