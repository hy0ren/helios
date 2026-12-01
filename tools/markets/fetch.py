#!/usr/bin/env python3
"""Candles for one Yahoo symbol, through yfinance. Usage: fetch.py SYMBOL day|5d|1mo|90d|1y|5y. Prints JSON on stdout."""
import json
import math
import socket
import sys

import yfinance as yf


def clean_json(obj):
    if isinstance(obj, float):
        return obj if math.isfinite(obj) else None
    if isinstance(obj, list):
        return [clean_json(v) for v in obj]
    if isinstance(obj, dict):
        return {k: clean_json(v) for k, v in obj.items()}
    return obj


def clip_wicks(rows):
    """Yahoo sometimes prints a high or low far outside the bars around it. Pull only that wick back to the body."""
    top, bottom = rows[["Open", "Close"]].max(axis=1), rows[["Open", "Close"]].min(axis=1)
    typical = (rows["High"] - rows["Low"]).rolling(21, center=True, min_periods=5).median()
    limit = (6 * typical).clip(lower=0.005 * rows["Close"])
    return rows.assign(High=rows["High"].mask(rows["High"] - top > limit, top), Low=rows["Low"].mask(bottom - rows["Low"] > limit, bottom))


def main() -> None:
    socket.setdefaulttimeout(20)
    symbol, span = sys.argv[1:3]
    period, interval = {"day": ("5d", "5m"), "5d": ("5d", "15m"), "1mo": ("1mo", "1h"), "90d": ("6mo", "1d"), "1y": ("1y", "1d"), "5y": ("5y", "1wk")}[span]
    rows = yf.Ticker(symbol).history(period=period, interval=interval, auto_adjust=False).dropna(subset=["Open", "High", "Low", "Close"])
    if span in ("day", "5d", "1mo"):
        rows = clip_wicks(rows)
    session = span == "day" and not symbol.endswith("-USD")   # coins never close, so their day is the last 24 hours
    if span == "day" and not session:
        rows = rows.tail(288)
    days = [stamp.date() for stamp in rows.index]
    latest = days[-1] if days else None
    keep = [d == latest for d in days] if session else [True] * len(days)
    earlier = [float(close) for close, d in zip(rows["Close"], days) if d != latest] if session else []
    candles = [{"t": int(stamp.timestamp() * 1000), "o": float(r.Open), "h": float(r.High), "l": float(r.Low), "c": float(r.Close), "v": int(r.Volume) if isinstance(r.Volume, (int, float)) and math.isfinite(r.Volume) else None} for (stamp, r), wanted in zip(rows.iterrows(), keep) if wanted]
    shown = candles[-90:] if span == "90d" else candles
    prior = (earlier[-1] if earlier else None) if session else (shown[0]["o"] if shown else None)
    print(json.dumps(clean_json({"candles": shown, "prior": prior}), allow_nan=False))


if __name__ == "__main__":
    main()
