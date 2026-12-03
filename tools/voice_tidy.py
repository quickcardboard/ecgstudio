#!/usr/bin/env python3
"""Tidy a voice memo for a promo: keep the given phrases, close the silences between them to set gaps, and clean the
voice (high-pass, gentle noise reduction, a little presence, compression, loudness to -14 LUFS).

  python3 tools/voice_tidy.py in.m4a out.wav '[[start, end, gap_after, at?], ...]'   (times in seconds of the input)

Each phrase's edges are found from the sound itself near the given times (the transcript's word times are often early
at the end of a phrase): the start is extended while the voice is clearly above the room noise; the end is followed
until the sound has died away (up to 0.6 s on, never into the next phrase), then 120 ms of air with a 60 ms fade, so
the last syllable is never clipped. 'at' (optional): the phrase starts at this output time if it can (to keep cues in
sync with a recorded video), else as soon as the previous phrase and a 0.2 s pause allow.
Prints the phrases' start times and lengths in the output (JSON), for captions and cues.
"""
import json, subprocess, sys
import numpy as np

SR = 48000

def load(path):
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', path, '-map', '0:a:0', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).copy()

def main():
    src, dst, spec = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
    x = load(src)
    hop = SR // 100   # 10 ms
    n = len(x) // hop
    db = 20 * np.log10(np.sqrt((x[:n * hop].reshape(n, hop) ** 2).mean(1)) + 1e-9)
    floor = np.percentile(db, 15)
    on = db > floor + 14   # speech above the room noise (breaths stay below): for the starts
    tail = db > floor + 5   # anything audible above the room noise: for the ends (the decay of the last syllable)
    out, starts, lens, fade_in, fade_out = [], [], [], int(0.01 * SR), int(0.06 * SR)
    pos = 0
    for i, ph in enumerate(spec):
        s, e, gap = ph[:3]
        at = ph[3] if len(ph) > 3 else None
        a, b = int(s * 100), int(e * 100)
        lo = int(spec[i - 1][1] * 100) if i else 0          # (never reach into the neighbours)
        hi = int(spec[i + 1][0] * 100) if i + 1 < len(spec) else n
        while a > lo and a > int(s * 100) - 15 and on[a - 1]: a -= 1
        while b < hi - 6 and b < int(e * 100) + 60 and tail[b:b + 5].any(): b += 1
        a = max(lo, a - 5); b = min(hi - 2, b + 12)         # (50 ms before, 120 ms of air after)
        seg = x[a * hop:b * hop].copy()
        seg[:fade_in] *= np.linspace(0, 1, fade_in); seg[-fade_out:] *= np.linspace(1, 0, fade_out)
        if at is not None:   # (wait for the cue, but never closer than 0.2 s to the phrase before)
            want = max(int(at * SR), pos + (int(0.2 * SR) if i else 0))
            out.append(np.zeros(want - pos, np.float32)); pos = want
        starts.append(round(pos / SR, 3)); lens.append(round(len(seg) / SR, 3))
        out.append(seg); pos += len(seg)
        if at is None or i + 1 == len(spec) or len(spec[i + 1]) < 4: out.append(np.zeros(int(gap * SR), np.float32)); pos += int(gap * SR)
    y = np.concatenate(out)
    tmp = dst + '.raw.f32'
    y.astype(np.float32).tofile(tmp)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', tmp, '-af',
                    'highpass=f=85,afftdn=nf=-28:nr=10,equalizer=f=3500:t=q:w=1.2:g=2.5,equalizer=f=250:t=q:w=1:g=-1.5,'
                    'acompressor=threshold=-20dB:ratio=3:attack=5:release=80:makeup=2,loudnorm=I=-14:TP=-1.5:LRA=7',
                    '-ar', str(SR), '-ac', '2', dst], check=True)
    subprocess.run(['rm', '-f', tmp])
    print(json.dumps({'starts': starts, 'lens': lens, 'length': round(len(y) / SR, 3)}))

if __name__ == '__main__':
    main()
