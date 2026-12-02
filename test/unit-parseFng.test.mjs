import assert from 'assert'
import { NAME, FIRST_DAY, MAX_BODY, TS_MAX, classifyFng, locateRows, checkRows, splitRows, serRaws, parseUnitBody } from '../src/parseFng.mjs'
import { fx, fxJson, fullBody, GAPS } from './tools/fixture.mjs'


//規格: sgud/rule/rulebook.md 之 FNG-RESP-1(回應之分類)、FNG-ROW-1(逐列檢核)、FNG-ROW-2(定位)、FNG-BODY-1(本體)
//夾具為實查之回應(2026-12-02); 純函數之測試, 不連網


let buf = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o), 'utf8')
let row = (o = {}) => ({ value: '30', value_classification: 'Fear', timestamp: '1517443200', ...o }) //2018-02-01
let body = (data, meta = { error: null }, name = NAME) => ({ name, data, metadata: meta })
let tsOf = (d) => String(Date.parse(`${d}T00:00:00Z`) / 1000)


describe('unit-parseFng', function() {

    it('P1 實查之全史節錄(17列)為ok(FNG-RESP-1); 依月定位後各月逐列合格, 缺日(2018-04-14 ~ 16、2024-10-26)不補(FNG-ROW-1)', function() {
        let c = classifyFng(buf(fx('fng_excerpt.json')))
        assert.strictEqual(c.kind, 'ok')
        let lr = locateRows(c.result.data)
        assert.strictEqual(lr.unlocated, 0)
        assert.strictEqual(lr.first, '2018-02-01')
        assert.deepStrictEqual([...lr.months.keys()].sort(), ['2018-02', '2018-04', '2024-10', '2026-11', '2026-12'])
        let rows = [...lr.months.keys()].sort().flatMap((k) => checkRows(lr.months.get(k), k).rows)
        assert.strictEqual(rows.length, 17)
        assert.deepStrictEqual(rows[0], { date: '2018-02-01', value: 30, classification: 'Fear' })
        assert.deepStrictEqual(rows[1], { date: '2018-02-02', value: 15, classification: 'Extreme Fear' })
        let dates = rows.map((r) => r.date)
        for (let g of GAPS) {
            assert.ok(!dates.includes(g), g)
        }
        assert.deepStrictEqual(dates.slice(5, 9), ['2018-04-12', '2018-04-13', '2018-04-17', '2018-04-18'])
        assert.ok(rows.every((r) => Object.keys(r).join() === 'date,value,classification'), '列只有三欄(不取time_until_update)')
    })

    it('P2 實查之limit=3回應(只有最新3列)為不完整: invalidResponse、code為incomplete、重試(H1; FNG-RESP-1)', function() {
        let c = classifyFng(buf(fx('fng_latest3_20261202.json')))
        assert.deepStrictEqual([c.kind, c.code, c.retry], ['invalidResponse', 'incomplete', true])
        let lr = locateRows(fxJson('fng_latest3_20261202.json').data)
        assert.deepStrictEqual(checkRows(lr.months.get('2026-12'), '2026-12').rows, [{ date: '2026-12-01', value: 12, classification: 'Extreme Fear' }, { date: '2026-12-02', value: 12, classification: 'Extreme Fear' }])
    })

    it('P3 涵蓋之界線(H1): 可定位之最早日須恰為2018-02-01; 晚一日或無可定位之列為incomplete, 早一日或年代不合之列(如1970)為firstDay, 皆invalidResponse重試', function() {
        assert.strictEqual(FIRST_DAY, '2018-02-01')
        assert.strictEqual(classifyFng(buf(body([row({ timestamp: tsOf('2018-02-01') })]))).kind, 'ok')
        assert.deepStrictEqual(classifyFng(buf(body([row({ timestamp: tsOf('2018-02-02') })]))), { kind: 'invalidResponse', retry: true, code: 'incomplete' })
        assert.deepStrictEqual(classifyFng(buf(body([row({ timestamp: 'x' }), 5]))), { kind: 'invalidResponse', retry: true, code: 'incomplete' })
        assert.deepStrictEqual(classifyFng(buf(body([row({ timestamp: tsOf('2018-01-31') }), row()]))), { kind: 'invalidResponse', retry: true, code: 'firstDay' })
        let trunc = fxJson('fng_latest3_20261202.json')
        trunc.data.push(row({ timestamp: '0' }))
        assert.deepStrictEqual(classifyFng(buf(trunc)), { kind: 'invalidResponse', retry: true, code: 'firstDay' }, '截短之回應加一列1970不得通過')
    })

    it('P4 結構不符為invalidResponse(重試; code為json或structure); metadata.error非null者先於data之檢查為apiError(錯誤回應缺data亦然)', function() {
        assert.deepStrictEqual(classifyFng(buf('not json')), { kind: 'invalidResponse', retry: true, code: 'json' })
        let bad = [null, 5, 'x', [], {}, { data: [row()] }, { name: NAME, data: {}, metadata: { error: null } }, { name: NAME, metadata: { error: null } }, { data: [row()], metadata: null }, { data: [row()], metadata: {} }, { data: [row()], metadata: [] }]
        for (let [i, b] of bad.entries()) {
            let c = classifyFng(Buffer.from(JSON.stringify(b), 'utf8'))
            assert.deepStrictEqual([c.kind, c.code, c.retry], ['invalidResponse', 'structure', true], `case ${i}`)
        }
        assert.deepStrictEqual(classifyFng(buf({ name: NAME, metadata: { error: 'x' } })), { kind: 'badRequest', code: 'apiError' })
    })

    it('P5 頂層name不為Fear and Greed Index為unknownFormat(code為name、不重試; G8): 缺、大小寫不同、他指數之名', function() {
        for (let n of [undefined, 'fear and greed index', 'Fear and Greed Index ', 'Other Index', 5]) {
            let j = { data: [row()], metadata: { error: null } }
            if (n !== undefined) {
                j.name = n
            }
            let c = classifyFng(buf(j))
            assert.deepStrictEqual([c.kind, c.code, c.retry], ['unknownFormat', 'name', undefined], String(n))
        }
    })

    it('P6 metadata.error非null為badRequest(code為apiError、不重試); data為空時亦以error優先; 來源之原文不外露', function() {
        let c = classifyFng(buf(body([], { error: 'invalid \'limit\' qualifier' })))
        assert.deepStrictEqual(c, { kind: 'badRequest', code: 'apiError' })
        for (let v of ['', 0, false, {}, ['x'], 'x'.repeat(500)]) {
            assert.deepStrictEqual(classifyFng(buf(body([row()], { error: v }))), { kind: 'badRequest', code: 'apiError' }, JSON.stringify(v).slice(0, 20))
        }
    })

    it('P7 data為空陣列(error為null)為invalidResponse(code為empty、重試): 全史之請求不應為空', function() {
        assert.deepStrictEqual(classifyFng(buf(body([]))), { kind: 'invalidResponse', retry: true, code: 'empty' })
    })

    it('P8 本體逾16 MiB為tooLarge(不重試); 恰16 MiB(合格之JSON尾端補空白)仍合格', function() {
        let j = JSON.stringify(body([row()]))
        let exact = Buffer.alloc(MAX_BODY, 0x20)
        exact.write(j, 0, 'utf8')
        assert.strictEqual(classifyFng(exact).kind, 'ok')
        let over = Buffer.alloc(MAX_BODY + 1, 0x20)
        over.write(j, 0, 'utf8')
        assert.deepStrictEqual(classifyFng(over), { kind: 'tooLarge', code: 'maxBodyBytes' })
    })

    it('P9 逐列檢核之值: 0與100合格; 非0至100之整數字串皆為invalidRow(FNG-ROW-1)', function() {
        let ok = checkRows([row({ value: '100', timestamp: tsOf('2018-02-03') }), row({ value: '0', timestamp: tsOf('2018-02-02') }), row({ value: '99' })], '2018-02')
        assert.deepStrictEqual(ok.rows.map((x) => x.value), [99, 0, 100])
        for (let v of ['101', '-1', '1.5', '05', '', ' 5', '5 ', '5\n', '1e1', '0x10', '+5', 'abc', '١٢', 5, null, undefined, true, ['5']]) {
            assert.deepStrictEqual(checkRows([row({ value: v })], '2018-02'), { ok: false, code: 'invalidRow' }, JSON.stringify(v))
        }
    })

    it('P10 逐列檢核之分類: 英文字母之字(單一空白分隔)、至多32字元; 其餘為invalidRow', function() {
        for (let c of ['', ' ', 'Fear ', ' Fear', 'Extreme  Fear', 'Fear,Greed', 'Fear\n', 'Fear1', 'Fe-ar', '極度恐懼', 'A'.repeat(33), 5, null, undefined, ['Fear']]) {
            assert.deepStrictEqual(checkRows([row({ value_classification: c })], '2018-02'), { ok: false, code: 'invalidRow' }, JSON.stringify(c))
        }
        assert.ok(checkRows([row({ value_classification: 'A'.repeat(32) })], '2018-02').ok)
        assert.ok(checkRows([row({ value_classification: 'Extreme Greed' })], '2018-02').ok)
    })

    it('P11 時刻: 非UTC 00:00者可定位而為invalidRow; 非整數字串、超過9999-12-31、非物件之列不可定位(FNG-ROW-2); 0與9999-12-31之界線可定位', function() {
        assert.deepStrictEqual(checkRows([row({ timestamp: String(1517443200 + 3600) })], '2018-02'), { ok: false, code: 'invalidRow' })
        assert.deepStrictEqual(checkRows([row({ timestamp: tsOf('2018-03-01') })], '2018-02'), { ok: false, code: 'invalidRow' }, '日期不屬該月')
        let lr = locateRows([row({ timestamp: '0' }), row({ timestamp: String(TS_MAX) }), row({ timestamp: String(TS_MAX + 86400) }), row({ timestamp: 1517443200 }), row({ timestamp: '' }), row({ timestamp: '1517443200.5' }), row({ timestamp: '-86400' }), row({ timestamp: ' 0' }), row({ timestamp: '01517443200' }), null, 5, 'x', [row()]])
        assert.deepStrictEqual([...lr.months.keys()], ['1970-01', '9999-12'])
        assert.strictEqual(lr.unlocated, 11, '前導零之時刻亦不可定位(同一日只有一種寫法)')
        assert.strictEqual(lr.first, '1970-01-01')
    })

    it('P12 同日兩列為duplicateDate(先依日計數, 不猜哪一列為準; 內容相同者亦然; 一列合格一列不合格亦然)', function() {
        assert.deepStrictEqual(checkRows([row(), row({ value: '31' })], '2018-02'), { ok: false, code: 'duplicateDate' })
        assert.deepStrictEqual(checkRows([row(), row()], '2018-02'), { ok: false, code: 'duplicateDate' })
        assert.deepStrictEqual(checkRows([row(), row({ value: 'bad' })], '2018-02'), { ok: false, code: 'duplicateDate' })
        assert.ok(checkRows([row(), row({ timestamp: tsOf('2018-02-02') })], '2018-02').ok)
    })

    it('P13 多餘之鍵(time_until_update、未知之鍵)忽略; 來源之列次序任意亦輸出遞增; 原列只留三欄', function() {
        let c = checkRows([row({ timestamp: tsOf('2018-02-03'), extra: 1 }), row({ timestamp: tsOf('2018-02-01'), time_until_update: '5' }), row({ timestamp: tsOf('2018-02-02') })], '2018-02')
        assert.deepStrictEqual(c.rows.map((r) => r.date), ['2018-02-01', '2018-02-02', '2018-02-03'])
        assert.ok(c.raw.every((x) => Object.keys(x).join() === 'value,value_classification,timestamp'))
    })

    it('P14 模擬來源之全史(2018-02-01 ~ 2026-12-02, 缺4日): ok, 107個月皆合格, 3,223列(FNG-ROW-1)', function() {
        let j = fullBody('2018-02-01', '2026-12-02', 0, GAPS)
        assert.strictEqual(classifyFng(buf(j)).kind, 'ok')
        let lr = locateRows(j.data)
        assert.strictEqual(lr.months.size, 107)
        let n = 0
        for (let [k, raws] of lr.months) {
            let c = checkRows(raws, k)
            assert.ok(c.ok, k)
            n += c.rows.length
        }
        assert.strictEqual(n, 3223)
    })

    it('P16 回應之逐日分流(splitRows; G3): 不合格之日只排除該日(值、分類、非00:00), 同日兩列則該日全不採(一列合格一列不合格亦然); 其餘之日照採且依日期遞增; bad依日期遞增', function() {
        let raws = [
            row({ timestamp: tsOf('2018-02-05') }),
            row({ timestamp: tsOf('2018-02-04'), value: '' }),
            row({ timestamp: tsOf('2018-02-03') }),
            row({ timestamp: tsOf('2018-02-03'), value: 'bad' }),
            row({ timestamp: String(Number(tsOf('2018-02-02')) + 60) }),
            row({ timestamp: tsOf('2018-02-01'), value_classification: 'Fear!' }),
            row({ timestamp: tsOf('2018-02-06'), value: '77', value_classification: 'Extreme Greed' }),
        ]
        let sp = splitRows(raws, '2018-02')
        assert.deepStrictEqual(sp.rows, [{ date: '2018-02-05', value: 30, classification: 'Fear' }, { date: '2018-02-06', value: 77, classification: 'Extreme Greed' }])
        assert.deepStrictEqual(sp.raw.map((x) => x.timestamp), [tsOf('2018-02-05'), tsOf('2018-02-06')])
        assert.deepStrictEqual(sp.bad, [{ date: '2018-02-01', code: 'invalidRow' }, { date: '2018-02-02', code: 'invalidRow' }, { date: '2018-02-03', code: 'duplicateDate' }, { date: '2018-02-04', code: 'invalidRow' }])
        let all = splitRows([row({ value: '' })], '2018-02')
        assert.deepStrictEqual([all.rows, all.raw, all.bad], [[], [], [{ date: '2018-02-01', code: 'invalidRow' }]])
        assert.deepStrictEqual(splitRows([row()], '2018-03').bad, [{ date: '2018-02-01', code: 'invalidRow' }], '不屬該月')
    })

    it('P15 本體(FNG-BODY-1): serRaws只取三欄且依timestamp遞增、同內容同位元組; parseUnitBody收之, 多鍵、空陣列、非陣列、不屬該月、同日兩列皆不收', function() {
        let a = [row({ timestamp: tsOf('2018-02-02'), time_until_update: '9' }), row()]
        let b1 = serRaws(a)
        let b2 = serRaws([...a].reverse())
        assert.ok(b1.equals(b2))
        assert.deepStrictEqual(JSON.parse(b1.toString('utf8')), [row(), row({ timestamp: tsOf('2018-02-02') })])
        assert.deepStrictEqual(parseUnitBody(b1, '2018-02').rows.map((r) => r.date), ['2018-02-01', '2018-02-02'])
        assert.strictEqual(parseUnitBody(b1, '2018-03'), null)
        assert.strictEqual(parseUnitBody(buf([{ ...row(), x: '1' }]), '2018-02'), null)
        assert.strictEqual(parseUnitBody(buf([]), '2018-02'), null)
        assert.strictEqual(parseUnitBody(buf({ a: 1 }), '2018-02'), null)
        assert.strictEqual(parseUnitBody(buf('[{'), '2018-02'), null)
        assert.strictEqual(parseUnitBody(buf([row(), row()]), '2018-02'), null)
        assert.strictEqual(parseUnitBody(buf([row({ value: '101' })]), '2018-02'), null)
    })

})
