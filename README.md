# The Bradbury Challenge

每天一篇短篇小說、一首詩、一篇散文，世界各國，繁體中文。純靜態網站（HTML / CSS / JS），沒有建置步驟。

- 網站：https://handsomedcc.github.io/bradbury-challenge/
- 作品資料：`data/works.json`
- 本機預覽：`python3 -m http.server`，再開 http://localhost:8000/（不能直接雙擊 index.html，因為要讀 JSON）

## 增加作品（朝 1000 天擴充）

在 `data/works.json` 的 `days` 陣列後面加一天即可，程式會自動算出天數、進度、隨機順序。

```json
{
  "day": 8,
  "works": [
    { "kind": "story", "title": "…", "author": "…", "country": "…", "year": "…", "language": "…",
      "source": "…", "text": "原文", "textZh": "繁體中譯（外文作品必填）",
      "zhLabel": "本站譯文 或 公有領域譯本出處", "origLabel": "原文 / English",
      "note": "選填說明", "baihua": "選填，文言文的白話說明" },
    { "kind": "poem", "…": "…" },
    { "kind": "essay", "…": "…" }
  ]
}
```

每天固定三篇，順序是小說、詩、散文。`day` 要依序遞增。

## 版權原則

只收公有領域作品（維基文庫、古騰堡計畫）。中譯若不是公有領域，由本站自譯並標示「本站譯文」。

## 可讀性標準

五種配色文字對底色對比皆 ≥ 11:1，內文預設 19px、行高 1.85，手機優先，底部固定上一天 / 下一天。
