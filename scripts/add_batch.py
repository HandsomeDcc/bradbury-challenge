#!/usr/bin/env python3
"""The Bradbury Challenge：每批新增內容的工具（只用 Python 標準庫）。

用法（在 repo 根目錄執行）：
  python3 scripts/add_batch.py status                 # 看目前上線到第幾天、下一批從哪天開始
  python3 scripts/add_batch.py todo [--count 30]      # 列出下一批要做的作品，並建立 content-src/days/NNN/ 骨架
  python3 scripts/add_batch.py swap DAY TYPE [ID]     # 某篇不合格（太長、找不到公版原文…）時，用 reserve 同類作品替換
  python3 scripts/add_batch.py build                  # 把 content-src 轉成 data/days/NNN.json，更新 plan.json 與 progress.json（只公開整批 30 天）
  python3 scripts/add_batch.py split-plan             # 重新產生 data/plan/NN.json（輕量預告用，build 會自動跑）

content-src/days/NNN/ 每篇作品（TYPE = story / poem / essay）：
  TYPE.orig.txt   必要：公版原文（或公版英譯）全文；段落之間空一行，詩每行一行
  TYPE.zh.txt     外文作品的繁體中文譯文（段落對應原文）
  TYPE.bh.txt     文言文 / 古典詩詞的白話翻譯
  TYPE.meta.json  選填：覆寫 plan 的欄位，例如
                  {"language": "英文（Maude 1906 年公版英譯；原文為俄文）",
                   "zhLabel": "本站譯文（據 Maude 英譯）", "origLabel": "英譯",
                   "note": "…", "source": "https://…"}
"""
import json, os, re, sys, datetime, glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAN = os.path.join(ROOT, "data", "plan.json")
PROGRESS = os.path.join(ROOT, "data", "progress.json")
DAYS_DIR = os.path.join(ROOT, "data", "days")
PLAN_DIR = os.path.join(ROOT, "data", "plan")
SRC = os.path.join(ROOT, "content-src", "days")
TYPES = ["story", "poem", "essay"]
LANG_LABEL = {"zh": "中文", "en": "英文", "ja": "日文", "de": "德文", "fr": "法文", "ru": "俄文", "es": "西班牙文",
              "it": "義大利文", "pt": "葡萄牙文", "grc": "古希臘文", "la": "拉丁文"}


def now_taipei():
    return datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).strftime("%Y-%m-%d %H:%M GMT+8")


def jload(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def jsave(p, obj, compact=False):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        if compact:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(obj, f, ensure_ascii=False, indent=1)
        f.write("\n")


def ready_through(plan):
    n = 0
    for d in plan["days"]:
        if d["day"] == n + 1 and d.get("status") == "ready" and os.path.exists(os.path.join(DAYS_DIR, "%03d.json" % d["day"])):
            n = d["day"]
        else:
            break
    return n


def published_through(plan):
    """網站實際公開到第幾天：只公開「整批」（30 的倍數；最後一批到 1000 為止）。
    每個使用者的小說／詩／散文是各自把每 30 篇一批洗牌後抽選的，所以一批必須一次補齊，
    不能只公開半批，否則洗牌結果會指到還沒上線的篇目。已公開的篇目編號也不能再改。"""
    r = ready_through(plan)
    if r >= 1000:
        return 1000
    return r - r % 30


def write_progress(plan):
    r = published_through(plan)
    prog = {"readyThrough": r, "nextDay": r + 1 if r < 1000 else None, "total": 1000,
            "batchSize": 30, "updated": now_taipei()}
    jsave(PROGRESS, prog)
    return prog


def split_plan(plan):
    os.makedirs(PLAN_DIR, exist_ok=True)
    keep = ("type", "title", "titleZh", "author", "authorZh", "country", "year")
    for c in range(10):
        days = [{"day": d["day"], "status": d.get("status"),
                 "works": [{k: w.get(k) for k in keep} for w in d["works"]]}
                for d in plan["days"][c * 100:(c + 1) * 100]]
        jsave(os.path.join(PLAN_DIR, "%02d.json" % (c + 1)), {"days": days}, compact=True)


def all_ids(plan):
    return {w["id"] for d in plan["days"] for w in d["works"]}


def cmd_status(plan):
    prog = write_progress(plan)
    print("已上線：第 1–%d 天；下一批從第 %s 天開始。" % (prog["readyThrough"], prog["nextDay"]))
    if ready_through(plan) != prog["readyThrough"]:
        print("注意：已建置到第 %d 天，但只有整批（30 的倍數）才會公開；請補齊這一批。" % ready_through(plan))
    print("reserve 剩餘：" + "、".join("%s %d" % (t, len(plan["reserve"][t])) for t in TYPES))


def cmd_todo(plan, count):
    start = ready_through(plan) + 1
    for d in plan["days"][start - 1:start - 1 + count]:
        folder = os.path.join(SRC, "%03d" % d["day"])
        os.makedirs(folder, exist_ok=True)
        print("\n第 %d 天" % d["day"])
        for w in d["works"]:
            have = os.path.exists(os.path.join(folder, w["type"] + ".orig.txt"))
            print("  [%s] %-5s %s｜%s — %s（%s, %s, %s）\n        %s %s" % (
                "x" if have else " ", w["type"], w["title"], w.get("titleZh"), w["author"], w["country"],
                w.get("year"), w.get("lang"), w.get("sourceType"), w.get("source")))


def cmd_swap(plan, day, typ, rid=None):
    used = all_ids(plan)
    pool = plan["reserve"][typ]
    cand = None
    for i, r in enumerate(pool):
        if r["id"] in used:
            continue
        if rid is None or r["id"] == rid:
            cand = pool.pop(i)
            break
    if not cand:
        sys.exit("reserve 裡找不到可用的 %s" % (rid or typ))
    d = plan["days"][day - 1]
    for i, w in enumerate(d["works"]):
        if w["type"] == typ:
            plan.setdefault("rejected", []).append(dict(w, rejectedOnDay=day, rejectedAt=now_taipei()))
            d["works"][i] = cand
            jsave(PLAN, plan)
            print("第 %d 天 %s：%s → %s（%s）" % (day, typ, w["title"], cand["title"], cand["author"]))
            return
    sys.exit("找不到第 %d 天的 %s" % (day, typ))


def read_txt(p):
    if not os.path.exists(p):
        return None
    t = open(p, encoding="utf-8").read().replace("\r", "").strip()
    return t or None


def cmd_build(plan):
    built = []
    for folder in sorted(glob.glob(os.path.join(SRC, "[0-9][0-9][0-9]"))):
        n = int(os.path.basename(folder))
        d = plan["days"][n - 1]
        works = []
        for w in d["works"]:
            t = w["type"]
            orig = read_txt(os.path.join(folder, t + ".orig.txt"))
            if not orig:
                works = None
                break
            meta = jload(os.path.join(folder, t + ".meta.json")) if os.path.exists(os.path.join(folder, t + ".meta.json")) else {}
            author = w["author"] if not w.get("authorZh") or w["authorZh"] == w["author"] else "%s（%s）" % (w["authorZh"], w["author"])
            lang = LANG_LABEL.get(w.get("lang"), w.get("languageZh") or w.get("lang"))
            work = {"kind": t, "id": w["id"], "title": w["title"], "titleZh": w.get("titleZh"), "author": author,
                    "country": w["country"], "year": str(w.get("year") or ""), "language": lang + "（原文）",
                    "source": w.get("source"), "text": orig}
            zh = read_txt(os.path.join(folder, t + ".zh.txt"))
            bh = read_txt(os.path.join(folder, t + ".bh.txt"))
            if zh:
                work["textZh"] = zh
                work["zhLabel"] = "本站譯文"
                work["origLabel"] = lang
            if bh:
                work["baihua"] = bh
            work.update({k: v for k, v in meta.items() if v is not None})
            if w.get("lang") not in ("zh", "lzh") and not zh:
                print("警告：第 %d 天 %s 是外文卻沒有 %s.zh.txt" % (n, t, t))
            works.append(work)
        if not works:
            print("第 %d 天資料不完整，略過" % n)
            continue
        jsave(os.path.join(DAYS_DIR, "%03d.json" % n), {"day": n, "works": works}, compact=True)
        d["status"] = "ready"
        built.append(n)
    jsave(PLAN, plan)
    split_plan(plan)
    prog = write_progress(plan)
    print("已建置 %d 天；上線到第 %d 天。" % (len(built), prog["readyThrough"]))


def main():
    plan = jload(PLAN)
    a = sys.argv[1:]
    if not a or a[0] == "status":
        cmd_status(plan)
    elif a[0] == "todo":
        cmd_todo(plan, int(a[a.index("--count") + 1]) if "--count" in a else 30)
    elif a[0] == "swap":
        cmd_swap(plan, int(a[1]), a[2], a[3] if len(a) > 3 else None)
    elif a[0] == "build":
        cmd_build(plan)
    elif a[0] == "split-plan":
        split_plan(plan)
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
