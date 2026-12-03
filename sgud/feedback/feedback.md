# 回饋

任務結束時對自有套件、全域技能、全域設定之調整與抽提提案,一條一列;只增不改,處置結果另記一列並寫明承接哪一列.

| 日期 | 類別 | 對象 | 內容 | 依據 |
|---|---|---|---|---|
| 2026-12-03 | 自有套件 | w-dwdata-source | 已存之單位檔內容不合格(解壓失敗或 `checkStored` 不合)而本輪之來源無該單位之資料(無從重建)時,迴圈以空回應之記號覆寫該壞檔,原位元組不留,且結果只見 `missing`.建議:覆寫壞檔前先改名保留(如 `.bad`),或此情形不寫記號而列 `unrepaired` | 底層 `src/units.mjs` 第一段把內容不合之檔設 `body: null`(約 390 行)、第二段空回應且無舊資料即寫記號(約 644~662 行);審計 fg827 §3.3 第 3 點之 `unrepaired` |
| 2026-12-03 | 自有套件 | w-dwdata-source | 來源要「本輪開始時之已存狀態」(已存有資料之月、已存之末日)只能以 `checkStored` 收到 `codes` 為 Set(第一段)之呼叫約定推得;契約只把 `codes` 之分段寫為效能之考量.建議:`env` 提供第一段之已存單位與其末鍵(或 `env.stored(key)`),或於契約明載第一段先於任何 `obtain`、`mergeBodies` 且只有第一段以 Set 呼叫為穩定之介面 | 本套件 `src/adapter.mjs` checkStored 之 `codes instanceof Set` 分支;底層 `sgud/rule/rulebook_contract.md` SRC-UNIT-2;變異 M15、M47 |
| 2026-12-03 | 自有套件 | w-dwdata-source | 全史型來源每輪本就取得全史,要「範圍內全部之單位皆重取並依鍵核對」只能以 `refetchRecent: Number.MAX_SAFE_INTEGER` 達成;建議提供明確之設定(如 `settings.refetchAll`)或於 `rulebook_users.md` 全史型列明此作法 | 本套件 `src/fng.mjs` saveCore 之 `refetchRecent`;審計 fg827 §3.3 第 3 點 |
| 2026-12-03 | 自有套件 | w-dwdata-source | 注入之 `timers` 經兩層 `takeTimers`(`runSave`/`runDownload` 一次、請求端 `readSettings` 再一次)後,節制之時基變為第一層之快照物件,故同一注入物之節制狀態不跨呼叫共用(每次執行各一份);真時鐘不受影響.建議 `takeTimers` 收到已取之快照時沿用其 `base` | 本套件 `test/api-fng.test.mjs` A4(以同一注入之時鐘相鄰兩次下載,第二次無 `wait` 事件;改用真時鐘後有);底層 `src/timers.mjs` takeTimers、`src/request.mjs` readSettings |
| 2026-12-03 | 自有套件 | w-dwdata-source | `test/tools/` 可加一個「於第 n 個 `syncDone` 之回調內同步地 `stop()`」之輔助(各來源套件之同步測試皆需要):以輪詢看到 `syncDone` 後才 `stop()`,其間計時器可起新一輪,其請求與寫檔落入其後之測試 | 本套件 `test/api-fng.test.mjs` 之 `stopAt`;變異第 2 輪中 Y3、Y5、O6 於多項無關之變異下同時失敗 |
| 2026-12-03 | 全域技能 | role-coder-for-test | §8(計時器相關之測試)可補:定時任務之測試於「完成事件」之回調內同步地停止(勿於輪詢看到事件後才停);以「略過/忙碌」事件為同步點時,另等被扣住之請求已到達(略過事件可早於請求之到達).兩者皆只在負載下(變異之跑器)現形,單獨連跑 20 次可全綠 | 本套件 Y1~Y3、Y5;變異第 2、3 輪之失敗訊息(`0 !== 1`) |
| 2026-12-03 | 自有套件 | w-dwdata-source | 一請求多單位之來源,該請求失敗時 `failed` 每單位一筆且各帶同一 `attempts`(本套件 106 筆),使用端難以看出只是一個請求之失敗.建議:同一請求之失敗合併或於 `failed` 標記共用之請求 | 本套件 `test/api-fng.test.mjs` S10(`kind` 為 `invalidResponse`,`failed` 106 筆);底層 `src/units.mjs` 約 678~680 行 |
| 2026-12-03 | 處置 | 承接「壞檔被記號覆寫」列(w-dwdata-source) | 已於 w-dwdata-source 1.0.2 處置(R8):不合格之已存檔而無資料可寫者不覆寫、不寫記號,列 `unrepaired`;本套件改用並補測試 | 底層 README、`sgud/rule/rulebook_users.md` 影響表③;本套件 `test/api-fng.test.mjs` S24、S25 |
| 2026-12-03 | 處置 | 承接「本輪開始時之已存狀態」列(w-dwdata-source) | 已於 1.0.2 處置(R9):`env.stored`、`env.storedKeys`、`env.readStored`;本套件移除 `codes instanceof Set` 分支 | 本套件 `src/adapter.mjs` `hasStored`、`replaceableOf` |
| 2026-12-03 | 處置 | 承接「全部單位皆重取」列(w-dwdata-source) | 已於 1.0.2 處置(R10):不另設選項,文件寫明全史型以 `refetchRecent: Number.MAX_SAFE_INTEGER`;本套件之寫法即此,未改 | 底層 README〈全史型來源要範圍內全部單位皆重取〉 |
| 2026-12-03 | 處置 | 承接「注入之 timers 兩層快照」列(w-dwdata-source) | 已於 1.0.2 處置(R3):已取之快照原樣回傳,同一注入物跨呼叫共用節制與冷卻;本套件 A4 改回注入之時鐘 | 本套件 `test/api-fng.test.mjs` A4 |
| 2026-12-03 | 處置 | 承接「syncDone 內同步 stop 之輔助」列(w-dwdata-source) | 已於 1.0.2 處置(R11):`test/tools/syncStop.mjs` 之 `stopAtSyncDone`;本套件刪除自寫之 `stopAt` | 本套件 `test/api-fng.test.mjs` Y1~Y3、Y5 |
| 2026-12-03 | 處置 | 承接「role-coder-for-test §8 可補」列(全域技能) | 已併入 AI 設定庫 `58ac4cc`(`references/timer-tests.md` §1、§3 ⑩⑪;各機同步後生效) | 主控之派工說明 |
| 2026-12-03 | 處置 | 承接「同一請求之失敗合併或標記」列(w-dwdata-source) | 已於 1.0.2 處置(R12):`failed` 每筆帶 `request`;本套件之由全史判定之 `invalid` 亦帶之 | 本套件 `test/api-fng.test.mjs` S8c、S10 |
| 2026-12-03 | 自有套件 | w-dwdata-source | 於 `gate` 或 `attempt` 之觀察回調內同步 `stop()` 時,該次請求仍送出(送出前之停止檢查在回調之前).建議:觀察回調返回後、送出前再查一次 signal(低:需於回調內同步停止才現形) | 底層 `src/request.mjs` 約 405~425 行(`acquire` → `trace('gate')`/`trace('attempt')` → `requestOnce`,其間無停止檢查);本輪外審指出,讀碼核實,未寫重現測試 |
| 2026-12-03 | 自有套件 | w-dwdata-source | `env.stored` 對「只有端點不同之合格記號」與壞檔同報 `bad`,來源無從區分(本套件當月之空回應分類因此把該記號視同已有存檔;須時鐘回撥或他機資料夾才遇得到).建議:`state` 另分出此類,或文件寫明(低) | 底層 `src/units.mjs` `storedOf`、第一段之 `marker` 判定;本輪外審指出,讀碼核實 |
| 2026-12-03 | 全域技能 | dispatch-codex(各 dispatch 技能之〈逾時分層〉) | 單一條目之遞補鏈照公式 `budgetMs: K * timeoutMs`、`minAttemptMs: timeoutMs`(K=1)時,兩值相等,未送出即回 `budget exhausted`(`attempts: 0`、`tried[0].outcome: 'budget-out'`);建議公式加餘裕,或註明單一條目不設 `budgetMs`、`minAttemptMs` | 本輪外審派工實例(w-dispatch-ai 1.0.134,兩值皆 3600000);拿掉兩鍵後成交.未讀套件原始碼確認成因 |
| 2026-12-03 | 全域技能 | dispatch-codex | `resolveProviders` 之回傳是 `{ providers, skipped, warnings, … }` 而非陣列;技能只寫呼叫式,直接把回傳值當 `providers` 傳入得 `providers must be a non-empty array`.建議範例寫出 `.providers`(低) | 本輪外審派工第一次之 `result.json` |
| 2026-12-03 | 自有套件 | wsemi | 時戳(秒或毫秒)→ 指定時差之日 `'YYYY-MM-DD'` 無對應函數,資料套件各自以 `new Date(ms).toISOString().slice(0, 10)` 寫(低;是否收入依收錄原則) | 本套件 `src/parseFng.mjs` `dayOfRaw`;底層 `src/adapter.mjs` `fixedOffsetClock.dayOf` |
