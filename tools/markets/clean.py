"""Shared by fetch.py and research.py."""
import math


def clean_json(obj):
    """NaN and infinity aren't JSON: print them as null."""
    if isinstance(obj, float):
        return obj if math.isfinite(obj) else None
    if isinstance(obj, list):
        return [clean_json(v) for v in obj]
    if isinstance(obj, dict):
        return {k: clean_json(v) for k, v in obj.items()}
    return obj
