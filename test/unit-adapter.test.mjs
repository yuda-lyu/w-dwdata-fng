import assert from 'assert'
import { checkAdapterContract } from 'w-dwdata-source/test/tools/adapterContract.mjs'
import { makeFngAdapter } from '../src/adapter.mjs'
import { locateRows, checkRows, serRaws } from '../src/parseFng.mjs'
import { fxJson, rawOf, expectRows } from './tools/fixture.mjs'


//規格: sgud/rule/rulebook.md 之 FNG-UNIT、FNG-BODY-1、FNG-ROW-1、FNG-SAVE-2; 以底層之鉤子契約檢查(checkAdapterContract)驗本來源之鉤子, 本體取自實查之全史節錄
//鉤子之純函數部分與日期之運算, 不連網


let mkCtx = () => ({ mode: 'save', revised: [], invalid: [], unlocated: 0, replaceable: null, today: '2026-12-03' })

//unitKeys, listUnits於(from, to, today)之各單位鍵
let unitKeys = async (from, to, today = '2027-02-15') => (await makeFngAdapter(mkCtx()).listUnits({ from, to, today })).units.map((u) => u.key)

//replaceableAt, 本輪開始時之已存末日為last時, obtain所定之可被取代之日; env只給所用之欄位(全史已在cache, 不送請求)
let replaceableAt = async (today, last) => {
    let ctx = { ...mkCtx(), replaceable: undefined, today }
    await makeFngAdapter(ctx).obtain({ key: '2026-11' }, {
        cache: new Map([['all', { months: new Map(), unlocated: 0, fetchedAt: 0, request: 1 }]]),
        stored: () => null,
        storedKeys: (state) => (state === 'data' ? [last.slice(0, 7)] : []),
        readStored: async () => ({ rows: [{ date: last }] }),
    })
    return ctx.replaceable
}

//excerptBodies, 實查之全史節錄之各月本體
let excerptBodies = () => {
    let lr = locateRows(fxJson('fng_excerpt.json').data)
    return [...lr.months.keys()].sort().map((key) => ({ key, body: serRaws(checkRows(lr.months.get(key), key).raw) }))
}


describe('unit-adapter', function() {

    it('H1 鉤子之契約(底層checkAdapterContract): 單位鍵依日期遞增(跨月、跨年); 實查節錄之各月本體過checkStored(codes為null與空Set)、keysOf為穩定不重複且非空; 合併後之鍵為新舊之聯集、changed為兩者皆有者', function() {
        let bodies = excerptBodies()
        assert.deepStrictEqual(bodies.map((b) => b.key), ['2018-02', '2018-04', '2024-10', '2026-11', '2026-12'])
        let month = (from, to) => serRaws(expectRows(from, to).map(rawOf))
        let ctx = mkCtx()
        ctx.replaceable = '2026-11-02'
        let bad = checkAdapterContract(makeFngAdapter(ctx), {
            days: ['2018-02-01', '2018-02-28', '2018-03-01', '2018-12-31', '2019-01-01', '2026-11-30', '2026-12-01'],
            bodies,
            merges: [
                { key: '2026-11', oldBody: month('2026-11-01', '2026-11-02'), newBody: month('2026-11-02', '2026-11-03') },
                { key: '2026-11', oldBody: month('2026-11-01', '2026-11-02'), newBody: serRaws([{ ...rawOf({ date: '2026-11-02', value: 100, classification: 'Extreme Greed' }) }]) },
            ],
        })
        assert.deepStrictEqual(bad, [])
    })

    it('H2 checkStored: 記號之本體須為空; 資料之本體不合即{ ok: false }(不記任何呼叫端狀態; codes之型別不影響結果)', function() {
        let ctx = mkCtx()
        let a = makeFngAdapter(ctx)
        let b = excerptBodies()[0]
        let head = { state: 'data' }
        let unit = { key: b.key }
        let r0 = a.checkStored(b.body, head, unit, null)
        assert.deepStrictEqual(a.checkStored(b.body, head, unit, new Set()), r0)
        assert.ok(r0.ok && r0.parsed.rows.length > 0)
        assert.deepStrictEqual(a.checkStored(Buffer.from('[]'), head, unit, new Set()), { ok: false, parsed: null })
        assert.deepStrictEqual(a.checkStored(Buffer.alloc(0), { state: 'unconfirmed' }, unit, null), { ok: true, parsed: null })
        assert.deepStrictEqual(a.checkStored(Buffer.from('x'), { state: 'unconfirmed' }, unit, null), { ok: false, parsed: null })
        assert.deepStrictEqual(ctx, mkCtx(), '呼叫端之收集處不變')
    })

    it('H3 FNG-UNIT-2 listUnits之各月: 起迄同月(含同日)為該月1個; 跨月、跨年、跨閏年2月依序不缺不重; 起早於2018-02-01裁至2018-02、迄晚於今日裁至今日; 起晚於迄(含同月)為空', async function() {
        assert.deepStrictEqual(await unitKeys('2026-11-05', '2026-11-20'), ['2026-11'])
        assert.deepStrictEqual(await unitKeys('2026-11-20', '2026-11-20'), ['2026-11'])
        assert.deepStrictEqual(await unitKeys('2026-11-30', '2027-02-01'), ['2026-11', '2026-12', '2027-01', '2027-02'])
        assert.deepStrictEqual(await unitKeys('2023-12-31', '2024-03-01'), ['2023-12', '2024-01', '2024-02', '2024-03'])
        assert.deepStrictEqual(await unitKeys('2010-01-01', '2018-04-01'), ['2018-02', '2018-03', '2018-04'])
        assert.deepStrictEqual(await unitKeys('2027-02-01', '2030-01-01'), ['2027-02'])
        assert.deepStrictEqual(await unitKeys('2026-11-20', '2026-11-05'), [])
        assert.deepStrictEqual(await unitKeys('2026-12-01', '2026-11-30'), [])
        let all = await unitKeys(null, null, '2026-11-15')
        assert.deepStrictEqual([all.length, all[0], all[all.length - 1], new Set(all).size], [106, '2018-02', '2026-11', 106])
    })

    it('H4 FNG-SAVE-2 可被取代之日為本輪開始時之已存末日且不早於UTC昨日: 昨日跨月、跨年、閏年(2024、2000)與非閏年(2025、2100)之3月1日皆正確; 末日為前日者無可取代之日; 末日晚於今日者(時鐘回撥或他機資料夾)亦不早於昨日', async function() {
        assert.strictEqual(await replaceableAt('2026-11-15', '2026-11-16'), '2026-11-16')
        for (let [today, yesterday, before] of [
            ['2026-11-15', '2026-11-14', '2026-11-13'],
            ['2026-12-01', '2026-11-30', '2026-11-29'],
            ['2027-01-01', '2026-12-31', '2026-12-30'],
            ['2024-03-01', '2024-02-29', '2024-02-28'],
            ['2025-03-01', '2025-02-28', '2025-02-27'],
            ['2000-03-01', '2000-02-29', '2000-02-28'],
            ['2100-03-01', '2100-02-28', '2100-02-27'],
        ]) {
            assert.strictEqual(await replaceableAt(today, today), today, today)
            assert.strictEqual(await replaceableAt(today, yesterday), yesterday, today)
            assert.strictEqual(await replaceableAt(today, before), null, today)
        }
    })

    it('H5 FNG-SAVE-2 昨日無法決定(today無效, 或為0000-01-01而昨日超出0000~9999)時不取代任何日; FNG-UNIT-2 起迄同為無效之月者不列單位(兩者經公開入口皆不可達: 起迄經isday, today為時鐘之日)', async function() {
        for (let today of ['', 'abc', '2026-02-30', '0000-01-01']) {
            assert.strictEqual(await replaceableAt(today, '2026-11-30'), null, today)
        }
        assert.deepStrictEqual(await unitKeys('9999-99-01', '9999-99-02', '9999-99-30'), [])
    })

})
