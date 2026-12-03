import assert from 'assert'
import { checkAdapterContract } from 'w-dwdata-source/test/tools/adapterContract.mjs'
import { makeFngAdapter } from '../src/adapter.mjs'
import { locateRows, checkRows, serRaws } from '../src/parseFng.mjs'
import { fxJson, rawOf, expectRows } from './tools/fixture.mjs'


//規格: sgud/rule/rulebook.md 之 FNG-UNIT、FNG-BODY-1、FNG-ROW-1; 以底層之鉤子契約檢查(checkAdapterContract)驗本來源之鉤子, 本體取自實查之全史節錄
//鉤子之純函數部分, 不連網


let mkCtx = () => ({ mode: 'save', revised: [], invalid: [], unlocated: 0, replaceable: null, today: '2026-12-03' })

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

})
