# The Bradbury Challenge · 1000 天

每天一篇短篇小說、一首詩、一篇散文，連續 1000 天、3000 篇不重複，來自世界各地的公有領域作品；外文作品都附繁體中文譯文，文言作品附白話翻譯。純靜態網站（HTML / CSS / JS），沒有建置步驟。

- 網站：https://handsomedcc.github.io/bradbury-challenge/
- 本機預覽：`python3 -m http.server`，再開 http://localhost:8000/（要讀 JSON，不能直接雙擊 index.html）

## 怎麼運作

- **第 N 天**＝從你的開始日期（預設是第一次打開的那天，可在頁面上改）到今天（台北時間）的天數，最多 1000。
- 每天第一次打開會自動跳到「今天」；同一天重新整理會停在你剛才看的那天。
- 內容分批上線（每批 30 天）。今天的內容還沒上線時，頁面會顯示預定篇目，並可回到已上線的最後一天。
- 隨機模式只從已上線的天數抽，新的一批上線後會自動加入。
- 已讀、心得、開始日期、配色、字級、用字（繁／簡）都存在瀏覽器 localStorage（`bradbury-challenge-prototype-v1`），不會上傳。
- 「用字」可切換繁體／簡體（預設繁體）。選簡體時，介面、篇名、作者、中譯、白話，以及文言或現代中文原文會在瀏覽器裡轉成簡體；英、日、俄等外文原文不改。心得只存你寫下的原文，切換用字不會改寫它。轉換用本站自備的 OpenCC `js/opencc-t2cn.js`（約 70 KB），只在第一次選簡體時載入，之後新增的批次不必另做簡體檔。

## 資料結構

| 檔案 | 內容 |
|---|---|
| `data/progress.json` | `readyThrough`（上線到第幾天）、`nextDay`、`batchSize`、更新時間。網頁最先讀它。 |
| `data/days/NNN.json` | 第 NNN 天完整內容（三篇的原文、譯文、白話、出處、註）。只在需要時載入。 |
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

## 版權原則

只收公有領域作品。中譯若不是公有領域，由本站自譯並標示「本站譯文」。

## 可讀性標準

五種配色文字對底色對比皆 ≥ 7:1（目前最低約 11:1），內文預設 19px、行高 1.85，手機優先，底部固定上一天／下一天。
