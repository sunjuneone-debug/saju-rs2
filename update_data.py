"""점수와 업종을 새로 받아 data.js 를 다시 만듭니다.   실행: python update_data.py
(점수는 사이트가 열릴 때도 최신 것을 스스로 찾아봅니다. 이 파일은 저장본과 업종 목록용이에요.)"""
import html, json, re, sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import FinanceDataReader as fdr
import requests

HERE = Path(__file__).parent
BASE = "https://dalinaum.github.io/rs/rs/{:%Y/%m/%d}/kospi-rs.html"


def latest_scores():
    day = datetime.now(timezone(timedelta(hours=9)))
    for _ in range(21):
        url = BASE.format(day)
        r = requests.get(url, timeout=30)
        if r.ok:
            r.encoding = "utf-8"
            return f"{day:%Y-%m-%d}", url, r.text
        if r.status_code != 404:
            r.raise_for_status()
        day -= timedelta(days=1)
    sys.exit("최근 3주 안에 올라온 코스피 점수를 찾지 못했어요.")


def parse(page):
    table = page[page.index("<table"):page.index("</table>")]
    rows = []
    for tr in re.findall(r"<tr>(.*?)</tr>", table, re.S):
        c = [html.unescape(re.sub(r"<[^>]+>", "", x)).strip() for x in re.findall(r"<td>(.*?)</td>", tr, re.S)]
        if len(c) == 6:
            rows.append([c[0], c[1], c[3], c[4], int(re.match(r"\d+", c[5])[0])])
    return rows


date, url, page = latest_scores()
rows = parse(page)
assert len(rows) > 500, f"점수표 모양이 바뀐 것 같아요 ({len(rows)}줄)"

desc = fdr.StockListing("KRX-DESC")
desc = desc[(desc["Market"] == "KOSPI") & desc["Industry"].notna()]
sectors = dict(zip(desc["Code"], desc["Industry"].str.strip()))

src = (HERE / "mapping.js").read_text(encoding="utf-8")
mapped = [i for e in json.loads(src[src.index("= {") + 2:].rstrip().rstrip(";")).values() for i in e["industries"]]
dup = {i for i in mapped if mapped.count(i) > 1}
missing = set(sectors.values()) - set(mapped)
if dup: print("두 번 들어간 업종:", dup)
if missing: print("mapping.js 에 짝이 없는 업종:", missing)
print("이름이 안 맞는 업종:", set(mapped) - set(sectors.values()) or "없음")
print("업종을 못 찾은 종목:", [r[1] for r in rows if r[0] not in sectors and r[0][:5] + "0" not in sectors] or "없음")

data = {"date": date, "url": url, "rows": rows, "sectors": sectors}
(HERE / "data.js").write_text("window.SNAPSHOT = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
print(f"{date} 기준 {len(rows)}종목, 업종 {len(sectors)}개 저장")
