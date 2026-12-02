import { createFng } from './fng.mjs'


/**
 * 建立恐慌與貪婪指數(Crypto Fear & Greed Index；alternative.me)之下載、存檔、同步與讀取之函數(建於w-dwdata-source之單位迴圈)。
 * downloadFng(dateStart, dateEnd, opt)下載期間之各列；saveFng(name, opt)下載並以每UTC月一個單位存檔(每次以全史逐日核對全部之月，缺者補、修訂只回報不覆寫)；syncFng(name, opt)建立定時同步任務{ run, stop }；readFng(fdData, name, opt)讀取已存之各列。
 * 各列 { date, value, classification }：date為UTC日(各日之值於該日UTC 00:00前後才公布，回測時須以公布時刻對位，見README〈Timing and alignment〉)，value為0至100之整數，classification為來源之分類字串。缺日不補值。
 * 來源為alternative.me之公開API(不需金鑰)；使用其資料者於展示處須標示來源(見README〈Terms of use〉)。
 *
 * @function WDwdataFng
 * @returns {Object} 回傳物件 { downloadFng, saveFng, syncFng, readFng }
 * @example
 *
 * import WDwdataFng from 'w-dwdata-fng'
 *
 * let wdd = WDwdataFng()
 *
 * //下載2018年2月1日至3日
 * let rows = await wdd.downloadFng('2018-02-01', '2018-02-03')
 *
 * //存檔: ./data/alternative/alternativeme/fng/<YYYY>/<YYYY-MM>.body.gz
 * let r = await wdd.saveFng('alternative', { fdData: './data' })
 * let saved = await wdd.readFng('./data', 'alternative')
 *
 */
let WDwdataFng = () => {
    let f = createFng()
    let r = {
        downloadFng: f.downloadFng,
        saveFng: f.saveFng,
        syncFng: f.syncFng,
        readFng: f.readFng,
    }
    return r
}


export default WDwdataFng
