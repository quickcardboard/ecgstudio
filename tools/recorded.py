"""What is recorded from the engine, and whether it still is the engine's (the author, 2026-12-28: an engine change reaches every product).
The simulator, Training's generator, the course, the clinic and the programmer are built from the same src/engine.js, so a build is all they
need; the recordings below are not. Each is stamped in src/recorded.json with the engine it was made from (comments aside); a build names the
ones made from an older engine.
  python3 tools/recorded.py               the list: up to date or older, and how to record each again
  python3 tools/recorded.py done <name>   after recording it again, or after its check has shown that nothing in it changed"""
import datetime, hashlib, json, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parent.parent
HEART, DEVICE = ('src/engine.js', 'src/anatomy.json', 'src/torso_limb.json'), ('src/device.js',)
# name: (what it is, the files it is made from, how to record it, what to check after)
RECORDED = {
    'normal': ('Compare with normal: the normal beat', HEART, 'node tools/normalbeats.js', 'node tools/normalcheck.js 0/3 (1/3, 2/3); a healthy row marked <<< = out of date'),
    'library': ('The ECG library: pictures and reads', HEART, 'node tools/seo_shots.js, then python3 tools/build.py', 'look at the pictures against their text (src/learn/topics.json)'),
    'strips': ('The course: strips', HEART, 'node tools/learn_strips.js', 'it stops at a strip that no longer matches its lesson; node tools/coursecheck.js "iPhone 13" 0/3 (1/3, 2/3)'),
    'final': ('The course: the 12-leads of the final test', HEART, 'node tools/learn_final.js, then tools/learn_final_pick.js (chosen by hand)', 'the hints and explanations against the new 12-leads'),
    'episodes': ('The programmer: stored episodes', HEART + DEVICE, 'node tools/clinic_episodes.js', 'node tools/clinic_strips.js; node tools/clinicplay.js'),
    'icd': ('The programmer: stored ICD episodes', HEART + DEVICE, 'node tools/clinic_icd.js', 'node tools/icdcheck.js; node tools/clinicplay.js'),
    'lvqrs': ('The programmer: paced QRS of the CRT vector test', HEART, 'node tools/lvqrs.js (~10 min)', 'node tools/crtcheck.js 0/2 (1/2)'),
}
def stamp(files, read=lambda f: (root / f).read_text()):
    h = hashlib.sha1()
    for f in files:
        t = read(f)
        if f.endswith('.js'): t = '\n'.join(x for x in (re.sub(r'(^|\s)//.*$', '', l).strip() for l in t.split('\n')) if x)   # (a comment is not a change)
        h.update(t.encode())
    return h.hexdigest()[:12]
STAMPS = root / 'src' / 'recorded.json'
def older():
    s = json.loads(STAMPS.read_text()); return [k for k, r in RECORDED.items() if s.get(k, {}).get('engine') != stamp(r[1])]
if __name__ == '__main__':
    if sys.argv[1:2] == ['done'] and sys.argv[2:] and all(k in RECORDED for k in sys.argv[2:]):
        s = json.loads(STAMPS.read_text())
        for k in sys.argv[2:]: s[k] = {'engine': stamp(RECORDED[k][1]), 'date': datetime.date.today().isoformat()}
        STAMPS.write_text(json.dumps(s, indent=1) + '\n')
    elif sys.argv[1:]: sys.exit(__doc__)
    old, s = older(), json.loads(STAMPS.read_text())
    for k, (what, _, how, check) in RECORDED.items():
        print(f"{'OLDER ' if k in old else 'ok    '} {k:9}{what}  (recorded {s.get(k, {}).get('date', '?')})" + (f'\n                 record: {how}\n                 check: {check}' if k in old else ''))
