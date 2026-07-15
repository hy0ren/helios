import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import helios.core.hub_github as gh_mod


def fake_runner(responses):
    calls = []
    def run(args, cwd=None, timeout=8):
        calls.append(args)
        for key, (code, out) in responses.items():
            if key in " ".join(args):
                return code, out
        return 1, "no match"
    return run, calls


def setup_function(_fn):
    gh_mod._CACHE.clear()


def test_pr_summary_lists_open_prs():
    run, _ = fake_runner({
        "pr list": (0, '[{"number":12,"title":"Fix reactor glow"},{"number":9,"title":"Add badges"}]'),
    })
    s = gh_mod.pr_summary("/tmp/x", runner=run)
    assert "2 open" in s and "#12" in s and "Fix reactor glow" in s


def test_pr_summary_handles_none_and_errors():
    run, _ = fake_runner({"pr list": (0, "[]")})
    assert "no open" in gh_mod.pr_summary("/tmp/x", runner=run).lower()
    bad, _ = fake_runner({})
    assert gh_mod.pr_summary("/tmp/y", runner=bad) == ""


def test_ci_summary_reads_latest_run():
    run, _ = fake_runner({
        "run list": (0, '[{"conclusion":"success","displayTitle":"CI","headBranch":"main"}]'),
    })
    assert "passing" in gh_mod.ci_summary("/tmp/x", runner=run).lower()
    fail, _ = fake_runner({
        "run list": (0, '[{"conclusion":"failure","displayTitle":"CI","headBranch":"main"}]'),
    })
    assert "failing" in gh_mod.ci_summary("/tmp/z", runner=fail).lower()


def test_badge_combines_prs_and_ci():
    run, _ = fake_runner({
        "pr list": (0, '[{"number":1,"title":"t"}]'),
        "run list": (0, '[{"conclusion":"success"}]'),
    })
    assert gh_mod.badge("/tmp/x", runner=run) == "△1·✓"
    empty, _ = fake_runner({"pr list": (0, "[]"), "run list": (0, "[]")})
    assert gh_mod.badge("/tmp/y", runner=empty) == ""


def test_results_are_cached_per_path():
    run, calls = fake_runner({"pr list": (0, "[]")})
    gh_mod.pr_summary("/tmp/x", runner=run)
    gh_mod.pr_summary("/tmp/x", runner=run)
    assert len(calls) == 1
