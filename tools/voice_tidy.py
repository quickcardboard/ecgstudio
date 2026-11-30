#!/usr/bin/env python3
"""Tidy a voice memo for a promo: keep the given phrases, close the silences between them to set gaps, and clean the
voice (high-pass, gentle noise reduction, a little presence, compression, loudness to -14 LUFS).

  python3 tools/voice_tidy.py in.m4a out.wav '[[start, end, gap_after], ...]'      (times in seconds of the input)

Each phrase's edges are found from the sound itself near the given times (the transcript's word times can be off by a
tenth of a second): extended while the level stays above the noise floor, then padded a little, with 10 ms fades.
Prints the phrases' start times in the output (JSON), for captions and cues.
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
    on = db > floor + 14   # speech above the room noise (breaths stay below)
    out, starts, fade = [], [], int(0.01 * SR)
    for i, (s, e, gap) in enumerate(spec):
        a, b = int(s * 100), int(e * 100)
        lo = int(spec[i - 1][1] * 100) if i else 0          # (never reach into the neighbours)
        hi = int(spec[i + 1][0] * 100) if i + 1 < len(spec) else n
        while a > lo and a > int(s * 100) - 15 and on[a - 1]: a -= 1
        while b < hi - 1 and b < int(e * 100) + 20 and on[b]: b += 1
        a = max(lo, a - 5); b = min(hi, b + 8)              # (50 ms before, 80 ms after)
        seg = x[a * hop:b * hop].copy()
        seg[:fade] *= np.linspace(0, 1, fade); seg[-fade:] *= np.linspace(1, 0, fade)
        starts.append(round(sum(len(p) for p in out) / SR, 3))
        out.append(seg); out.append(np.zeros(int(gap * SR), np.float32))
    y = np.concatenate(out)
    tmp = dst + '.raw.f32'
    y.astype(np.float32).tofile(tmp)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', tmp, '-af',
                    'highpass=f=85,afftdn=nf=-28:nr=10,equalizer=f=3500:t=q:w=1.2:g=2.5,equalizer=f=250:t=q:w=1:g=-1.5,'
                    'acompressor=threshold=-20dB:ratio=3:attack=5:release=80:makeup=2,loudnorm=I=-14:TP=-1.5:LRA=7',
                    '-ar', str(SR), '-ac', '2', dst], check=True)
    subprocess.run(['rm', '-f', tmp])
    print(json.dumps({'starts': starts, 'length': round(len(y) / SR, 3)}))

if __name__ == '__main__':
    main()
