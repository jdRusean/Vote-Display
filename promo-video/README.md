# Vote Stream Studio showcase video

`Vote Stream Studio Showcase.mp4`: 48.5 s, 1920×1080, 60 fps, with motion blur (4 samples per frame), H.264 + AAC, voiceover around −16 LUFS.

Everything is generated on this PC:
- **Narration:** [Kokoro](https://github.com/thewh1teagle/kokoro-onnx), an offline voice model under the Apache-2.0 license. The voice is `af_heart` at speed 0.94. The model files are in `models/`.
- **Music and sound effects:** synthesized in `audio.py`, with no samples.
- **Characters and gameplay:** Kael, Aria, Mira, Juno and the gameplay scene are original stand-ins.

| File | Role |
| --- | --- |
| `vo-lines.json` | Voiceover script, one line per entry |
| `tts_kokoro.py` | Synthesizes the script into `build/vo/lineN.wav` |
| `timeline.json` | Shared timing: voiceover starts, clicks, paste/connect, vote arrivals, leader change |
| `scene.html` | The whole animation; `render(t)` draws any moment. Scene timings are in the `T` object and the `CAM`/`CUR` keyframes |
| `render.cjs` | Electron renderer, frame by frame (with motion blur) into ffmpeg |
| `audio.py` | Music, sound effects, voiceover placement, voice-aware ducking, mix |

## Rebuild

Run these from the `promo-video` folder.

1. Synthesize the voice (the arguments are voice and speed):

   ```powershell
   python tts_kokoro.py af_heart 0.94
   ```

2. Trim the silence and resample each line to 48 kHz (`trim0.wav` …):

   ```powershell
   Get-ChildItem build\vo\line*.wav | ForEach-Object { ffmpeg -y -v error -i $_.FullName -af "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,aresample=48000" -ac 1 -c:a pcm_s16le ($_.FullName -replace 'line','trim') }
   ```

3. Render the frames. Add `--samples 1` for a fast draft without motion blur:

   ```powershell
   ..\node_modules\electron\dist\electron.exe render.cjs --samples 4
   ```

4. Build the music, effects and mix:

   ```powershell
   python audio.py
   ```

5. Combine picture and sound:

   ```powershell
   ffmpeg -y -i build\video.mp4 -i build\mix.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -af "loudnorm=I=-16:TP=-1.5:LRA=11" -shortest -movflags +faststart "Vote Stream Studio Showcase.mp4"
   ```

To check single frames, run `render.cjs --stills 10.4,28.6` (writes `build/stills`). If you change the wording, the line lengths change, so shift `timeline.json` and the `T`, `CAM` and `CUR` timings in `scene.html` to match.
