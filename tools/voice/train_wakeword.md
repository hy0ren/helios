# Training the "Helios" wake word

Result: `tools/voice/helios.onnx`, a custom [openWakeWord](https://github.com/dscripka/openWakeWord) model, plus a `wakeThreshold` that meets the pass bar below. Until it exists, the listener fails closed and wake stays off (`wakeWord: false`).

Never commit a placeholder or a renamed stock model as `helios.onnx`.

## Pass bar

On recordings the model never saw during training:

- at least **90% true accepts** on 30 recordings of Daniel saying "Helios"
- at most **0.5 false accepts per hour** on 3 hours or more of Studio TV, music and room noise

## 1. Record the evaluation sets

All recordings go under `tools/voice/recordings/`, which is in `.gitignore`. They are Daniel's voice and his home: never commit them, and keep them out of the training run.

```
tools/voice/recordings/
  positives/   30 clips, "Helios" once each, 1–3 s
  negatives/   3 h or more in total, any number of files
```

- **Positives:** record at the Studio, on the mic the listener uses. Vary distance (desk, across the room), volume, pace and tone ("Helios", "Helios, brief me", tired, half-turned away). One take per file, about 0.5 s of silence before the word.
- **Negatives:** ordinary evenings at the Studio, no one saying "Helios": TV and films with dialogue, music with vocals, a podcast, cooking, typing and the HVAC. At least 3 h in total, ideally more than one session.
- Format: 16 kHz, mono, 16-bit PCM WAV. `eval_wakeword.py` refuses anything else. Convert with:
  `ffmpeg -i in.m4a -ar 16000 -ac 1 -sample_fmt s16 out.wav`

## 2. Set up the evaluator and check the harness

```
python3.12 -m venv ~/.venvs/oww && source ~/.venvs/oww/bin/activate
pip install openwakeword==0.6.0 onnxruntime
python -c "import openwakeword.utils as u; u.download_models()"   # feature models + stock wake words
```

Run the stock "hey jarvis" model on separate calibration clips to check the harness. Expect a low true-accept rate for "Helios".

```
python tools/voice/eval_wakeword.py \
  "$(python -c 'import openwakeword,os;print(os.path.join(os.path.dirname(openwakeword.__file__),"resources/models/hey_jarvis_v0.1.onnx"))')" \
  tools/voice/recordings/calibration-positives tools/voice/recordings/calibration-negatives --calibration
```

## 3. Train with openWakeWord's synthetic-speech pipeline

openWakeWord trains from synthetic speech (Piper TTS generating thousands of "Helios" clips), not from Daniel's recordings. Use the upstream notebook `notebooks/automatic_model_training.ipynb`, run in Google Colab with a GPU (about an hour) or on a Linux box with an NVIDIA GPU. The simpler Colab linked from the openWakeWord README works too, with fewer knobs.

The notebook:

1. Clones `rhasspy/piper-sample-generator` and downloads `en_US-libritts_r-medium.pt`, clones `dscripka/openwakeword` and `pip install -e` it, and installs its pinned training dependencies.
2. Downloads training data: MIT room impulse responses, an AudioSet shard and Free Music Archive (background noise), the ACAV100M precomputed negative features (`openwakeword_features_ACAV100M_2000_hrs_16bit.npy`) and `validation_set_features.npy` (false-positive validation).
3. Writes `my_model.yaml`. Set:
   ```yaml
   target_phrase: ["helios"]
   model_name: helios
   n_samples: 20000          # notebook default is 1000; several thousand at least
   n_samples_val: 2000
   steps: 50000
   target_false_positives_per_hour: 0.2
   rir_paths: ["./mit_rirs"]
   ```
   If the TTS mispronounces it, add spellings to `target_phrase` (for example `"hee lee ohs"`) and listen to a few generated clips before training.
4. Runs the three stages:
   ```
   python openwakeword/openwakeword/train.py --training_config my_model.yaml --generate_clips
   python openwakeword/openwakeword/train.py --training_config my_model.yaml --augment_clips
   python openwakeword/openwakeword/train.py --training_config my_model.yaml --train_model
   ```
5. Writes `my_custom_model/helios.onnx` (and a `.tflite`). Copy the `.onnx` to `tools/voice/helios.onnx`. The listener uses ONNX; ignore the `.tflite`.

## 4. Pick a threshold, then evaluate

Use the training validation set or separate calibration recordings to pick a threshold. Add `--calibration` and supply those recording directories to see the threshold sweep. Freeze your chosen threshold before running on the held-out Studio recordings.

```
python tools/voice/eval_wakeword.py tools/voice/helios.onnx \
  tools/voice/recordings/positives tools/voice/recordings/negatives --threshold 0.5
```

The acceptance run requires at least 30 positive clips and three hours of negative audio. It prints the true-accept rate and false accepts per hour at the frozen `--threshold` and exits 0 if both targets pass. Each positive counts if any 80 ms frame reaches the threshold. Negative triggers within 2 s of each other count once. Calibration prints metrics without reporting acceptance.

If acceptance fails, adjust the model or threshold using calibration. Collect a new held-out set for the next acceptance run.

- too many false accepts: add the Studio negatives' sound types (not the eval files themselves) to `background_paths`, raise `n_samples`, and retrain
- too few true accepts: fix the pronunciation in `target_phrase`, add spellings, and retrain

## 5. Turn it on

In the vault, `Helios/System/Voice.md` frontmatter:

```yaml
wakeWord: true
wakeThreshold: 0.6   # the threshold chosen in step 4
```

Keep the model and all recordings on the Studio. See [operator setup](../../docs/phase-7-setup.md) for listener activation.
