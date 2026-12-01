#!/usr/bin/env python3
"""Yahoo research through yfinance. Usage: research.py search (query on stdin) | board SYM[|Name],... | profile SYM | consensus SYM[|Name],... Prints JSON on stdout."""
import json
import math
import socket
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import yfinance as yf


def clean_json(obj):
    if isinstance(obj, float):
        return obj if math.isfinite(obj) else None
    if isinstance(obj, list):
        return [clean_json(v) for v in obj]
    if isinstance(obj, dict):
        return {k: clean_json(v) for k, v in obj.items()}
    return obj


def num(x):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) or math.isinf(x) else x


def day(x):
    if isinstance(x, (list, tuple)):
        x = x[0] if x else None
    return None if x is None or str(x) in ("NaT", "nan") else str(x)[:10]


def safe(fn, default):
    try:
        out = fn()
        return default if out is None else out
    except Exception:
        return default


def pairs(arg):
    return [(p.split("|", 1) + [None])[:2] for p in arg.split(",") if p]


def search():
    query = sys.stdin.read(256).strip()[:64]
    if not query:
        return {"results": []}
    quotes = yf.Search(query, max_results=8, news_count=0).quotes
    return {"results": [{"symbol": q["symbol"], "name": q.get("shortname") or q.get("longname") or q["symbol"], "type": q.get("quoteType"), "exchange": q.get("exchDisp")} for q in quotes if q.get("symbol")]}


def board(arg):
    items = pairs(arg)
    if not items:
        return {"rows": []}
    data = yf.download([s for s, _ in items], period="3mo", interval="1d", group_by="ticker", threads=True, progress=False)
    rows = []
    for symbol, name in items:
        closes = safe(lambda: [c for c in (num(v) for v in data[symbol]["Close"]) if c is not None], [])
        if not closes:
            continue
        price = closes[-1]
        prev = closes[-2] if len(closes) > 1 else None
        rows.append({"symbol": symbol, "name": name or symbol, "price": price, "change": price - prev if prev else None, "pct": (price / prev - 1) * 100 if prev else None, "currency": None, "points": closes})
    return {"rows": rows}


def upside(target, price):
    return (target / price - 1) * 100 if target and price else None


def price_of(info):
    return num(info.get("currentPrice") if info.get("currentPrice") is not None else info.get("regularMarketPrice"))


def rating(info):
    key = info.get("recommendationKey")
    return None if key in (None, "none") else key


def consensus(arg):
    rows, failed, items = [], 0, pairs(arg)
    for symbol, name in items:
        try:
            info = yf.Ticker(symbol).info
        except Exception as e:
            print(f"{symbol}: {e}", file=sys.stderr)
            failed += 1
            continue
        if not info.get("quoteType"):
            continue
        price, target = price_of(info), num(info.get("targetMeanPrice"))
        rows.append({"symbol": symbol, "name": name or symbol, "price": price, "rating": rating(info), "ratingMean": num(info.get("recommendationMean")), "analysts": num(info.get("numberOfAnalystOpinions")), "targetMean": target, "upsidePct": upside(target, price)})
    if items and failed == len(items):
        sys.exit(1)
    return {"rows": rows}


def profile(symbol):
    t = yf.Ticker(symbol)
    info = t.info  # a failure here must exit 1, not look like an unknown symbol
    if not info.get("quoteType"):
        sys.exit(3)
    price, equity = price_of(info), info["quoteType"] == "EQUITY"
    covered = equity and rating(info)
    pick = lambda *keys: next((v for k in keys if info.get(k) is not None and (v := num(info[k])) is not None), None)

    def counts():
        row = t.recommendations_summary.set_index("period").loc["0m"]
        return {k: int(row[k]) for k in ("strongBuy", "buy", "hold", "sell", "strongSell")}

    def actions():
        df = t.upgrades_downgrades.sort_index(ascending=False).head(12)
        return [{"date": day(i), "firm": r.get("Firm"), "action": r.get("Action"), "from": r.get("FromGrade"), "to": r.get("ToGrade"), "target": num(r.get("currentPriceTarget")) or None} for i, r in df.iterrows()]

    def estimates():
        return [{"period": str(i), "avg": num(r.get("avg")), "low": num(r.get("low")), "high": num(r.get("high")), "analysts": num(r.get("numberOfAnalysts")), "growth": num(r.get("growth"))} for i, r in t.earnings_estimate.iterrows()]

    def financials():
        df = t.income_stmt
        cell = lambda col, row: num(df.loc[row, col]) if row in df.index else None
        return [{"year": col.year, "revenue": cell(col, "Total Revenue"), "netIncome": cell(col, "Net Income"), "eps": cell(col, "Diluted EPS")} for col in list(df.columns)[:4]]

    def calendar():
        out = t.calendar
        return out if isinstance(out, dict) else {}

    def news():
        out = []
        for item in t.news[:8]:
            c = item.get("content", item)
            out.append({"title": c.get("title"), "publisher": (c.get("provider") or {}).get("displayName"), "url": (c.get("canonicalUrl") or {}).get("url"), "date": c.get("pubDate")})
        return out

    # Yahoo answers these with 404s for anything but a stock, so only news is asked for the rest
    jobs = {"news": (news, [])}
    if equity:
        jobs.update(actions=(actions, []), estimates=(estimates, []), calendar=(calendar, {}), financials=(financials, []))
    if covered:
        jobs.update(targets=(lambda: t.analyst_price_targets, {}), counts=(counts, {k: None for k in ("strongBuy", "buy", "hold", "sell", "strongSell")}))
    pool = ThreadPoolExecutor(6)
    running = {name: (pool.submit(safe, fn, default), default) for name, (fn, default) in jobs.items()}
    got = {}
    deadline = time.monotonic() + 25
    for name, (job, default) in running.items():
        try:
            got[name] = job.result(timeout=max(0.1, deadline - time.monotonic()))
        except Exception:
            got[name] = default
    pool.shutdown(wait=False, cancel_futures=True)
    cal = got.get("calendar", {})

    cons = None
    if covered:
        pt = got["targets"]
        mean = num(pt.get("mean")) or num(info.get("targetMeanPrice"))
        cons = {"rating": rating(info), "ratingMean": num(info.get("recommendationMean")), "analysts": num(info.get("numberOfAnalystOpinions")), "targetMean": mean,
                "targetMedian": num(pt.get("median")) or num(info.get("targetMedianPrice")), "targetHigh": num(pt.get("high")) or num(info.get("targetHighPrice")), "targetLow": num(pt.get("low")) or num(info.get("targetLowPrice")),
                "price": price, "upsidePct": upside(mean, price), "counts": got["counts"]}

    return {"symbol": symbol, "name": info.get("longName") or info.get("shortName") or symbol, "type": info["quoteType"], "currency": info.get("currency"), "exchange": info.get("exchange"),
            "sector": info.get("sector"), "industry": info.get("industry"), "summary": info.get("longBusinessSummary"),
            "stats": {"marketCap": pick("marketCap"), "pe": pick("trailingPE"), "forwardPe": pick("forwardPE"), "eps": pick("trailingEps"), "dividendYield": pick("dividendYield"), "beta": pick("beta"),
                      "high52": pick("fiftyTwoWeekHigh"), "low52": pick("fiftyTwoWeekLow"), "avgVolume": pick("averageVolume"), "volume": pick("volume", "regularMarketVolume"),
                      "open": pick("open", "regularMarketOpen"), "prevClose": pick("previousClose", "regularMarketPreviousClose"), "dayHigh": pick("dayHigh", "regularMarketDayHigh"),
                      "dayLow": pick("dayLow", "regularMarketDayLow"), "totalAssets": pick("totalAssets")},
            "consensus": cons, "actions": got.get("actions", []), "estimates": got.get("estimates", []),
            "calendar": {"earningsDate": day(cal.get("Earnings Date")), "exDividend": day(cal.get("Ex-Dividend Date")), "dividendDate": day(cal.get("Dividend Date"))},
            "financials": got.get("financials", []), "news": got["news"]}


def main() -> None:
    socket.setdefaulttimeout(20)
    cmd, *rest = sys.argv[1:]
    out = {"search": lambda: search(), "board": lambda: board(rest[0]), "profile": lambda: profile(rest[0]), "consensus": lambda: consensus(rest[0])}[cmd]()
    print(json.dumps(clean_json(out), allow_nan=False))


if __name__ == "__main__":
    main()
