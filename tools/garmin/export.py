#!/usr/bin/env python3
"""Garmin Connect export for the Helios brain (brain/src/connectors/garmin.ts).

Reads {"email": ..., "password": ...} on stdin (never argv or env), prints JSON on stdout:
  {"activities": [{"id", "sport", "start" (UTC ISO), "distM", "durS", "metrics": {...}}],
   "days": [{"date", "hrv", "sleepMin", "bodyBattery", "trainingLoad"}]}
On failure prints one line for Daniel on stderr (the brain shows it) and exits non-zero.

Setup (Daniel's step):  python3 -m venv tools/garmin/.venv && tools/garmin/.venv/bin/pip install -r tools/garmin/requirements.txt
Session tokens are cached in ~/.garminconnect so Garmin isn't asked for a password (or MFA) on every run.
"""
import argparse, datetime as dt, json, os, sys

SPORT = {"running": "Run", "trail_running": "Run", "treadmill_running": "Run", "track_running": "Run",
         "cycling": "Bike", "road_biking": "Bike", "indoor_cycling": "Bike", "gravel_cycling": "Bike", "mountain_biking": "Bike", "virtual_ride": "Bike",
         "lap_swimming": "Swim", "open_water_swimming": "Swim"}
TOKENS = os.path.expanduser("~/.garminconnect")


def fail(msg):
    print(msg, file=sys.stderr)
    sys.exit(2)


def tighten_tokens():
    if not os.path.isdir(TOKENS):
        return
    try:
        os.chmod(TOKENS, 0o700)
        for name in os.listdir(TOKENS):
            p = os.path.join(TOKENS, name)
            if os.path.isfile(p) and not os.path.islink(p):
                os.chmod(p, 0o600)
    except OSError:
        pass


def is_auth_error(exc):
    name = type(exc).__name__.lower()
    if "auth" in name or "login" in name:
        return True
    resp = getattr(exc, "response", None)
    return getattr(resp, "status_code", None) in (401, 403)


def main():
    os.umask(0o077)
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=14)
    days = max(1, min(ap.parse_args().days, 90))
    try:
        login = json.load(sys.stdin)
        email, password = login["email"], login["password"]
    except Exception:
        fail("The .env secret GARMIN must be {\"email\":..., \"password\":...}")
    try:
        from garminconnect import Garmin
    except ImportError:
        fail("garminconnect is not installed: see tools/garmin/requirements.txt")
    try:
        g = Garmin(email, password)
        try:
            g.login(TOKENS)
            tighten_tokens()
        except Exception:
            g.login()
            try:
                g.garth.dump(TOKENS)
                tighten_tokens()
            except Exception:
                pass
    except Exception as e:
        fail(f"Login failed: {type(e).__name__}")

    api_calls = 0
    api_errors = 0
    last_error = None

    def safe(fn, *a):
        nonlocal api_calls, api_errors, last_error
        api_calls += 1
        try:
            return fn(*a)
        except Exception as e:
            if is_auth_error(e):
                fail(f"Garmin auth failed: {type(e).__name__}")
            api_errors += 1
            last_error = type(e).__name__
            return None

    today = dt.date.today()
    start = today - dt.timedelta(days=days - 1)
    acts = []
    for a in safe(g.get_activities_by_date, start.isoformat(), today.isoformat()) or []:
        gmt = a.get("startTimeGMT")
        if not a.get("activityId") or not gmt:
            continue
        metrics = {k: v for k, v in {"trainingLoad": a.get("activityTrainingLoad"), "avgHr": a.get("averageHR"),
                                     "aerobicTE": a.get("aerobicTrainingEffect")}.items() if isinstance(v, (int, float))}
        acts.append({"id": str(a["activityId"]), "sport": SPORT.get((a.get("activityType") or {}).get("typeKey"), "Other"),
                     "start": gmt.replace(" ", "T") + "Z", "distM": a.get("distance") or 0, "durS": a.get("duration") or 0, "metrics": metrics})

    out_days = []
    for i in range(days):
        d = (start + dt.timedelta(days=i)).isoformat()
        hrv = ((safe(g.get_hrv_data, d) or {}).get("hrvSummary") or {}).get("lastNightAvg")
        sleep = ((safe(g.get_sleep_data, d) or {}).get("dailySleepDTO") or {}).get("sleepTimeSeconds")
        bb = safe(g.get_body_battery, d) or []
        levels = [v[1] for day in bb for v in (day.get("bodyBatteryValuesArray") or []) if isinstance(v, list) and len(v) > 1 and isinstance(v[1], (int, float))]
        status = safe(g.get_training_status, d) or {}
        load = None
        for dev in ((status.get("mostRecentTrainingLoadBalance") or {}).get("metricsTrainingLoadBalanceDTOMap") or {}).values():
            load = (dev.get("monthlyLoadAerobicLow") or 0) + (dev.get("monthlyLoadAerobicHigh") or 0) + (dev.get("monthlyLoadAnaerobic") or 0)
        row = {"date": d, "hrv": hrv, "sleepMin": round(sleep / 60) if sleep else None, "bodyBattery": max(levels) if levels else None, "trainingLoad": load}
        out_days.append({k: v for k, v in row.items() if v is not None})

    if api_calls > 0 and api_errors == api_calls:
        fail(f"Garmin export failed: {last_error}")

    json.dump({"activities": acts, "days": out_days}, sys.stdout)


if __name__ == "__main__":
    main()
