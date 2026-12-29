# The Bradbury Challenge · 1000 天

每天一篇短篇小說、一首詩、一篇散文，連續 1000 天、3000 篇不重複，來自世界各地的公有領域作品；外文作品都附繁體中文譯文，文言作品附白話翻譯。純靜態網站（HTML / CSS / JS），沒有建置步驟。

- 網站：https://handsomedcc.github.io/bradbury-challenge/。程式碼不寫死網址，登入／重設密碼的轉址一律用目前網站的 origin。
- 本機預覽：`python3 -m http.server`，再開 http://localhost:8000/（要讀 JSON，不能直接雙擊 index.html）

## 怎麼運作

- **第 N 天**＝從你的開始日期（預設是第一次打開的那天，可在頁面上改）到今天（台北時間）的天數，最多 1000。每個人的第 N 天內容是各自隨機抽的（見下方「每個人各自抽選」）。
- 每天第一次打開會自動跳到「今天」；同一天重新整理會停在你剛才看的那天。
- 內容分批上線（每批 30 天）。今天的內容還沒上線時，頁面會顯示預定篇目，並可回到已上線的最後一天。
- 隨機模式只從已上線的天數抽，新的一批上線後會自動加入。
- 已讀、心得、開始日期、配色、字級、用字（繁／簡）預設只存在瀏覽器 localStorage（`bradbury-challenge-prototype-v1`）；登入帳號後才會同步到雲端（見下方「帳號與跨裝置同步」）。
- 「用字」可切換繁體／簡體（預設繁體）。選簡體時，介面、篇名、作者、中譯、白話，以及文言或現代中文原文會在瀏覽器裡轉成簡體；英、日、俄等外文原文不改。心得只存你寫下的原文，切換用字不會改寫它。轉換用本站自備的 OpenCC `js/opencc-t2cn.js`（約 70 KB），只在第一次選簡體時載入，之後新增的批次不必另做簡體檔。

## 每個人各自抽選（小說、詩、散文各自獨立）

網站上的內容是三個**池子**（小說、詩、散文，各 1000 篇），不是「全站同一天同一組」。每個使用者的第 N 天，三類各自獨立抽選：

- `data/days/NNN.json` 其實就是池子的第 NNN 號：裡面的小說、詩、散文分別是三個池子的第 NNN 篇。`data/plan.json` 的順序就是池子的編號。
- 每個瀏覽器／帳號第一次打開時，用 `crypto.getRandomValues` 產生一組 128 位元的隨機**種子**（存在 localStorage 的 `pick` 欄位）。登入後種子跟著帳號同步（偏好項目 `pref/pick`，`{seed, legacy}`）：雲端已有就採用雲端的，沒有就把本機的上傳，所以同一個帳號在電腦、手機看到的完全一樣；不同帳號、不同瀏覽器看到的完全不同。登出會換一組新種子，避免下一個人沿用前一個帳號的。
- 抽法（`js/app.js` 的 `blockPerm` / `pickIndex`）：每一類各自把池子每 **30 篇（一批）**用種子洗牌，使用者的第 N 天取該批洗牌後的第 N 位；因此 30 天內三類都不會重複，三類之間也互不相關。洗牌只由種子與編號決定，所以新批次上線**不會改變**任何已經出現過的天數。
- **舊使用者不變**：在這個功能上線前就開過網站（有足跡）的瀏覽器／帳號，種子裡的 `legacy = L`（到「今天」為止、最多到已上線天數）代表第 1–L 天仍然是舊的全站順序（第 N 天＝池子第 N 篇），所以已讀、心得都對得上；第 L+1 天起才是各自隨機。新使用者 `legacy = 0`。舊帳號第一次在沒有種子的新裝置登入時，會依雲端的已讀／心得與今天的天數自動算出 L。
- **心得知道自己寫的是哪一篇**：新心得存 `ref`（池子編號）、`wid`（作品代碼）、`title`／`titleZh`（篇名），顯示成「短篇小說《篇名》· 時間」。舊心得沒有這些欄位，顯示時依舊的全站順序（第 N 天就是第 N 篇）補上篇名，不需要改資料。
- 還沒上線的天數，「預定篇目」顯示的也是**這位使用者**自己的三篇。

### 每週例行工作（新增 30 天）要注意

流程不變：照下面「新增下一批」做 `todo` → 逐篇處理 → `build` → commit / push。只多三條規則：

1. **一次補齊整批 30 天**（第 31–60、61–90…）。`build` 只會公開 30 的倍數（半批的內容會建好檔案，但 `readyThrough` 停在上一個整批），因為洗牌是以 30 篇為一批，半批會指到還沒上線的篇目。
2. **已經公開的天數編號、順序不能改**（不要重新編號或搬動 `data/days/NNN.json`）。要換掉不合格的作品，只能在公開前用 `swap`。
3. 每個 `data/days/NNN.json` 的三篇仍要是小說、詩、散文各一，並帶 `id`（`build` 會自動寫入）。

## 資料結構

| 檔案 | 內容 |
|---|---|
| `data/progress.json` | `readyThrough`（上線到第幾天）、`nextDay`、`batchSize`、更新時間。網頁最先讀它。 |
| `data/days/NNN.json` | 池子第 NNN 號的完整內容（一篇小說、一首詩、一篇散文的原文、譯文、白話、出處、註）。只在需要時載入；哪個使用者的哪一天會用到哪一號，由各自的種子決定。 |
| `data/plan.json` | 1000 天 × 3 篇完整選目（作者、國家、語言、年代、原文出處、`status`: ready / planned）＋ `reserve` 備選。 |
| `data/plan/NN.json` | 每 100 天一份的輕量選目，用來顯示「尚未上線」那天的預定篇目。 |
| `content-src/days/NNN/` | 每篇的來源文字（原文、譯文、白話、meta），`build` 會把它轉成 `data/days/NNN.json`。 |
| `scripts/add_batch.py` | 批次工具（只用 Python 標準庫）。 |

選目原則：作者在 1956 年以前過世（公有領域）、每位作者最多約 15 篇、三類各 1000 篇、涵蓋 54 種語言、168 個國家／地區。第 1–7 天為最初的試讀版。

## 新增下一批（例如第 31–60 天）

```bash
python3 scripts/add_batch.py status              # 確認上線到第幾天
python3 scripts/add_batch.py todo --count 30     # 列出下一批 90 篇與原文連結，並建立 content-src/days/NNN/ 資料夾
```

逐篇處理（TYPE = story / poem / essay）：

1. **檢查**：作者卒於 1956 年以前；找得到可靠的公版原文；小說約 8000 字（詞）以內、散文能一次讀完（整本書、長篇論文要換掉）；`titleZh` 是否正確。
   不合格就換：`python3 scripts/add_batch.py swap DAY TYPE [reserve 的 ID]`（從 `reserve` 取同類作品）。
2. **原文** → `content-src/days/NNN/TYPE.orig.txt`：全文；段落之間空一行，詩一行一句、詩節之間空一行。清掉頁碼（如 `[p. 12]`）、註腳標記、`_斜體_` 底線、`--` 改成 `—`。
   常用來源：維基文庫（`https://LANG.wikisource.org/w/api.php?action=parse&page=…&prop=wikitext`）、古騰堡計畫、青空文庫。原文不是公版時可用公版英譯，並在 meta 註明。
3. **譯文**：
   - 外文 → `TYPE.zh.txt`，繁體中文、段落與原文一一對應。若有可查證的公版中譯（如魯迅、周作人的舊譯），可直接用並在 meta 的 `zhLabel` 註明出處；否則自譯，預設標示「本站譯文」。
   - 文言文／古典詩詞 → `TYPE.bh.txt`（白話翻譯）。
   - 現代中文作品不需要譯文。
4. **選填** `TYPE.meta.json`，覆寫 plan 裡的欄位，例如：
   ```json
   {"language": "英文（Maude 1906 年公版英譯；原文為俄文）", "zhLabel": "本站譯文（據 Maude 英譯）",
    "origLabel": "英譯", "note": "簡短背景或註解", "source": "https://…", "year": "1886"}
   ```
5. **建置**：`python3 scripts/add_batch.py build`
   — 資料不完整的天會被略過；`readyThrough` 只會推進到「連續完整」的最後一天。它會更新 `data/days/`、`plan.json` 的 status、`data/plan/` 與 `progress.json`。
6. 本機開 `python3 -m http.server` 檢查幾天，然後 `git add -A && git commit -m "Content: days 31-60" && git push`。GitHub Pages 約一分鐘後更新。

## 名著（整本古典小說）

首頁標題下方有「📚 名著」入口，連到 `classics/`（書目），每本書在 `classics/<書代號>/`。目前只有《水滸傳》（`classics/shuihu/`，一百二十回本，另含序、引首，共 122 個檔案）。

| 檔案 | 內容 |
|---|---|
| `classics/books.json` | 書目：每本書的 `id`、`title`、`author`、`edition`、`chapters`、`extra`、`path`。 |
| `classics/index.html` | 書目頁，讀 `books.json`。 |
| `classics/<書代號>/index.html` | 該書的目錄／閱讀頁；沒有參數時顯示目錄，`?c=<回代號>` 顯示那一回。內容由 `data-book` 指定書代號。 |
| `classics/<書代號>/toc.json` | 書名、版本、來源，以及 `chapters` 清單（依閱讀順序，每項 `id`、`title`）。 |
| `classics/<書代號>/ch/<回代號>.json` | 一回一個檔，開到才載入。`blocks` 依序為段落 `{t:"p", s}`、詩詞 `{t:"v", lines:[…]}`、小標 `{t:"h", s}`。 |
| `js/classics.js`、`css/classics.css` | 名著區共用的程式與樣式。配色、字級、用字沿用首頁存在 localStorage `bradbury-challenge-prototype-v1` 的設定；上次讀到的回數存在 `bradbury-classics-progress-v1`（只存在瀏覽器，不同步到帳號）。 |

新增另一本名著（例如 `<書代號>` = `sanguo`）：

1. 複製 `classics/shuihu/index.html` 成 `classics/sanguo/index.html`，把 `data-book="shuihu"` 和 `<title>` 改成新書。
2. 準備公有領域原文（例如中文維基文庫），去除 wiki 標記，每一回寫成 `classics/sanguo/ch/<回代號>.json`，格式同上；再寫 `classics/sanguo/toc.json`（`chapters` 依順序列出全部回目）。確認每一回都存在且不是空的。
3. 在 `classics/books.json` 的 `books` 加一筆，`path` 填 `sanguo/`。
4. 本機 `python3 -m http.server` 檢查後 commit、push。

### 白話（本站白話）

《水滸傳》閱讀頁有「原文／白話」切換。選擇記在 localStorage `bradbury-classics-baihua-v1`（和首頁設定分開，首頁存檔不會蓋掉）。網址也可以直接指定：`classics/shuihu/?c=001&v=bh` 開白話，`?c=001&v=orig` 開原文。

白話一回一個檔，放在 `classics/shuihu/bh/<回代號>.json`，只有切到白話、而且這一回有白話時才載入。格式和原文相同，另加 `"label": "本站白話"`。哪些回有白話，寫在 `toc.json` 的 `baihua` 陣列（目前是 `yinshou` 和 `001`–`010`）。目錄會在這些回目旁標「白話」。沒有白話的回，若讀者選了白話，會顯示原文，並註明白話目前只到第 10 回。

要再加一回白話（例如第 11 回）：

1. 只根據 `classics/shuihu/ch/011.json` 的公有領域原文翻譯，不要參考或抄錄既有的白話水滸版本。用臺灣慣用的現代白話，保留完整情節和對話，不要改寫成摘要。詩詞改成清楚的白話，或保留原詩並加一句白話說明。人名、綽號照舊。
2. 寫成 `classics/shuihu/bh/011.json`：`{"id":"011","label":"本站白話","blocks":[...]}`。段落數和每一段的類型（`p`／`v`／`h`）要和原文一致，方便對照有沒有漏段。
3. 把 `"011"` 加進 `classics/shuihu/toc.json` 的 `baihua` 陣列。
4. 若白話範圍變了，改 `js/classics.js` 裡「白話目前只有引首和第 1–10 回」這兩句提示。
5. 本機開閱讀頁，確認原文／白話切換、目錄標記、繁簡和手機寬度都正常，再 commit、push。

《水滸傳》的轉檔腳本在 repo 之外（下載維基文庫原始 wikitext 後只去標記，並逐字比對原文）。每週補天數的 `scripts/add_batch.py build` 只寫 `data/`，不會動到 `classics/`。

## 帳號與跨裝置同步（Supabase）

任何人都能註冊（電子郵件＋密碼）；不登入時一切照舊，只存在瀏覽器 localStorage。登入後同步：心得（含刪除與所對應的作品）、已讀進度、開始日期、閱讀設定（配色、字級、用字、順序）、每日抽選種子。

- **使用者看到的**：頁面最上方一列「未登入．資料只存在這個瀏覽器」＋「登入／註冊」按鈕；登入後變成「已登入：信箱．已同步（HH:MM）」＋「帳號」按鈕（立即同步、更改密碼、登出）。
- **合併規則**：每個項目（一則心得、一個已讀標記、一個設定）各自有修改時間，**最後修改者勝**。第一次登入時，這個瀏覽器原有的資料會和雲端合併（兩邊都不會丟）。離線時的修改先記在本機，恢復連線後自動送出。每 60 秒、回到分頁、恢復連線時會自動拉取其他裝置的修改。
- **登出**會清掉這個瀏覽器上的心得與進度（雲端保留，下次登入回來）；同一個瀏覽器換登入另一個帳號，也不會把前一個帳號的資料混進去。
- **程式**：`js/account.js`（登入介面＋同步，用到才載入）、`js/config.js`（公開的專案網址與 publishable key）、`js/vendor/supabase-js-2.120.0.js`（自帶、釘版本、無 CDN）；`js/app.js` 只提供一個很窄的 `window.BC` 介面。每批新內容（`add_batch.py`）完全不受影響。 更新 `js/` 或 `css/` 時，請一併改 `index.html` 裡樣式表與 `app.js` 的 `?v=`，避免瀏覽器或 GitHub Pages 快取到舊檔。動態載入的 `account.js`、OpenCC、Supabase 客戶端會沿用同一個版本號。
- **資料庫**：`supabase/schema.sql`（可重複執行）。只有一張表 `public.sync_items`（`user_id, kind, key, value jsonb, deleted, updated_at, synced_at`），RLS 全開，每個動作都限制 `auth.uid() = user_id`，`anon` 沒有任何權限；觸發器會擋掉過新的時間戳、單一使用者上限 20000 列、並在舊裝置遲到時保留較新的資料。`public.ping()` 是保活用的無害查詢。
- **金鑰**：`js/config.js` 裡的 publishable key 是公開的，沒有 RLS 放行就讀不到任何資料。Management API 的 access token 只放在 box 的 `/workspace/secrets/supabase.env`，**不要 commit**。

### 從零重建／還原

1. 建 Supabase 專案（免費即可），把專案網址與 publishable key 填進 `js/config.js`。
2. 執行 `scripts/sb.sh sql supabase/schema.sql`（需要 `SUPABASE_ACCESS_TOKEN` 與 `SUPABASE_PROJECT_REF`；也可以把 schema.sql 貼進 Dashboard 的 SQL Editor）。
3. Auth 設定（Dashboard → Authentication，或 Management API `PATCH /v1/projects/{ref}/config/auth`）：
   - Site URL：`https://handsomedcc.github.io/bradbury-challenge/`；Redirect URLs 加入同一個網址（含 `**`），並保留 Netlify 鏡像網址。可一行設定：`scripts/sb.sh auth-urls https://handsomedcc.github.io/bradbury-challenge/ https://bradbury1000.netlify.app`。
   - 密碼最短長度 8；關閉「Confirm email」（`mailer_autoconfirm: true`，註冊後立刻可用）；匿名登入關閉。
   - 洩漏密碼檢查（HIBP）需要 Pro 方案，免費版沒有。
4. 備份：Dashboard → Database → Backups（免費版沒有每日備份）；也可以隨時匯出資料：`scripts/sb.sh query "select * from public.sync_items"`。使用者的資料同時留在各自瀏覽器，登入時會自動補回雲端。
5. 保活：`.github/workflows/keepalive.yml` 每 3 天（UTC 03:17，每月 1、4、7…31 日）呼叫一次 `public.ping()`，也可在 Actions 頁面或用 `gh workflow run keepalive.yml` 手動執行；只用公開的 publishable key（從 `js/config.js` 讀），不需要任何 repo secret。推送 workflow 檔需要 gh token 有 `workflow` 權限（`gh auth refresh -s workflow`）。目的是避免免費專案閒置 1 週被暫停。被暫停時到 Dashboard 按 Restore 即可（資料保留）。注意：GitHub 對 60 天沒有任何 commit 的公開 repo 會自動停用排程工作流程；每週的內容更新 commit 會讓它保持啟用。

### 限制

- 內建寄信服務每小時只能寄 **2 封**（整個專案共用）。目前只有「忘記密碼」會寄信（註冊不需要驗證信）；若用量變大，需要接自己的 SMTP（Resend、Brevo 等）。
- 免費專案：500 MB 資料庫、5 萬月活躍使用者、閒置 1 週暫停（見保活）。
- 沒有「刪除帳號」按鈕；需要時可在 Dashboard → Authentication → Users 刪除（相關資料會一併刪除）。

## 版權原則

只收公有領域作品。中譯若不是公有領域，由本站自譯並標示「本站譯文」。

## 可讀性標準

五種配色文字對底色對比皆 ≥ 7:1（目前最低約 11:1），內文預設 19px、行高 1.85，手機優先，底部固定上一天／下一天。
