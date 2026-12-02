import assert from 'assert'
import fs from 'fs'
import path from 'path'
import WDwdataFng from '../../src/WDwdataFng.mjs'


//liveNetwork, 連網之手動核對(不在npm test內): node test/tools/liveNetwork.mjs [--only N4]
//對alternative.me至多4個請求(下載全史1、區間下載1、存檔2), 不重試(retryTimes 0), 任兩次送出至少相隔5秒(timeRequestGap 5000; 行程內之節制); 以觀察回調計數送出之請求, 超過上限即中止
//以固定之歷史日期斷言(來源修訂歷史資料時須更新斷言); N5之斷言隨今日前移; 全部通過離開碼0
//存檔之暫存夾在test/_tmp/liveNetwork/(結束即刪)


let LIMIT = 4
let sent = 0
let onTrace = (e) => {
    if (e.type === 'attempt') {
        sent++
    }
}
let o = { retryTimes: 0, timeRequestGap: 5000, onTrace }
let wdd = WDwdataFng()
let only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null
let fd = path.resolve('test', '_tmp', 'liveNetwork')
let all = null
let getAll = async () => {
    if (all === null) {
        all = await wdd.downloadFng(null, null, o)
        assert.ok(Array.isArray(all), '全史之下載失敗')
    }
    return all
}
let band = (v) => (v <= 25 ? 'Extreme Fear' : v <= 46 ? 'Fear' : v <= 54 ? 'Neutral' : v <= 75 ? 'Greed' : 'Extreme Greed')

let cases = {
    N1: async () => {
        let rows = await getAll()
        assert.ok(rows.length >= 3223, `列數 ${rows.length}`)
        assert.deepStrictEqual(rows[0], { date: '2018-02-01', value: 30, classification: 'Fear' })
        assert.ok(rows.every((r, i) => i === 0 || r.date > rows[i - 1].date), '日期嚴格遞增')
    },
    N2: async () => {
        let rows = await getAll()
        let dates = new Set(rows.map((r) => r.date))
        for (let d of ['2018-04-14', '2018-04-15', '2018-04-16', '2024-10-26']) {
            assert.ok(!dates.has(d), `缺日 ${d}`)
        }
        let n = 0
        for (let d = Date.parse('2018-02-01T00:00:00Z'); d <= Date.parse(`${rows[rows.length - 1].date}T00:00:00Z`); d += 86400000) {
            n += dates.has(new Date(d).toISOString().slice(0, 10)) ? 0 : 1
        }
        assert.strictEqual(n, 4, `首末日之間缺日數 ${n}`)
    },
    N3: async () => {
        let rows = await getAll()
        assert.ok(rows.every((r) => r.classification === band(r.value)), '分類與值之區間(5 ~ 25、26 ~ 46、47 ~ 54、55 ~ 75、76以上)一致')
        assert.ok(rows.every((r) => Number.isInteger(r.value) && r.value >= 0 && r.value <= 100))
    },
    N4: async () => {
        let rows = await wdd.downloadFng('2018-04-12', '2018-04-18', o) //另一個請求: 經套件之區間篩選
        assert.deepStrictEqual(rows.map((r) => r.date), ['2018-04-12', '2018-04-13', '2018-04-17', '2018-04-18'])
    },
    N5: async () => {
        let rows = await getAll()
        let today = new Date().toISOString().slice(0, 10)
        let yest = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
        let last = rows[rows.length - 1].date
        assert.ok(last === today || last === yest, `最新日 ${last}(UTC今日 ${today})`)
    },
    N6: async () => {
        fs.rmSync(fd, { recursive: true, force: true })
        try {
            let r1 = await wdd.saveFng('live', { ...o, fdData: fd })
            assert.strictEqual(r1.status, 'saved', `首次存檔 ${r1.status}`)
            assert.ok(r1.nSaved >= 107, `月數 ${r1.nSaved}`)
            let saved = await wdd.readFng(fd, 'live')
            let rows = await getAll()
            let n = Math.min(saved.length, rows.length)
            assert.ok(n >= 3223, `存讀之列數 ${saved.length}`)
            assert.deepStrictEqual(saved.slice(0, rows.length - 1), rows.slice(0, rows.length - 1), '讀回與下載逐值相同(末日可能已更新, 不比)')
            let r2 = await wdd.saveFng('live', { ...o, fdData: fd })
            assert.ok(r2.status === 'upToDate' || r2.status === 'saved', `再存檔 ${r2.status}`)
            assert.deepStrictEqual([r2.failed, r2.revised, r2.invalid], [[], [], []])
        }
        finally {
            fs.rmSync(fd, { recursive: true, force: true })
            try {
                fs.rmdirSync(path.dirname(fd)) //test/_tmp為空時一併刪除
            }
            catch (err) {
                //非空或不存在
            }
        }
    },
}

let names = only ? [only] : Object.keys(cases)
let fails = 0
for (let n of names) {
    try {
        if (sent >= LIMIT) {
            throw new Error(`skipped: ${sent} requests already sent (limit ${LIMIT})`)
        }
        await cases[n]()
        console.log(`PASS ${n}`)
    }
    catch (err) {
        fails++
        console.log(`FAIL ${n}`, err && err.message)
    }
}
console.log(`requests ${sent}`)
console.log(fails === 0 ? 'ALL PASS' : `${fails} FAIL`)
process.exitCode = fails === 0 ? 0 : 1
