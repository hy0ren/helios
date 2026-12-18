"""Evaluate an openWakeWord model on held-out positives and long negative recordings.

usage: eval_wakeword.py <model.onnx> <positives_dir> <negatives_dir> [--threshold T] [--calibration]

Every .wav must be 16 kHz, mono, 16-bit PCM. Convert others first:
    ffmpeg -i in.m4a -ar 16000 -ac 1 -sample_fmt s16 out.wav
"""
import argparse
import math
import sys
import wave
from pathlib import Path

from listener import FRAME, RATE

FRAME_SECONDS = FRAME / RATE
REFRACTORY_SECONDS = 2.0          # one utterance can't count as several false accepts
TAIL_SECONDS = 1.0                # silence after a positive so the score can peak
SWEEP = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95]
PASS_ACCEPT, PASS_FA_PER_HOUR = 0.90, 0.5
MIN_POSITIVES, MIN_NEGATIVE_HOURS = 30, 3


def accepted(scores, threshold):
    return any(s >= threshold for s in scores)


def false_accepts(scores, threshold, refractory_frames):
    count, quiet_until = 0, 0
    for i, s in enumerate(scores):
        if i >= quiet_until and s >= threshold:
            count += 1
            quiet_until = i + refractory_frames
    return count


def evaluate(positives, negatives, threshold, frame_seconds=FRAME_SECONDS, refractory_seconds=REFRACTORY_SECONDS, negative_hours=None):
    """positives/negatives: lists of per-frame score lists. Returns (accept_rate, false_accepts_per_hour)."""
    if any(not 0 <= score <= 1 for group in (positives, negatives) for clip in group for score in clip):
        raise ValueError('invalid wake score, expected a probability between 0 and 1')
    refractory = max(1, round(refractory_seconds / frame_seconds))
    rate = sum(accepted(s, threshold) for s in positives) / len(positives)
    hours = negative_hours if negative_hours is not None else sum(len(s) for s in negatives) * frame_seconds / 3600
    fas = sum(false_accepts(s, threshold, refractory) for s in negatives)
    return rate, fas / hours


def sample_count(wav, path):
    if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (RATE, 1, 2):
        sys.exit(f'{path}: need 16 kHz mono 16-bit PCM, got {wav.getframerate()} Hz, '
                 f'{wav.getnchannels()} ch, {8 * wav.getsampwidth()}-bit. Convert with ffmpeg (see --help).')
    count = wav.getnframes()
    if not count:
        sys.exit(f'{path}: empty audio')
    return count


def wavs(folder):
    files = sorted(Path(folder).rglob('*.wav'))
    if not files:
        sys.exit(f'{folder}: no .wav files')
    return files


def scores(path, model, np, tail=0.0):
    model.reset()
    out = []
    with wave.open(str(path), 'rb') as wav:
        remaining = sample_count(wav, path)
        while remaining:
            samples = min(FRAME, remaining)
            block = wav.readframes(samples)
            if len(block) != 2 * samples:
                sys.exit(f'{path}: truncated audio')
            frame = np.frombuffer(block.ljust(FRAME * 2, b'\0'), dtype='<i2')
            out.append(max(model.predict(frame).values()))
            remaining -= samples
    silence = np.zeros(FRAME, dtype=np.int16)
    for _ in range(math.ceil(tail / FRAME_SECONDS)):
        out.append(max(model.predict(silence).values()))
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('model')
    parser.add_argument('positives_dir')
    parser.add_argument('negatives_dir')
    parser.add_argument('--threshold', type=float, default=0.5)
    parser.add_argument('--calibration', action='store_true', help='Sweep thresholds on separate calibration clips without reporting acceptance.')
    args = parser.parse_args()
    if not 0 < args.threshold <= 1:
        parser.error('--threshold must be greater than 0 and at most 1')

    positive_files, negative_files = wavs(args.positives_dir), wavs(args.negatives_dir)
    negative_samples = 0
    for path in negative_files:
        with wave.open(str(path), 'rb') as wav:
            negative_samples += sample_count(wav, path)
    hours = negative_samples / RATE / 3600
    if not args.calibration and (len(positive_files) < MIN_POSITIVES or hours < MIN_NEGATIVE_HOURS):
        parser.error('acceptance needs at least 30 positive clips and 3 hours of negative audio')

    import numpy as np
    from openwakeword.model import Model

    model = Model(wakeword_models=[args.model], inference_framework='onnx')

    positives = [scores(p, model, np, TAIL_SECONDS) for p in positive_files]
    negatives = [scores(p, model, np) for p in negative_files]
    print(f'{len(positives)} positives, {len(negatives)} negative files ({hours:.2f} h)')

    if args.calibration:
        print('\nCalibration only\nthreshold  true-accept  false/h')
        for threshold in sorted(set([args.threshold, *SWEEP])):
            rate, fa = evaluate(positives, negatives, threshold, negative_hours=hours)
            print(f'{threshold:9.2f}  {rate:10.1%}  {fa:7.2f}')
        return

    rate, fa = evaluate(positives, negatives, args.threshold, negative_hours=hours)
    ok = rate >= PASS_ACCEPT and fa <= PASS_FA_PER_HOUR
    print(f'threshold {args.threshold}: true accepts {rate:.1%}, false accepts {fa:.2f}/h -> {"PASS" if ok else "FAIL"}')
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
