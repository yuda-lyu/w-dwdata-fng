import assert from 'assert'
import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import crypto from 'crypto'
import { createFakeServer } from 'w-dwdata-source/test/tools/fakeServer.mjs'
import * as netGuard from 'w-dwdata-source/test/tools/netGuard.mjs'
import { resetGates } from 'w-dwdata-source/test/tools/resetGates.mjs'
import { createFakeTimers, traceAdvance, waitUntil } from 'w-dwdata-source/test/tools/fakeTimers.mjs'
import { stopAtSyncDone } from 'w-dwdata-source/test/tools/syncStop.mjs'
import WDwdataFng from '../src/WDwdataFng.mjs'
import { createFng } from '../src/fng.mjs'
import { GAPS, classOf, valueOf, days, expectRows, rawOf, fullBody, jsonItem, errItem, fixedTimers, unitPaths, readUnitBody, readUnitHead, listUnitFiles, sumN, captureLog } from './tools/fixture.mjs'


//規格: sgud/rule/rulebook.md 之 FNG-API、FNG-REQ、FNG-UNIT、FNG-SAVE-1~6、FNG-DL、FNG-READ、FNG-SYNC、FNG-OPT、FNG-LOG
//只連本機假伺服器(netGuard擋非本機, after斷言0次); 牆鐘固定於NOW(UTC今日為TODAY, 當前之月為2026-11), 重試與節制之間隔為0(真計時器不等待)


let NOW = '2026-11-15T12:00:00Z'
let TODAY = '2026-11-15'
let FIRST = '2018-02-01'
let FD = path.resolve('test', '_tmp', 'api-fng')
let NAME = 'x'
let ALL = () => expectRows(FIRST, TODAY, 0, GAPS)


describe('api-fng', function() {

    let srv = null
    let st = { respond: null, headers: [] }

    let mk = (nowIso = NOW) => createFng({ timers: fixedTimers(nowIso) })
    let ep = () => `${srv.base}fng/`
    let opt = (o = {}) => ({ endpoint: ep(), fdData: FD, timeRequestGap: 0, timeRetry: 0, retryTimes: 2, ...o })
    let full = (o = {}) => jsonItem(fullBody(FIRST, o.to || TODAY, o.ver || 0, o.skip || GAPS, o.over || {}))
    let quiet = async (fn) => (await captureLog(fn)).r

    before(async function() {
        netGuard.install()
        srv = await createFakeServer((rq) => {
            if (rq.path !== '/fng/') {
                return { status: 404, body: 'no' }
            }
            st.headers.push(rq.headers)
            return st.respond(rq)
        })
    })

    after(async function() {
        await srv.close()
        let v = netGuard.uninstall()
        fs.rmSync(FD, { recursive: true, force: true })
        try {
            fs.rmdirSync(path.dirname(FD)) //test/_tmp為空時一併刪除(非空即保留: 他檔仍在用)
        }
        catch (err) {
            //非空或不存在
        }
        assert.deepStrictEqual(v, [], '對外之連線須為0次')
    })

    beforeEach(function() {
        resetGates()
        fs.rmSync(FD, { recursive: true, force: true })
        srv.reqs.length = 0
        st.headers = []
        st.respond = () => full()
    })

    afterEach(function() {
        srv.releaseAll()
    })

    describe('入口與請求(FNG-API、FNG-REQ)', function() {

        it('A1 WDwdataFng回傳恰為downloadFng、saveFng、syncFng、readFng四個函數', function() {
            let w = WDwdataFng()
            assert.deepStrictEqual(Object.keys(w), ['downloadFng', 'saveFng', 'syncFng', 'readFng'])
            assert.ok(Object.values(w).every((f) => typeof f === 'function'))
        })

        it('A2 請求之形狀: GET <endpoint>?limit=0&format=json, Accept為application/json, 不自設User-Agent(不偽裝瀏覽器; 只有內建fetch之預設), opt.userAgent給了才送; 一次下載只1個請求', async function() {
            let rows = await mk().downloadFng('2018-02-01', '2018-02-03', opt())
            assert.strictEqual(rows.length, 3)
            assert.deepStrictEqual(srv.reqs, [{ method: 'GET', path: '/fng/', query: '?limit=0&format=json' }])
            assert.strictEqual(st.headers[0].accept, 'application/json')
            assert.ok(st.headers[0]['user-agent'] === undefined || st.headers[0]['user-agent'] === 'node', String(st.headers[0]['user-agent']))
            await mk().downloadFng(TODAY, TODAY, opt({ userAgent: 'w-dwdata-fng-test' }))
            assert.strictEqual(st.headers[1]['user-agent'], 'w-dwdata-fng-test')
        })

        it('A4 節制之預設(timeRequestGap 2000; 同一主機自送出起算)與停抓之冷卻跨呼叫共用(同一注入之時鐘): 相鄰兩次下載之第二次先等待恰2000毫秒; 停抓之後之下一次呼叫不送請求, 冷卻(10分鐘)過後才送', async function() {
            let clock = createFakeTimers({ now: Date.parse(NOW) }) //虛擬時刻: 只在advance時前進(不真等)
            let evs = []
            let at = []
            let adv = traceAdvance(clock, evs) //遇wait事件即推進至該等待之到期時刻
            let onTrace = (e) => {
                if (e.type === 'attempt') {
                    at.push(clock.mono())
                }
                adv(e)
            }
            let f = createFng({ timers: clock })
            let o = { endpoint: ep(), onTrace }
            assert.strictEqual((await f.downloadFng(TODAY, TODAY, o)).length, 1)
            assert.strictEqual((await f.downloadFng(TODAY, TODAY, o)).length, 1)
            assert.deepStrictEqual(evs.filter((e) => e.type === 'wait').map((e) => [e.reason, e.ms]), [['gap', 2000]])
            assert.deepStrictEqual(at, [0, 2000], '兩次送出之虛擬時刻相隔恰2000毫秒')
            assert.strictEqual(srv.reqs.length, 2)
            //停抓之冷卻: 不完整之回應用盡重試即停抓該主機; 同一時鐘之下一次呼叫不送請求
            st.respond = () => jsonItem(fullBody('2026-11-13', TODAY))
            assert.strictEqual(await quiet(() => f.downloadFng(TODAY, TODAY, { ...o, retryTimes: 0 })), undefined)
            assert.strictEqual(srv.reqs.length, 3)
            st.respond = () => full()
            let blocked = async (o2) => {
                let b = await captureLog(() => f.downloadFng(TODAY, TODAY, o2))
                assert.strictEqual(b.r, undefined)
                assert.ok(b.logs.some((s) => s.includes('kind[notRequested]')), b.logs.join('|'))
                assert.strictEqual(srv.reqs.length, 3, '冷卻中不送請求')
            }
            await blocked(o)
            clock.advance(599999) //到期前1毫秒; timeRetryMax 0: 剩餘之冷卻一律不等
            await blocked({ ...o, timeRetryMax: 0 })
            clock.advance(1)
            assert.strictEqual((await f.downloadFng(TODAY, TODAY, { ...o, timeRetryMax: 0 })).length, 1)
            assert.strictEqual(srv.reqs.length, 4)
        })

        it('A3 轉址不跟隨(H2): 302至他處之回應為不合格(重試後失敗), 轉址之目標一次都未被請求', async function() {
            st.respond = () => ({ status: 302, headers: { location: `${srv.base}other/` }, body: '' })
            let r = await quiet(() => mk().downloadFng(null, null, opt()))
            assert.strictEqual(r, undefined)
            assert.ok(srv.reqs.every((q) => q.path === '/fng/'), '未請求轉址之目標')
            assert.strictEqual(srv.reqs.length, 3)
        })

    })

    describe('下載(FNG-DL)', function() {

        it('D1 區間內之各列(依日期遞增, 起迄皆含): 缺日不補(2018-04-14~16)', async function() {
            let rows = await mk().downloadFng('2018-04-12', '2018-04-18', opt())
            assert.deepStrictEqual(rows, expectRows('2018-04-12', '2018-04-18', 0, GAPS))
            assert.deepStrictEqual(rows.map((r) => r.date), ['2018-04-12', '2018-04-13', '2018-04-17', '2018-04-18'])
        })

        it('D2 起迄undefined或null為不設界: 全史(2018-02-01至UTC今日), 與模擬來源逐值相同', async function() {
            let f = mk()
            assert.deepStrictEqual(await f.downloadFng(null, null, opt()), ALL())
            assert.deepStrictEqual(await f.downloadFng(undefined, undefined, opt()), ALL())
            assert.deepStrictEqual(await f.downloadFng(undefined, '2018-02-02', opt()), expectRows(FIRST, '2018-02-02'))
        })

        it('D3 區間在來源之前或今日之後為空陣列(不連網); 迄日超過今日裁至今日', async function() {
            let f = mk()
            assert.deepStrictEqual(await f.downloadFng('2010-01-01', '2018-01-31', opt()), [])
            assert.deepStrictEqual(await f.downloadFng('2026-11-16', null, opt()), [])
            assert.strictEqual(srv.reqs.length, 0)
            assert.deepStrictEqual(await f.downloadFng('2026-11-14', '2030-01-01', opt()), expectRows('2026-11-14', TODAY))
        })

        it('D4 失敗回傳undefined(不回傳部分): apiError與name不符與400不重試(1請求), 空全史與5xx重試(retryTimes+1請求)', async function() {
            let cases = [
                [() => errItem(), 1],
                [() => jsonItem({ name: 'Other Index', data: [rawOf({ date: FIRST, value: 30, classification: 'Fear' })], metadata: { error: null } }), 1],
                [() => ({ status: 400, body: 'bad' }), 1],
                [() => jsonItem({ name: 'Fear and Greed Index', data: [], metadata: { error: null } }), 3],
                [() => ({ status: 500, body: 'err' }), 3],
            ]
            for (let [i, [fn, n]] of cases.entries()) {
                resetGates()
                srv.reqs.length = 0
                st.respond = fn
                let r = await quiet(() => mk().downloadFng(null, null, opt()))
                assert.strictEqual(r, undefined, `case ${i}`)
                assert.strictEqual(srv.reqs.length, n, `case ${i} 請求數`)
            }
        })

        it('D5 不完整之回應(H1; 只有最新數列)重試後回傳undefined, 不回傳部分', async function() {
            st.respond = () => jsonItem(fullBody('2026-11-13', TODAY))
            let r = await quiet(() => mk().downloadFng('2026-11-13', TODAY, opt()))
            assert.strictEqual(r, undefined)
            assert.strictEqual(srv.reqs.length, 3)
        })

        it('D6 某日之列不合格: 區間含該日者undefined(不回傳部分); 區間不含該日者照常回傳(同月之他日亦然; G3類)', async function() {
            let j = fullBody(FIRST, TODAY, 0, GAPS)
            j.data.find((x) => x.timestamp === String(Date.parse('2026-07-15T00:00:00Z') / 1000)).value = ''
            st.respond = () => jsonItem(j)
            let f = mk()
            let b = await captureLog(() => f.downloadFng('2026-07-10', '2026-07-20', opt()))
            assert.strictEqual(b.r, undefined)
            assert.ok(b.logs.some((s) => s.includes('can not get alternativeme report[fng]') && s.includes('kind[invalid]')), b.logs.join('|')) //逐列不合之下載失敗, 紀錄之kind與存檔之分類一致
            assert.strictEqual(await quiet(() => f.downloadFng('2026-07-15', '2026-07-15', opt())), undefined)
            assert.deepStrictEqual(await f.downloadFng('2026-07-16', '2026-07-31', opt()), expectRows('2026-07-16', '2026-07-31'))
            assert.deepStrictEqual(await f.downloadFng('2026-08-01', TODAY, opt()), expectRows('2026-08-01', TODAY))
        })

        it('D7 有時刻無法解析之列: 無法確定是否在區間內, 回傳undefined', async function() {
            let j = fullBody(FIRST, TODAY, 0, GAPS)
            j.data.push({ value: '30', value_classification: 'Fear', timestamp: 'x' })
            st.respond = () => jsonItem(j)
            assert.strictEqual(await quiet(() => mk().downloadFng('2026-11-01', TODAY, opt())), undefined)
        })

    })

    describe('存檔與補回(FNG-SAVE)', function() {

        it('S1 首次存檔: 各UTC月一個單位(2018-02 ~ 2026-11), 1個請求; 本體為該月之來源原列(三欄、依日期遞增); 表頭記端點(G15); readFng與模擬來源逐值相同', async function() {
            let r = await mk().saveFng(NAME, opt())
            assert.strictEqual(r.status, 'saved')
            assert.strictEqual(r.nSaved, 106)
            assert.strictEqual(sumN(r.added), ALL().length)
            assert.deepStrictEqual([r.failed, r.revised, r.invalid, r.notInResponse], [[], [], [], []])
            assert.strictEqual(srv.reqs.length, 1)
            assert.strictEqual(r.fd, path.resolve(FD, NAME))
            let files = listUnitFiles(FD, NAME)
            assert.strictEqual(files.length, 212)
            assert.ok(files.includes('2018/2018-02.body.gz') && files.includes('2026/2026-11.head.json'))
            assert.deepStrictEqual(readUnitBody(FD, NAME, '2018-04'), expectRows('2018-04-01', '2018-04-30', 0, GAPS).map(rawOf))
            let h = readUnitHead(FD, NAME, '2026-11')
            assert.strictEqual(h.endpoint, ep())
            assert.strictEqual(h.unit, '2026-11')
            assert.deepStrictEqual(await mk().readFng(FD, NAME), ALL())
        })

        it('S2 再存檔而來源未變: upToDate, 只1個請求, 全部之月皆逐日核對(nUnchanged為106)而不重寫', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let b0 = fs.readFileSync(unitPaths(FD, NAME, '2022-06').body)
            srv.reqs.length = 0
            let r = await f.saveFng(NAME, opt())
            assert.strictEqual(r.status, 'upToDate')
            assert.strictEqual(r.nUnchanged, 106)
            assert.strictEqual(r.nSaved, 0)
            assert.strictEqual(srv.reqs.length, 1)
            assert.ok(fs.readFileSync(unitPaths(FD, NAME, '2022-06').body).equals(b0))
        })

        it('S3 次日再存: 新日補上(added 1), 跨月時新月成為新單位', async function() {
            await mk().saveFng(NAME, opt())
            st.respond = () => full({ to: '2026-11-16' })
            let r = await mk('2026-11-16T03:00:00Z').saveFng(NAME, opt())
            assert.strictEqual(r.status, 'saved')
            assert.deepStrictEqual(r.added.map((v) => [v.unit, v.n]), [['2026-11', 1]])
            st.respond = () => full({ to: '2026-12-01' })
            let r2 = await mk('2026-12-01T03:00:00Z').saveFng(NAME, opt())
            assert.deepStrictEqual(r2.added.map((v) => [v.unit, v.n]), [['2026-11', 14], ['2026-12', 1]])
            assert.deepStrictEqual(await mk().readFng(FD, NAME), expectRows(FIRST, '2026-12-01', 0, GAPS))
        })

        it('S4 G1: 中間之月之兩檔被刪除, 下次存檔即補回(只該月寫入), readFng恢復完整', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let p = unitPaths(FD, NAME, '2022-06')
            fs.rmSync(p.body)
            fs.rmSync(p.head)
            let r = await f.saveFng(NAME, opt())
            assert.strictEqual(r.status, 'saved')
            assert.deepStrictEqual(r.added.map((v) => [v.unit, v.n]), [['2022-06', 30]])
            assert.strictEqual(r.nSaved, 1)
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S5 G1: 中間之月之本體損毀時readFng拒絕(訊息指出月、不含路徑), 照訊息再存檔即補回(訊息所附之處置屬實)', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            fs.writeFileSync(unitPaths(FD, NAME, '2022-06').body, Buffer.from('not gzip'))
            let err = null
            try {
                await f.readFng(FD, NAME)
            }
            catch (e) {
                err = e
            }
            assert.ok(err instanceof Error)
            assert.strictEqual(err.message, 'invalid data file: must be a complete file written by the save function (save again to fetch it), report[fng] unit[2022-06]')
            assert.ok(!err.message.includes(FD))
            let r = await f.saveFng(NAME, opt())
            assert.strictEqual(r.status, 'saved')
            assert.deepStrictEqual(r.added.map((v) => [v.unit, v.n]), [['2022-06', 30]])
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S6 G1: 只剩本體(表頭被刪)或表頭之雜湊不符者亦重取並補回', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            fs.rmSync(unitPaths(FD, NAME, '2019-03').head)
            let h = readUnitHead(FD, NAME, '2020-01')
            h.sha256 = '0'.repeat(64)
            fs.writeFileSync(unitPaths(FD, NAME, '2020-01').head, JSON.stringify(h))
            let r = await f.saveFng(NAME, opt())
            assert.strictEqual(r.status, 'saved')
            assert.deepStrictEqual(r.failed, [])
            assert.strictEqual(readUnitHead(FD, NAME, '2020-01').sha256 === '0'.repeat(64), false)
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S7 G2類: 來源暫缺整月(2026-08)與數日(2026-09-05~07)時, 整月記為missing、該月之缺日不補值; 來源補齊後再存檔即補上(整月與數日)', async function() {
            let lack = [...GAPS, ...days('2026-08-01', '2026-08-31'), '2026-09-05', '2026-09-06', '2026-09-07']
            st.respond = () => full({ skip: lack })
            let f = mk()
            let r1 = await f.saveFng(NAME, opt())
            assert.strictEqual(r1.status, 'saved')
            assert.deepStrictEqual(r1.missing, [{ dataset: 'fng', unit: '2026-08' }])
            assert.strictEqual(readUnitBody(FD, NAME, '2026-09').length, 27)
            st.respond = () => full()
            let r2 = await f.saveFng(NAME, opt())
            assert.strictEqual(r2.status, 'saved')
            assert.deepStrictEqual(r2.added.map((v) => [v.unit, v.n]), [['2026-08', 31], ['2026-09', 3]])
            assert.deepStrictEqual(r2.missing, [])
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S8 G3類: 歷史之某日之列不合格(值為空)只排除該日(已存之值保留、該月之檔不重寫), 其餘之日與新日照存; status為failed並記invalid與紀錄', async function() {
            let f = mk()
            st.respond = () => full({ to: '2026-11-10' })
            await f.saveFng(NAME, opt())
            let b0 = fs.readFileSync(unitPaths(FD, NAME, '2026-07').body)
            let j = fullBody(FIRST, TODAY, 0, GAPS)
            j.data.find((x) => x.timestamp === String(Date.parse('2026-07-15T00:00:00Z') / 1000)).value = ''
            st.respond = () => jsonItem(j)
            let { r, logs } = await captureLog(() => f.saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'failed')
            assert.deepStrictEqual(r.failed, [])
            assert.deepStrictEqual(r.invalid, [{ unit: '2026-07', date: '2026-07-15', code: 'invalidRow', n: 1 }])
            assert.deepStrictEqual(r.notInResponse.map((v) => [v.unit, v.n]), [['2026-07', 1]])
            assert.deepStrictEqual(r.added.map((v) => [v.unit, v.n]), [['2026-11', 5]])
            assert.ok(fs.readFileSync(unitPaths(FD, NAME, '2026-07').body).equals(b0), '不覆寫已存之檔')
            assert.ok(logs.some((s) => s.includes('can not take alternativeme report[fng] unit[2026-07]') && s.includes('code[invalidRow] days[1]')))
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S8b G3類於當月: 當月某日不合格時當月之其他日與其後之新日照常入庫(不因一日而整月停滯)', async function() {
            let f = mk()
            st.respond = () => full({ to: '2026-11-10' })
            await f.saveFng(NAME, opt())
            let bad = (to) => {
                let j = fullBody(FIRST, to, 0, GAPS)
                j.data.find((x) => x.timestamp === String(Date.parse('2026-11-12T00:00:00Z') / 1000)).value = ''
                return jsonItem(j)
            }
            st.respond = () => bad(TODAY)
            let r = await quiet(() => f.saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'failed')
            assert.deepStrictEqual(r.invalid.map((v) => v.date), ['2026-11-12'])
            assert.deepStrictEqual(r.added.map((v) => [v.unit, v.n]), [['2026-11', 4]])
            st.respond = () => bad('2026-11-16')
            let r2 = await quiet(() => mk('2026-11-16T03:00:00Z').saveFng(NAME, opt()))
            assert.deepStrictEqual(r2.added.map((v) => [v.unit, v.n]), [['2026-11', 1]])
            let rows = await f.readFng(FD, NAME, { dayStart: '2026-11-10' })
            assert.deepStrictEqual(rows.map((v) => v.date), ['2026-11-10', '2026-11-11', '2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16'])
        })

        it('S8c 某月之列全不合格: 該月失敗(failed、不寫), 其他月照存', async function() {
            let j = fullBody(FIRST, TODAY, 0, GAPS)
            for (let x of j.data) {
                if (new Date(Number(x.timestamp) * 1000).toISOString().slice(0, 7) === '2019-05') {
                    x.value_classification = ''
                }
            }
            st.respond = () => jsonItem(j)
            let r = await quiet(() => mk().saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'failed')
            assert.deepStrictEqual(r.failed.map((v) => [v.unit, v.kind, v.request]), [['2019-05', 'invalid', 1]], '由全史判定之不合格帶該請求之序號')
            assert.strictEqual(r.invalid.length, 31)
            assert.strictEqual(r.nSaved, 105)
            assert.ok(!fs.existsSync(unitPaths(FD, NAME, '2019-05').head))
        })

        it('S9 G3類: 同日兩列(duplicateDate)該日全不採、該月之他日照存; opt.dayStart每次皆生效(範圍外之不合格日不影響)', async function() {
            let j = fullBody(FIRST, TODAY, 0, GAPS)
            j.data.push(rawOf({ date: '2026-07-15', value: 1, classification: 'Extreme Fear' }))
            st.respond = () => jsonItem(j)
            let f = mk()
            let r = await quiet(() => f.saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'failed')
            assert.deepStrictEqual(r.invalid, [{ unit: '2026-07', date: '2026-07-15', code: 'duplicateDate', n: 1 }])
            assert.strictEqual(r.nSaved, 106)
            assert.deepStrictEqual(readUnitBody(FD, NAME, '2026-07').map((x) => x.timestamp), days('2026-07-01', '2026-07-31', ['2026-07-15']).map((d) => String(Date.parse(`${d}T00:00:00Z`) / 1000)))
            let r2 = await f.saveFng(NAME, opt({ dayStart: '2026-10-01' }))
            assert.strictEqual(r2.status, 'upToDate')
            assert.deepStrictEqual([r2.failed, r2.invalid], [[], []])
            assert.strictEqual(r2.nUnchanged, 2)
        })

        it('S10 H1: 不完整之回應(只有最新數列)重試後失敗、一個檔都不寫; 之後來源回全史即全部存入', async function() {
            st.respond = () => jsonItem(fullBody('2026-11-13', TODAY))
            let f = mk()
            let r = await quiet(() => f.saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'failed')
            assert.strictEqual(r.kind, 'invalidResponse')
            assert.deepStrictEqual([r.failed.length, new Set(r.failed.map((v) => v.request))], [106, new Set([1])], '一個全史請求之失敗: 各月帶同一request')
            assert.strictEqual(srv.reqs.length, 3)
            assert.deepStrictEqual(listUnitFiles(FD, NAME), [])
            resetGates() //不完整之回應用盡重試即停抓該主機(冷卻); 模擬冷卻已過
            st.respond = () => full()
            let r2 = await f.saveFng(NAME, opt())
            assert.strictEqual(r2.status, 'saved')
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S11 H1: 已有完整之存檔後回應截短(最早日晚於2018-02-01)不寫, 已存之各月不變', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let b0 = fs.readFileSync(unitPaths(FD, NAME, '2020-05').body)
            resetGates()
            st.respond = () => jsonItem(fullBody('2020-05-10', TODAY))
            let r = await quiet(() => f.saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'failed')
            assert.strictEqual(r.nSaved, 0)
            assert.ok(fs.readFileSync(unitPaths(FD, NAME, '2020-05').body).equals(b0))
        })

        it('S12 G13不存在: 回應未再列出已存之日時保留(不刪), 該月記入notInResponse, status為anomaly', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            st.respond = () => full({ skip: [...GAPS, ...days('2026-10-20', '2026-10-31'), '2026-11-03'] })
            let r = await f.saveFng(NAME, opt())
            assert.strictEqual(r.status, 'anomaly')
            assert.deepStrictEqual(r.notInResponse.map((v) => [v.unit, v.n]), [['2026-10', 12], ['2026-11', 1]])
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S12b 已存之月於回應中整月缺席: 已過之月與當月皆保留不刪、記入notInResponse(當月不以pending掩蓋), status為anomaly', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            st.respond = () => full({ to: '2026-10-31', skip: [...GAPS, ...days('2025-02-01', '2025-02-28')] })
            let r = await f.saveFng(NAME, opt())
            assert.strictEqual(r.status, 'anomaly')
            assert.deepStrictEqual(r.notInResponse.map((v) => [v.unit, v.n]), [['2025-02', 28], ['2026-11', 15]])
            assert.strictEqual(r.nPending, 0)
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S13 修訂: 歷史之日之值改變時保留已存之值並列於revised(status為anomaly, 記log); 本輪開始時之已存末日以新值取代(changed); 刪除該月之檔後再存即採來源之新值', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let old = valueOf('2025-03-10')
            let nv = (old + 50) % 101
            let tv = (valueOf(TODAY) + 7) % 101
            st.respond = () => full({ over: { '2025-03-10': nv, [TODAY]: tv } })
            let { r, logs } = await captureLog(() => f.saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'anomaly')
            assert.deepStrictEqual(r.revised, [{ date: '2025-03-10', old: { value: old, classification: classOf(old) }, new: { value: nv, classification: classOf(nv) } }])
            assert.deepStrictEqual(r.changed.map((v) => [v.unit, v.n]), [['2026-11', 1]])
            assert.ok(logs.some((s) => s.includes('revised alternativeme report[fng] unit[2025-03]') && s.includes('days[1]')))
            let rows = await f.readFng(FD, NAME, { dayStart: '2025-03-10', dayEnd: '2025-03-10' })
            assert.deepStrictEqual(rows, [{ date: '2025-03-10', value: old, classification: classOf(old) }])
            let last = await f.readFng(FD, NAME, { dayStart: TODAY })
            assert.deepStrictEqual(last, [{ date: TODAY, value: tv, classification: classOf(tv) }])
            let r2 = await quiet(() => f.saveFng(NAME, opt()))
            assert.strictEqual(r2.status, 'anomaly', '修訂每輪皆報')
            assert.strictEqual(r2.revised.length, 1)
            let p = unitPaths(FD, NAME, '2025-03')
            fs.rmSync(p.body)
            fs.rmSync(p.head)
            let r3 = await f.saveFng(NAME, opt())
            assert.strictEqual(r3.status, 'saved')
            assert.deepStrictEqual(await f.readFng(FD, NAME, { dayStart: '2025-03-10', dayEnd: '2025-03-10' }), [{ date: '2025-03-10', value: nv, classification: classOf(nv) }])
        })

        it('S14 末日之取代只限本輪開始時之已存末日: 已存末日之前一日之修訂仍保留舊值', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let y = '2026-11-14'
            let nv = (valueOf(y) + 3) % 101
            st.respond = () => full({ over: { [y]: nv } })
            let r = await quiet(() => f.saveFng(NAME, opt()))
            assert.deepStrictEqual(r.revised.map((v) => v.date), [y])
            assert.deepStrictEqual(r.changed, [])
        })

        it('S13b 同一輪之多日修訂(含值相同而分類改變者)皆保留已存值並逐日列於revised', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let j = fullBody(FIRST, TODAY, 0, GAPS)
            let at = (d) => j.data.find((x) => x.timestamp === String(Date.parse(`${d}T00:00:00Z`) / 1000))
            let c0 = at('2020-01-05').value_classification
            at('2020-01-05').value_classification = c0 === 'Fear' ? 'Greed' : 'Fear'
            let v1 = Number(at('2023-06-07').value)
            at('2023-06-07').value = String((v1 + 40) % 101)
            st.respond = () => jsonItem(j)
            let r = await quiet(() => f.saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'anomaly')
            assert.deepStrictEqual(r.revised.map((v) => v.date), ['2020-01-05', '2023-06-07'])
            assert.ok(r.revised[0].old.value === r.revised[0].new.value && r.revised[0].old.classification === c0 && r.revised[0].new.classification !== c0, '值相同而分類改變')
            assert.deepStrictEqual([r.revised[1].old.value, r.revised[1].new.value], [v1, (v1 + 40) % 101])
            assert.deepStrictEqual(r.changed, [])
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S14c 末日之取代限於不早於UTC昨日: 以opt.dayEnd限縮範圍時, 範圍之末日之修訂仍保留舊值(列revised)', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let d = '2026-06-30'
            let nv = (valueOf(d) + 5) % 101
            st.respond = () => full({ over: { [d]: nv } })
            let r = await quiet(() => f.saveFng(NAME, opt({ dayEnd: '2026-06-15' })))
            assert.deepStrictEqual(r.revised.map((v) => v.date), [d])
            assert.deepStrictEqual(r.changed, [])
            assert.deepStrictEqual(await f.readFng(FD, NAME, { dayStart: d, dayEnd: d }), expectRows(d, d))
        })

        it('S14d 末日之取代之界線含UTC昨日: 已存末日恰為昨日而來源改值時以新值取代, 當日之新日補上', async function() {
            await mk().saveFng(NAME, opt())
            let yv = (valueOf(TODAY) + 17) % 101
            st.respond = () => full({ to: '2026-11-16', over: { [TODAY]: yv } })
            let g = mk('2026-11-16T03:00:00Z')
            let r = await g.saveFng(NAME, opt())
            assert.deepStrictEqual(r.revised, [])
            assert.deepStrictEqual(r.changed.map((v) => [v.unit, v.n]), [['2026-11', 1]])
            assert.deepStrictEqual(r.added.map((v) => [v.unit, v.n]), [['2026-11', 1]])
            assert.deepStrictEqual(await g.readFng(FD, NAME, { dayStart: TODAY, dayEnd: TODAY }), [{ date: TODAY, value: yv, classification: classOf(yv) }])
        })

        it('S14e 末日之取代之界線於閏年之月初(UTC昨日為2024-02-29): 已存末日為昨日者以新值取代(changed); 已存末日為前日(2024-02-28)者保留舊值列revised', async function() {
            st.respond = () => full({ to: '2024-02-29' })
            await mk('2024-02-29T12:00:00Z').saveFng(NAME, opt())
            st.respond = () => full({ to: '2024-02-28' })
            await mk('2024-02-29T00:00:05Z').saveFng('stale', opt()) //當日之值尚未公布: 已存末日為2024-02-28
            let v29 = (valueOf('2024-02-29') + 17) % 101
            let v28 = (valueOf('2024-02-28') + 17) % 101
            let g = mk('2024-03-01T03:00:00Z')
            st.respond = () => full({ to: '2024-03-01', over: { '2024-02-29': v29 } })
            let r = await g.saveFng(NAME, opt())
            assert.deepStrictEqual(r.revised, [])
            assert.deepStrictEqual(r.changed.map((v) => [v.unit, v.n]), [['2024-02', 1]])
            assert.deepStrictEqual(await g.readFng(FD, NAME, { dayStart: '2024-02-29', dayEnd: '2024-02-29' }), [{ date: '2024-02-29', value: v29, classification: classOf(v29) }])
            st.respond = () => full({ to: '2024-03-01', over: { '2024-02-28': v28 } })
            let s = await quiet(() => g.saveFng('stale', opt()))
            assert.deepStrictEqual(s.revised.map((v) => v.date), ['2024-02-28'])
            assert.deepStrictEqual(s.changed, [])
            assert.deepStrictEqual(await g.readFng(FD, 'stale', { dayStart: '2024-02-28', dayEnd: '2024-02-28' }), expectRows('2024-02-28', '2024-02-28'))
        })

        it('S14b 新日與已存末日之修訂同時到來: 本輪開始時之已存末日仍以新值取代(不因本輪之新日而改判為修訂), 新日補上', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let tv = (valueOf(TODAY) + 9) % 101
            st.respond = () => full({ to: '2026-11-16', over: { [TODAY]: tv } })
            let r = await f.saveFng(NAME, opt())
            assert.deepStrictEqual(r.revised, [])
            assert.deepStrictEqual(r.changed.map((v) => [v.unit, v.n]), [['2026-11', 1]])
            assert.deepStrictEqual(r.added.map((v) => [v.unit, v.n]), [['2026-11', 1]])
            assert.deepStrictEqual(await f.readFng(FD, NAME, { dayStart: TODAY }), [{ date: TODAY, value: tv, classification: classOf(tv) }, ...expectRows('2026-11-16', '2026-11-16')])
        })

        it('S15 G8: 頂層name不符之回應一個檔都不寫(status failed, kind unknownFormat, 不重試)', async function() {
            st.respond = () => jsonItem({ ...fullBody(FIRST, TODAY, 0, GAPS), name: 'Other Index' })
            let r = await quiet(() => mk().saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'failed')
            assert.strictEqual(r.kind, 'unknownFormat')
            assert.strictEqual(srv.reqs.length, 1)
            assert.deepStrictEqual(listUnitFiles(FD, NAME), [])
        })

        it('S16 metadata.error非null: status failed, kind badRequest, 不重試, 不寫', async function() {
            st.respond = () => errItem()
            let r = await quiet(() => mk().saveFng(NAME, opt()))
            assert.deepStrictEqual([r.status, r.kind, r.attempts], ['failed', 'badRequest', 1])
            assert.deepStrictEqual(listUnitFiles(FD, NAME), [])
        })

        it('S17 有時刻無法解析之列: 其餘之月照存, status failed, invalid記unlocatedRow與列數', async function() {
            let j = fullBody(FIRST, TODAY, 0, GAPS)
            j.data.push({ value: '30', value_classification: 'Fear', timestamp: '1.5' }, null)
            st.respond = () => jsonItem(j)
            let { r, logs } = await captureLog(() => mk().saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'failed')
            assert.deepStrictEqual(r.invalid, [{ unit: null, date: null, code: 'unlocatedRow', n: 2 }])
            assert.strictEqual(r.nSaved, 106)
            assert.ok(logs.some((s) => s.includes('can not locate alternativeme report[fng]') && s.includes('rows[2]')))
        })

        it('S18 opt.dayStart、opt.dayEnd決定處理之月(所在之月整月): 範圍外之月不寫', async function() {
            let f = mk()
            let r = await f.saveFng(NAME, opt({ dayStart: '2026-10-15' }))
            assert.deepStrictEqual(listUnitFiles(FD, NAME), ['2026/2026-10.body.gz', '2026/2026-10.head.json', '2026/2026-11.body.gz', '2026/2026-11.head.json'])
            assert.strictEqual(sumN(r.added), 31 + 15)
            let r2 = await f.saveFng('y', opt({ dayEnd: '2018-03-31' }))
            assert.strictEqual(r2.nSaved, 2)
            assert.deepStrictEqual(await f.readFng(FD, 'y'), expectRows(FIRST, '2018-03-31'))
            let r3 = await f.saveFng('z', opt({ dayStart: '2026-11-01', dayEnd: '2030-01-01' }))
            assert.deepStrictEqual([r3.nSaved, r3.nPending, r3.nMarked], [1, 0, 0], '迄日超過今日裁至當前之月(未來之月不列)')
        })

        it('S19 G14: 同一資料夾之兩個存檔同時進行時依序執行, 皆成功且結果完整', async function() {
            let f = mk()
            let rs = await Promise.allSettled([f.saveFng(NAME, opt()), f.saveFng(NAME, opt())])
            assert.deepStrictEqual(rs.map((v) => v.status), ['fulfilled', 'fulfilled'])
            assert.deepStrictEqual(rs.map((v) => v.value.status).sort(), ['saved', 'upToDate'])
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S6b G1: 單位檔之雜湊與大小皆合而內容不合格(值超出0~100)者視為壞檔, 重取並以來源取代', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let p = unitPaths(FD, NAME, '2021-09')
            let rows = readUnitBody(FD, NAME, '2021-09')
            rows[3].value = '999'
            let body = Buffer.from(JSON.stringify(rows), 'utf8')
            fs.writeFileSync(p.body, zlib.gzipSync(body))
            let h = readUnitHead(FD, NAME, '2021-09')
            h.size = body.length
            h.sha256 = crypto.createHash('sha256').update(body).digest('hex')
            fs.writeFileSync(p.head, JSON.stringify(h))
            await assert.rejects(f.readFng(FD, NAME), { message: /unit\[2021-09\]$/ })
            let r = await f.saveFng(NAME, opt())
            assert.deepStrictEqual(r.added.map((v) => [v.unit, v.n]), [['2021-09', 30]])
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S24 不合格之已存檔而來源無該月之列(無從重建)者不覆寫、不寫記號, 列為unrepaired: 原位元組保留(已過之月與當月皆然); 刪除該月之兩檔後再存即重建', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let ps = unitPaths(FD, NAME, '2022-06')
            let pc = unitPaths(FD, NAME, '2026-11')
            fs.writeFileSync(ps.body, Buffer.from('not gzip'))
            fs.writeFileSync(pc.body, Buffer.from('not gzip'))
            let snap = () => [ps, pc].map((p) => [fs.readFileSync(p.body), fs.readFileSync(p.head)])
            let s0 = snap()
            st.respond = () => full({ to: '2026-10-31', skip: [...GAPS, ...days('2022-06-01', '2022-06-30')] })
            let { r, logs } = await captureLog(() => f.saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'failed')
            assert.deepStrictEqual(r.failed.map((v) => [v.unit, v.kind, v.attempts, v.request]), [['2022-06', 'unrepaired', 0, null], ['2026-11', 'unrepaired', 0, null]])
            assert.deepStrictEqual([r.missing, r.nMarked, r.nPending, r.nSaved, r.notInResponse], [[], 0, 0, 0, []])
            assert.deepStrictEqual(snap(), s0, '兩檔原樣保留')
            assert.ok(logs.some((s) => s.includes('can not repair alternativeme report[fng] unit[2022-06]')), logs.join('|'))
            for (let p of [ps, pc]) {
                fs.rmSync(p.body)
                fs.rmSync(p.head)
            }
            let r2 = await f.saveFng(NAME, opt())
            assert.deepStrictEqual([r2.failed, r2.missing, r2.nMarked, r2.nPending], [[], [{ dataset: 'fng', unit: '2022-06' }], 1, 1], '刪除後: 已過之月寫記號(missing), 未存之當月為pending')
            assert.strictEqual(readUnitHead(FD, NAME, '2022-06').state, 'unconfirmed')
            assert.ok(!fs.existsSync(pc.head))
            st.respond = () => full()
            let r3 = await f.saveFng(NAME, opt())
            assert.strictEqual(r3.status, 'saved')
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S25 只剩本體(表頭遺失)之月: readFng拒絕(不靜默少列); 來源無該月之列時以本體為依鍵合併之基準(記notInResponse、本體不動、不寫記號); 來源有該月即重建', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let p = unitPaths(FD, NAME, '2022-06')
            fs.rmSync(p.head)
            let b0 = fs.readFileSync(p.body)
            await assert.rejects(f.readFng(FD, NAME), { message: 'invalid data file: must be a complete file written by the save function (save again to fetch it), report[fng] unit[2022-06]' })
            st.respond = () => full({ skip: [...GAPS, ...days('2022-06-01', '2022-06-30')] })
            let r = await f.saveFng(NAME, opt())
            assert.strictEqual(r.status, 'anomaly')
            assert.deepStrictEqual(r.notInResponse.map((v) => [v.unit, v.n]), [['2022-06', 30]])
            assert.deepStrictEqual([r.failed, r.missing, r.nMarked], [[], [], 0])
            assert.ok(fs.readFileSync(p.body).equals(b0))
            assert.ok(!fs.existsSync(p.head))
            st.respond = () => full({ skip: [...GAPS, '2022-06-15'] }) //來源有該月但缺一舊日: 依鍵合併重建, 只存於本體之舊日保留
            let r2 = await f.saveFng(NAME, opt())
            assert.strictEqual(r2.status, 'anomaly')
            assert.deepStrictEqual(r2.notInResponse.map((v) => [v.unit, v.n]), [['2022-06', 1]])
            assert.deepStrictEqual(r2.added, [])
            assert.ok(fs.existsSync(p.head), '表頭重建')
            assert.deepStrictEqual(await f.readFng(FD, NAME), ALL())
        })

        it('S26 取得時刻為全史請求之時刻(隨快取帶回): 一輪跨月結束時各月之表頭不記處理時刻; 當月內容未變而跨月者只更新表頭', async function() {
            let t = 0
            let clock = { ...fixedTimers(NOW), now: () => t }
            let f = createFng({ timers: clock })
            let T_REQ = '2026-11-30T23:59:50.000Z'
            let crossing = (body) => () => {
                t = Date.parse('2026-12-01T00:00:10Z') //回應到達時已跨月
                return body()
            }
            t = Date.parse(T_REQ)
            let src = () => full({ to: '2026-11-30', skip: [...GAPS, ...days('2023-03-01', '2023-03-31')] }) //2023-03整月缺: 記號之表頭亦記請求之時刻
            st.respond = crossing(src)
            let r = await f.saveFng(NAME, opt())
            assert.deepStrictEqual([r.nSaved, r.nMarked], [105, 1])
            assert.strictEqual(readUnitHead(FD, NAME, '2023-03').state, 'unconfirmed')
            assert.deepStrictEqual(new Set(['2018-02', '2022-06', '2023-03', '2026-11'].map((m) => readUnitHead(FD, NAME, m).fetchedAt)), new Set([T_REQ]))
            //內容未變而跨月: 當月(開放中)轉為不開放, 只更新表頭; 其他月不寫
            let T_REQ2 = '2026-11-30T23:59:55.000Z'
            t = Date.parse(T_REQ2)
            st.respond = crossing(src)
            let mt = () => fs.statSync(unitPaths(FD, NAME, '2026-11').body).mtimeMs
            let m0 = mt()
            let r2 = await f.saveFng(NAME, opt())
            assert.deepStrictEqual([r2.status, r2.nSaved, r2.nMarked, r2.nUnchanged], ['upToDate', 0, 0, 106])
            assert.strictEqual(readUnitHead(FD, NAME, '2026-11').fetchedAt, T_REQ2)
            assert.strictEqual(readUnitHead(FD, NAME, '2022-06').fetchedAt, T_REQ)
            assert.strictEqual(mt(), m0, '只更新表頭, 本體不重寫')
        })

        it('S27 本輪開始時之已存末日只計合格之已存資料: 末月之表頭損毀(本體仍可作合併基準)時, 今日之修訂保留舊值列revised, 下一輪(表頭已修復)才取代; 損毀之當月整月缺席仍記notInResponse(不以pending掩蓋)', async function() {
            let f = mk()
            await f.saveFng(NAME, opt())
            let breakHead = () => {
                let h = readUnitHead(FD, NAME, '2026-11')
                h.sha256 = '0'.repeat(64)
                fs.writeFileSync(unitPaths(FD, NAME, '2026-11').head, JSON.stringify(h))
            }
            let tv = (valueOf(TODAY) + 11) % 101
            st.respond = () => full({ over: { [TODAY]: tv } })
            breakHead()
            let r = await quiet(() => f.saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'anomaly')
            assert.deepStrictEqual([r.revised.map((v) => v.date), r.changed], [[TODAY], []])
            assert.deepStrictEqual(await f.readFng(FD, NAME, { dayStart: TODAY }), expectRows(TODAY, TODAY), '舊值保留, 表頭已修復')
            let r2 = await f.saveFng(NAME, opt())
            assert.deepStrictEqual([r2.revised, r2.changed.map((v) => [v.unit, v.n])], [[], [['2026-11', 1]]])
            breakHead()
            let b0 = fs.readFileSync(unitPaths(FD, NAME, '2026-11').body)
            st.respond = () => full({ to: '2026-10-31' })
            let r3 = await f.saveFng(NAME, opt())
            assert.strictEqual(r3.status, 'anomaly')
            assert.deepStrictEqual(r3.notInResponse.map((v) => [v.unit, v.n]), [['2026-11', 15]])
            assert.deepStrictEqual([r3.nPending, r3.failed], [0, []])
            assert.ok(fs.readFileSync(unitPaths(FD, NAME, '2026-11').body).equals(b0))
            //月初: 末月(12月)之表頭損毀時, 末日不可知, 不得退至11月之末日(昨日)而放寬覆寫
            let g = mk('2026-12-01T03:00:00Z')
            st.respond = () => full({ to: '2026-12-01' })
            await g.saveFng('m', opt())
            let h = readUnitHead(FD, 'm', '2026-12')
            h.sha256 = '0'.repeat(64)
            fs.writeFileSync(unitPaths(FD, 'm', '2026-12').head, JSON.stringify(h))
            let yv = (valueOf('2026-11-30') + 13) % 101
            st.respond = () => full({ to: '2026-12-01', over: { '2026-11-30': yv } })
            let r4 = await quiet(() => g.saveFng('m', opt()))
            assert.deepStrictEqual([r4.revised.map((v) => v.date), r4.changed], [['2026-11-30'], []])
            //末月之檔無法讀取(表頭之位置為資料夾)時亦同
            st.respond = () => full({ to: '2026-12-01' })
            await g.saveFng('n', opt())
            let hp = unitPaths(FD, 'n', '2026-12').head
            fs.rmSync(hp)
            fs.mkdirSync(hp)
            st.respond = () => full({ to: '2026-12-01', over: { '2026-11-30': yv } })
            let r5 = await quiet(() => g.saveFng('n', opt()))
            assert.deepStrictEqual(r5.failed.map((v) => [v.unit, v.kind]), [['2026-12', 'readError']])
            assert.deepStrictEqual([r5.revised.map((v) => v.date), r5.changed], [['2026-11-30'], []])
        })

        it('S21 跨年: 新年之第一日成為新分桶(年)之新月', async function() {
            st.respond = () => full({ to: '2027-01-01' })
            let r = await mk('2027-01-01T01:00:00Z').saveFng(NAME, opt())
            assert.strictEqual(r.nSaved, 108)
            assert.ok(listUnitFiles(FD, NAME).includes('2027/2027-01.body.gz'))
            assert.deepStrictEqual(readUnitBody(FD, NAME, '2027-01'), expectRows('2027-01-01', '2027-01-01').map(rawOf))
        })

        it('S22 opt.dayStart早於2018-02-01者自2018-02起(不寫更早之月之記號); 晚於今日者不處理任何月(不連網)', async function() {
            let f = mk()
            let r = await f.saveFng(NAME, opt({ dayStart: '2010-01-01' }))
            assert.deepStrictEqual([r.nSaved, r.nMarked], [106, 0])
            srv.reqs.length = 0
            let r2 = await f.saveFng('later', opt({ dayStart: '2026-11-16' }))
            assert.deepStrictEqual([r2.status, r2.nSaved, srv.reqs.length], ['upToDate', 0, 0])
        })

        it('S23 寫檔失敗(分桶之位置被檔案占用): 該年之各月failed為saveError, 其他月照存; 紀錄只含錯誤碼(不含路徑與資料名稱)', async function() {
            let base = path.join(FD, NAME, 'alternativeme', 'fng')
            fs.mkdirSync(base, { recursive: true })
            fs.writeFileSync(path.join(base, '2020'), 'occupied')
            let { r, logs } = await captureLog(() => mk().saveFng(NAME, opt()))
            assert.strictEqual(r.status, 'failed')
            assert.deepStrictEqual(r.failed.map((v) => [v.unit, v.kind]), days('2020-01-01', '2020-12-01').filter((d) => d.endsWith('-01')).map((d) => [d.slice(0, 7), 'saveError']))
            assert.strictEqual(r.nSaved, 106 - 12)
            let lines = logs.filter((s) => s.startsWith('can not save'))
            assert.strictEqual(lines.length, 12)
            assert.ok(lines.every((s) => /^can not save alternativeme report\[fng\] unit\[2020-\d\d\] code\[[A-Z]+\]$/.test(s)), lines[0])
        })

        it('S20 當前之月之來源尚無資料(月初00:00Z前後)為pending(不寫記號), 已過之月無資料為missing(unconfirmed)', async function() {
            st.respond = () => full({ to: '2026-11-30' })
            let r = await mk('2026-12-01T00:00:05Z').saveFng(NAME, opt())
            assert.strictEqual(r.nPending, 1)
            assert.ok(!fs.existsSync(unitPaths(FD, NAME, '2026-12').head))
            assert.deepStrictEqual(r.missing, [])
        })

    })

    describe('讀取(FNG-READ)', function() {

        it('R1 篩選(起迄皆含)、資料夾不存在為空陣列; 起迄顛倒即拒(G17, 與downloadFng一致)', async function() {
            let f = mk()
            assert.deepStrictEqual(await f.readFng(FD, NAME), [])
            await f.saveFng(NAME, opt())
            assert.deepStrictEqual(await f.readFng(FD, NAME, { dayStart: '2024-10-24', dayEnd: '2024-10-28' }), expectRows('2024-10-24', '2024-10-28', 0, GAPS))
            await assert.rejects(f.readFng(FD, NAME, { dayStart: '2024-10-28', dayEnd: '2024-10-24' }), { message: 'invalid opt.dayEnd: must be a date string YYYY-MM-DD not earlier than opt.dayStart' })
            await assert.rejects(f.downloadFng('2024-10-28', '2024-10-24', opt()), { message: 'invalid dateEnd: must be a date string YYYY-MM-DD not earlier than dateStart' })
        })

    })

    describe('同步(FNG-SYNC)', function() {

        //停止: stopAtSyncDone(底層test/tools)於第n個syncDone之回調內同步地stop(該輪已完成且各輪不重疊, 其後不再起新輪; 不留進行中之輪影響其後之測試); 另於afterEach停止各任務(斷言失敗之案亦不留定時器)
        let syncs = []
        let keep = (s) => {
            syncs.push(s)
            return s
        }

        afterEach(function() {
            for (let s of syncs) {
                s.stop()
            }
            syncs = []
        })

        it('Y1 run立即執行一輪並定時再執行; 事件syncRun、syncDone(n、status、kind); stop後不再呼叫觀察回調、不再送請求', async function() {
            let st2 = stopAtSyncDone(2)
            let evs = st2.events
            let s = keep(st2.bind(mk().syncFng(NAME, opt({ timeSyncInterval: 200, onTrace: st2.onTrace }))))
            s.run()
            await waitUntil(() => evs.filter((e) => e.type === 'syncDone').length >= 2, 30000)
            let dones = evs.filter((e) => e.type === 'syncDone')
            assert.deepStrictEqual([dones[0].n, dones[0].status, dones[0].kind], [1, 'saved', ''])
            assert.deepStrictEqual([dones[1].n, dones[1].status, dones[1].kind], [2, 'upToDate', ''])
            assert.ok(evs.some((e) => e.type === 'unit'), '各月之unit事件')
            assert.ok(evs.every((e) => Object.isFrozen(e)))
            let n0 = evs.length
            let q0 = srv.reqs.length
            await new Promise((resolve) => setTimeout(resolve, 600)) //否定之斷言: 短暫之觀察窗(3倍間隔)
            assert.deepStrictEqual([evs.length, srv.reqs.length], [n0, q0])
        })

        it('Y2 建立時即檢測(無效即同步拋, 未啟動)並取opt之快照: 建立後改opt不影響', async function() {
            assert.throws(() => mk().syncFng(NAME, opt({ proxy: 'http://p' })), { message: /^invalid opt\.proxy/ })
            assert.throws(() => mk().syncFng('', opt()), { message: /name/ })
            let o = opt({ timeSyncInterval: 3600000 })
            let st1 = stopAtSyncDone(1)
            let evs = st1.events
            o.onTrace = st1.onTrace
            let s = keep(st1.bind(mk().syncFng(NAME, o)))
            o.fdData = path.join(FD, 'other')
            o.endpoint = 'http://127.0.0.1:1/'
            s.run()
            await waitUntil(() => evs.some((e) => e.type === 'syncDone'), 30000)
            assert.strictEqual(evs.find((e) => e.type === 'syncDone').status, 'saved')
            assert.ok(fs.existsSync(unitPaths(FD, NAME, '2026-11').head))
            assert.ok(!fs.existsSync(path.join(FD, 'other')))
        })

        it('Y3 上一輪未結束時略過(syncSkip), 不重入', async function() {
            let gate = null
            st.respond = () => new Promise((resolve) => {
                gate = () => resolve(full())
            })
            let st1 = stopAtSyncDone(1)
            let evs = st1.events
            let s = keep(st1.bind(mk().syncFng(NAME, opt({ timeSyncInterval: 20, onTrace: st1.onTrace }))))
            s.run()
            //同步點: 第一輪之請求已到假伺服器(被扣住)且其後已略過2次(syncSkip可早於請求之到達, 故兩者皆等)
            await waitUntil(() => srv.reqs.length >= 1 && gate !== null && evs.filter((e) => e.type === 'syncSkip').length >= 2, 30000)
            assert.strictEqual(srv.reqs.length, 1, '上一輪未結束時不重入(不送第二個請求)')
            gate()
            await waitUntil(() => evs.some((e) => e.type === 'syncDone'), 30000)
            assert.strictEqual(srv.reqs.length, 1, '停止後不再起新輪')
            assert.strictEqual(evs.filter((e) => e.type === 'syncRun').length >= 1, true)
            assert.strictEqual(evs.find((e) => e.type === 'syncDone').n, 1)
        })

        it('Y4 同步間隔: 預設3600000毫秒; 數字字串可; 無效(0、非整數、超過2147483647)改用預設(K3)', function() {
            let cases = [[undefined, 3600000], ['1800000', 1800000], [0, 3600000], [1.5, 3600000], [2147483648, 3600000], ['x', 3600000]]
            for (let [v, want] of cases) {
                let delays = []
                let t = fixedTimers(NOW)
                let tm = {
                    ...t,
                    timeout: (fn, ms) => {
                        delays.push(ms)
                        return t.timeout(() => {}, 0)
                    },
                }
                let s = createFng({ timers: tm }).syncFng(NAME, opt({ timeSyncInterval: v }))
                s.run()
                s.stop() //同步地停止: 該輪於非同步開始時即見已停, 不送請求; 只觀察排定之間隔
                assert.strictEqual(delays[0], want, String(v))
            }
        })

        it('Y5 各輪帶建立時之執行參數(retryTimes 0: 失敗之輪只1個請求; 預設3則4個)', async function() {
            st.respond = () => ({ status: 500, body: 'e' })
            for (let [o, n] of [[{ retryTimes: 0 }, 1], [{}, 4]]) {
                resetGates()
                srv.reqs.length = 0
                let st1 = stopAtSyncDone(1)
                let evs = st1.events
                let s = keep(st1.bind(mk().syncFng(NAME, opt({ ...o, retryTimes: o.retryTimes, timeSyncInterval: 3600000, onTrace: st1.onTrace }))))
                await quiet(async () => {
                    s.run()
                    await waitUntil(() => evs.some((e) => e.type === 'syncDone'), 30000)
                })
                let done = evs.find((e) => e.type === 'syncDone')
                assert.deepStrictEqual([done.status, done.kind], ['failed', 'httpError'])
                assert.strictEqual(srv.reqs.length, n)
            }
        })

    })

    describe('收拒(FNG-OPT; dspec〈輸入參數之檢測機制〉)', function() {

        //rejects, 拒收且訊息不含輸入值(V19、V20)
        let rejects = async (p, re, secret) => {
            let err = null
            try {
                await p()
            }
            catch (e) {
                err = e
            }
            assert.ok(err instanceof Error, `應拒收: ${re}`)
            assert.ok(re.test(err.message), err.message)
            if (secret) {
                assert.ok(!err.message.includes(secret), '訊息不含輸入值')
            }
        }

        it('O1 一般參數(K2): name、downloadFng之起迄、readFng之fdData與name給了而無效即拒; 先於任何連網與建夾(V17)', async function() {
            let f = mk()
            for (let n of ['', '.', '..', 'a/b', 'a\\b', 'con', 5, null, undefined, 'a\u0000b']) {
                await rejects(() => f.saveFng(n, opt()), /^invalid name/)
                assert.throws(() => f.syncFng(n, opt()), { message: /^invalid name/ })
            }
            for (let d of ['2026-02-30', '20260101', 'x', 5, true]) {
                await rejects(() => f.downloadFng(d, null, opt()), /^invalid dateStart: must be a date string YYYY-MM-DD$/)
                await rejects(() => f.downloadFng(null, d, opt()), /^invalid dateEnd: must be a date string YYYY-MM-DD$/)
            }
            for (let v of ['', 5, null, 'a\u0000b']) {
                await rejects(() => f.readFng(v, NAME), /fdData/)
            }
            await rejects(() => f.readFng(FD, '..'), /^invalid name/)
            assert.strictEqual(srv.reqs.length, 0)
            assert.ok(!fs.existsSync(FD))
        })

        it('O2 opt非一般物件即拒(V4), undefined與null視為未給', async function() {
            let f = mk()
            for (let o of [5, 'x', true, [], () => {}]) {
                await rejects(() => f.saveFng(NAME, o), /^invalid opt: must be a readable object$/)
                await rejects(() => f.downloadFng(null, null, o), /^invalid opt: must be a readable object$/)
                await rejects(() => f.readFng(FD, NAME, o), /^invalid opt: must be a readable object$/)
                assert.throws(() => f.syncFng(NAME, o), { message: /^invalid opt: must be a readable object$/ })
            }
            assert.deepStrictEqual(await f.readFng(FD, NAME, null), [])
            assert.strictEqual(srv.reqs.length, 0)
        })

        it('O3 opt.proxy給了即拒(§11第655行是否連網; 含false與空字串), undefined與null視為未給', async function() {
            let f = mk()
            for (let p of [false, '', 'http://p', 0, {}]) {
                await rejects(() => f.saveFng(NAME, opt({ proxy: p })), /^invalid opt\.proxy: must be absent/)
                await rejects(() => f.downloadFng(null, null, opt({ proxy: p })), /^invalid opt\.proxy: must be absent/)
            }
            assert.strictEqual(srv.reqs.length, 0)
            assert.ok(Array.isArray(await f.downloadFng(TODAY, TODAY, opt({ proxy: null }))))
        })

        it('O4 opt.endpoint(下載來源, §11第656行)給了而無效即拒, 訊息不含輸入值', async function() {
            let f = mk()
            for (let e of ['ftp://h/', 'http://u:SECRETPW@h/', 'http://h/?k=SECRETQ', 'http://h/#x', 'h/', 5, '']) {
                await rejects(() => f.saveFng(NAME, opt({ endpoint: e })), /^invalid opt\.endpoint: must be an http or https URL/, 'SECRET')
                await rejects(() => f.downloadFng(null, null, opt({ endpoint: e })), /^invalid opt\.endpoint/, 'SECRET')
            }
            assert.strictEqual(srv.reqs.length, 0)
        })

        it('O5 opt.fdData(寫入目標, §11第660行)、opt.dayStart、opt.dayEnd(資料口徑)給了而無效即拒; 迄日早於起日即拒(原則4)', async function() {
            let f = mk()
            for (let v of ['', 5, 'a\u0000b', {}]) {
                await rejects(() => f.saveFng(NAME, opt({ fdData: v })), /fdData/)
            }
            for (let k of ['dayStart', 'dayEnd']) {
                for (let v of ['2026-02-30', 'x', 5, '2026-1-1']) {
                    await rejects(() => f.saveFng(NAME, opt({ [k]: v })), new RegExp(`^invalid opt\\.${k}: must be a date string YYYY-MM-DD$`))
                    await rejects(() => f.readFng(FD, NAME, { [k]: v }), new RegExp(`^invalid opt\\.${k}`))
                }
            }
            await rejects(() => f.saveFng(NAME, opt({ dayStart: '2026-02-02', dayEnd: '2026-02-01' })), /^invalid opt\.dayEnd: must be a date string YYYY-MM-DD not earlier than opt\.dayStart$/)
            assert.strictEqual(srv.reqs.length, 0)
            assert.ok(!fs.existsSync(FD))
        })

        it('O6 家族之重抓選項(refetchDays、refetchRecent、recheckMissing)本套件不提供: 給了即拒(不靜默忽略), undefined與null視為未給', async function() {
            let f = mk()
            for (let k of ['refetchDays', 'refetchRecent', 'recheckMissing']) {
                for (let v of [[], 0, false, true, ['2026-01-01']]) {
                    await rejects(() => f.saveFng(NAME, opt({ [k]: v })), new RegExp(`^invalid opt\\.${k}: must be absent`))
                    assert.throws(() => f.syncFng(NAME, opt({ [k]: v })), { message: new RegExp(`^invalid opt\\.${k}: must be absent`) })
                }
            }
            assert.strictEqual(srv.reqs.length, 0)
            let r = await f.saveFng(NAME, opt({ refetchDays: null, refetchRecent: undefined }))
            assert.strictEqual(r.status, 'saved')
        })

        it('O7 執行參數(K3、K4、V5)給了而無效改用預設不拒; 整數類收數字字串; opt.debug時經funLog警告且不含輸入值', async function() {
            let warns = []
            let rows = await mk().downloadFng(TODAY, TODAY, opt({ retryTimes: 'SECRETX', timeRequest: -5, timeRequestGap: '0', useShowLog: 'yes', debug: true, funLog: (m) => warns.push(m) }))
            assert.strictEqual(rows.length, 1)
            assert.ok(warns.length >= 3, warns.join('|'))
            assert.ok(warns.every((m) => !m.includes('SECRETX')))
            resetGates()
            srv.reqs.length = 0
            st.respond = () => ({ status: 500, body: 'e' })
            await quiet(() => mk().downloadFng(TODAY, TODAY, opt({ retryTimes: '1' })))
            assert.strictEqual(srv.reqs.length, 2, 'retryTimes之數字字串轉為1')
        })

    })

    describe('紀錄(FNG-LOG; V20⑦)', function() {

        it('L1 進度與失敗之紀錄只含來源代號、報表、月與代碼; 不含資料名稱、儲存路徑與主機', async function() {
            let name = 'SecretName'
            let j = fullBody(FIRST, TODAY, 0, GAPS)
            j.data.find((x) => x.timestamp === String(Date.parse('2026-07-15T00:00:00Z') / 1000)).value = ''
            st.respond = () => jsonItem(j)
            let { logs } = await captureLog(() => mk().saveFng(name, opt({ useShowLog: true })))
            assert.ok(logs.length > 3)
            for (let s of logs) {
                assert.ok(!s.includes(name) && !s.includes(FD) && !s.includes(srv.host) && !s.includes('127.0.0.1'), s)
            }
            st.respond = () => ({ status: 500, body: 'e' })
            resetGates()
            let r2 = await captureLog(() => mk().downloadFng(null, null, opt({ useShowLog: true })))
            assert.ok(r2.logs.some((s) => s.includes('kind[httpError]')))
            for (let s of r2.logs) {
                assert.ok(!s.includes(srv.host) && !s.includes('127.0.0.1'), s)
            }
        })

    })

})
