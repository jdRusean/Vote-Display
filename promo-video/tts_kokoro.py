"""Synthesizes vo-lines.json offline with Kokoro (Apache-2.0) into build/vo/lineN.wav (24 kHz mono)."""
import json
import os
import sys

import soundfile as sf
from kokoro_onnx import Kokoro

ROOT = os.path.dirname(os.path.abspath(__file__))
VOICE = sys.argv[1] if len(sys.argv) > 1 else 'af_heart'
SPEED = float(sys.argv[2]) if len(sys.argv) > 2 else 0.94

kokoro = Kokoro(os.path.join(ROOT, 'models', 'kokoro-v1.0.onnx'), os.path.join(ROOT, 'models', 'voices-v1.0.bin'))
out = os.path.join(ROOT, 'build', 'vo')
os.makedirs(out, exist_ok=True)
for i, line in enumerate(json.load(open(os.path.join(ROOT, 'vo-lines.json'), encoding='utf-8'))):
    samples, rate = kokoro.create(line, voice=VOICE, speed=SPEED, lang='en-us')
    sf.write(os.path.join(out, f'line{i}.wav'), samples, rate)
    print(i, f'{len(samples) / rate:.2f}s')
