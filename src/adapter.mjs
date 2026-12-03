import getTimeBetween from 'wsemi/src/getTimeBetween.mjs'
import { defineAdapter, fixedOffsetClock } from 'w-dwdata-source/src/WDwdataSource.mjs'
import { FIRST_DAY, locateRows, classifyFng, splitRows, serRaws, parseUnitBody } from './parseFng.mjs'


//adapter, alternative.me恐慌與貪婪指數之來源轉接(內部使用): 經w-dwdata-source之鉤子接入底層之單位迴圈; 單位為UTC月, 一個請求取全史(env.cache)再分月, 依日期鍵合併(merge)


//SOURCE, 來源代號(底層之資料夾段、紀錄之代號); DIR, 報表之資料夾段; DATASET, 資料集名稱
let SOURCE = 'alternativeme'
let DIR = ['fng']
let DATASET = 'fng'


//UTC, 來源之時區(timestamp恆為UTC 00:00)
let UTC = fixedOffsetClock(0)


//monthsOf, [from, to]之各月('YYYY-MM'; from、to為日期且from不晚於to); wsemi之getTimeBetween於起迄相同時回傳[], 故同月另回該月
let monthsOf = (from, to) => {
    let a = from.slice(0, 7)
    let b = to.slice(0, 7)
    return a === b ? [a] : getTimeBetween(a, b, 'months')
}


//prevDay, 前一日
let prevDay = (d) => UTC.dayOf(UTC.midnightOf(d) - 86400000)


//hasStored, 本輪開始時該月已有存檔(env.stored之state: 'data'為合格之資料; 'bad'為不合格之檔, 本體可能仍可作依鍵合併之基準); 下載不讀已存之檔(null)
let hasStored = (key, env) => {
    let s = env.stored(key)
    return s !== null && (s.state === 'data' || s.state === 'bad')
}


//replaceableOf, 可被來源之新值取代之唯一一日: 本輪開始時之已存末日(合格之已存資料之最晚一月之末列)且不早於UTC昨日, 否則null; 該月之後另有不合格或無法讀取之檔者末日不可知, 亦為null(否則月初時退至上月之末日而放寬覆寫); 須於本輪寫任何單位之前呼叫(env.readStored讀當下之磁碟)
let replaceableOf = async (env, today) => {
    let keys = env.storedKeys('data')
    if (keys.length === 0) {
        return null
    }
    let lastKey = keys[keys.length - 1]
    if ([...env.storedKeys('bad'), ...env.storedKeys('error')].some((k) => k > lastKey)) {
        return null
    }
    let p = await env.readStored(lastKey)
    if (p === null) {
        return null
    }
    let last = p.rows[p.rows.length - 1].date
    return last >= prevDay(today) ? last : null
}


/**
 * 建立本來源之鉤子(內部使用；每次呼叫入口建立一份，ctx為該次之收集處)：
 * - 單位為UTC月(鍵'YYYY-MM'，分桶為年)；列單位之範圍為[max(from, 2018-02-01), min(to, UTC今日)]之各月(並記下ctx.today)。
 * - obtain：全史只請求一次(GET <endpoint>?limit=0&format=json，只帶Accept)並存於env.cache(失敗亦快取)；成功者依可定位之列分月，各月之原列經splitRows逐日分流：不合格之日(值、分類、時刻、同日兩列)只排除該日並記入ctx.invalid，其餘照採(G3)；該月之列全不合格者該月失敗({ kind: 'invalid', code, request })。無該月之列者為empty。下載時(ctx.mode為'download')，不合格之日落在請求區間內、或有時刻無法解析之列者，該月失敗(不回傳部分)；存檔時不可定位之列計入ctx.unlocated(其餘之月照存)。各月之結果帶回全史請求之取得時刻fetchedAt(快取之回應供多個月；一輪跨月結束時表頭不誤記為月後取得)，由全史判定之invalid帶其request。第一次取得全史後(先於本輪之任何寫入)由env.storedKeys與env.readStored取本輪開始時之已存末日，定可被取代之日於ctx.replaceable(末月之後另有不合格或無法讀取之檔者無可取代之日)。
 * - classifyEmpty：已有存檔之月(含當月；env.stored之state為'data'或'bad')與已過之月為'unconfirmed'(已存之資料由底層記入notInResponse、保留不刪；不合格之檔由底層列unrepaired；未存者寫記號並記入missing)，未存之當月為'transient'(月初00:00Z前後來源尚未公布)。
 * - checkStored：本體(該月之原列)經parseUnitBody；記號之本體須為空。
 * - mergeBodies：依日期鍵合併；新日補上；同日而值或分類不同者，唯本輪開始時之已存末日且不早於UTC昨日者(來源當日之值可能尚在更新)以新值取代並列入changed，其餘一律保留已存之值並記入ctx.revised(不靜默改寫歷史，原則3)。
 * - isOpen：當前之UTC月。
 *
 * @function makeFngAdapter
 * @param {Object} ctx - { mode('save'、'download'或'read'), revised: [], invalid: [], unlocated: 0, replaceable: undefined, today: null }
 * @returns {Object} 回傳defineAdapter之回傳
 */
let makeFngAdapter = (ctx) => {
    let loadAll = async (env) => {
        let c = env.cache.get('all')
        if (c !== undefined) {
            return c
        }
        let r = await env.fetch({ method: 'GET', url: `${env.endpoint}?limit=0&format=json`, headers: { Accept: 'application/json' } }, classifyFng)
        if (r.kind !== 'ok') {
            c = { fail: r }
        }
        else {
            let lr = locateRows(r.result.data)
            c = { months: lr.months, unlocated: lr.unlocated, fetchedAt: r.fetchedAt, request: r.request }
            if (lr.unlocated > 0 && ctx.mode === 'save') {
                ctx.unlocated = lr.unlocated
            }
        }
        env.cache.set('all', c)
        return c
    }
    let inRange = (d, env) => d !== null && (env.from === null || d >= env.from) && (env.to === null || d <= env.to)
    return defineAdapter({
        source: SOURCE,
        dir: DIR,
        bucketOf: (key) => key.slice(0, 4),
        datasets: [DATASET],
        clock: UTC,
        fmt: 'json-rows',
        commit: 'merge',
        keysOf: (p) => p.rows.map((r) => r.date),
        mergeBodies: (oldP, newP) => {
            let m = new Map(oldP.rows.map((r, i) => [r.date, oldP.raw[i]]))
            let changed = []
            newP.rows.forEach((r, i) => {
                let nr = newP.raw[i]
                let or = m.get(r.date)
                if (or === undefined) {
                    m.set(r.date, nr)
                    return
                }
                if (or.value === nr.value && or.value_classification === nr.value_classification) {
                    return
                }
                if (r.date === ctx.replaceable) {
                    m.set(r.date, nr)
                    changed.push(r.date)
                    return
                }
                ctx.revised.push({ date: r.date, old: { value: Number(or.value), classification: or.value_classification }, new: { value: r.value, classification: r.classification } })
            })
            return { body: serRaws([...m.values()]), changed }
        },
        listUnits: async (env) => {
            ctx.today = env.today
            let from = env.from === null || env.from < FIRST_DAY ? FIRST_DAY : env.from
            let to = env.to === null || env.to > env.today ? env.today : env.to
            if (from > to) {
                return { units: [], failed: [], pending: 0 }
            }
            return { units: monthsOf(from, to).map((k) => ({ key: k })), failed: [], pending: 0 }
        },
        unitKeyOfDay: (day) => day.slice(0, 7),
        isUnitKey: (k) => /^\d{4}-(0[1-9]|1[0-2])$/.test(k),
        isOpen: (unit, env) => unit.key === env.today.slice(0, 7),
        obtain: async (unit, env) => {
            let c = await loadAll(env)
            if (c.fail) {
                return c.fail
            }
            if (ctx.replaceable === undefined) {
                ctx.replaceable = await replaceableOf(env, ctx.today) //請求之後(讀磁碟不使取得時刻早於請求)、任何寫入之前(底層於obtain回傳後才寫)
            }
            let invalid = (code) => ({ kind: 'invalid', code, request: c.request })
            let empty = () => ({ kind: 'empty', result: { month: unit.key, stored: hasStored(unit.key, env) }, fetchedAt: c.fetchedAt })
            if (c.unlocated > 0 && ctx.mode === 'download') {
                return invalid('unlocatedRow')
            }
            let raws = c.months.get(unit.key)
            if (raws === undefined) {
                return empty()
            }
            let sp = splitRows(raws, unit.key)
            if (ctx.mode === 'download') {
                let b = sp.bad.find((v) => v.date === null || inRange(v.date, env))
                if (b !== undefined) {
                    return invalid(b.code)
                }
            }
            else {
                for (let v of sp.bad) {
                    ctx.invalid.push({ unit: unit.key, date: v.date, code: v.code })
                }
            }
            if (sp.raw.length === 0) {
                if (sp.bad.length > 0 && ctx.mode !== 'download') {
                    return invalid(sp.bad[0].code) //該月之列全不合格
                }
                return empty()
            }
            return { kind: 'ok', body: serRaws(sp.raw), fetchedAt: c.fetchedAt }
        },
        classifyEmpty: (unit, er, now) => (er.stored === true || unit.key < UTC.dayOf(now).slice(0, 7) ? 'unconfirmed' : 'transient'),
        checkStored: (body, head, unit) => {
            if (head.state !== 'data') {
                return { ok: body.length === 0, parsed: null }
            }
            let p = parseUnitBody(body, unit.key)
            return p === null ? { ok: false, parsed: null } : { ok: true, parsed: p }
        },
        isMissing: (p) => p.rows.length === 0,
        rowsOf: (p, ds, range) => p.rows.filter((r) => (range.from === null || r.date >= range.from) && (range.to === null || r.date <= range.to)).map((r) => ({ ...r })),
    })
}


export { SOURCE, DIR, DATASET, UTC, monthsOf, prevDay, makeFngAdapter }
