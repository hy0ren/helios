"""split_sentences: chunking that lets playback start before the whole
utterance has been synthesized.

Run: python tests/test_speech_chunks.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from helios.core.voice import split_sentences


def test_empty_text_yields_nothing():
    assert split_sentences("") == []
    assert split_sentences("   ") == []


def test_single_sentence_is_one_chunk():
    assert split_sentences("Helios online and holding.") == ["Helios online and holding."]


def test_splits_on_sentence_ends():
    chunks = split_sentences(
        "The reactor is warm. Telemetry looks clean. Ready when you are."
    )
    assert chunks == [
        "The reactor is warm.",
        "Telemetry looks clean.",
        "Ready when you are.",
    ]


def test_short_lead_merges_forward():
    # "Done." alone would cost a whole `say` launch to speak one word, so it
    # rides along with the next sentence instead.
    chunks = split_sentences("Done. The branch is pushed and the tests are green.")
    assert chunks == ["Done. The branch is pushed and the tests are green."]


def test_first_chunk_stays_short_so_speech_starts_fast():
    # The whole point: chunk one must be small enough to synthesize quickly.
    text = " ".join(f"This is sentence number {i} of a long reply." for i in range(12))
    chunks = split_sentences(text)
    assert len(chunks) > 1
    assert len(chunks[0]) < 80


def test_question_and_exclamation_split():
    assert split_sentences("Which repo? I can open it for you now.") == [
        "Which repo?",
        "I can open it for you now.",
    ]


def test_no_text_is_lost():
    text = "Alpha bravo charlie. Delta echo foxtrot! Golf hotel india?"
    joined = " ".join(split_sentences(text))
    for word in text.replace(".", "").replace("!", "").replace("?", "").split():
        assert word in joined


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for fn in fns:
        fn()
        print(f"  ok  {fn.__name__}")
    print(f"\n{len(fns)} passed")
