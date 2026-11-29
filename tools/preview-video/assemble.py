#!/usr/bin/env python3
"""Cut the rendered shots into the CrazyGames preview video.

usage: assemble.py L|P out.mp4 [crf]
- first frame is the store cover (CrazyGames: "use your static cover as the opening frame")
- real-time gameplay only (no speed-up), no audio track, 30 fps, <= 20 s
"""
import subprocess, sys, os, json

ORI = sys.argv[1]
OUT = sys.argv[2]
CRF = sys.argv[3] if len(sys.argv) > 3 else '18'
HERE = os.path.dirname(os.path.abspath(__file__))
CLIPS = os.environ.get('CLIPS') or os.path.join(HERE, 'out', ORI)
W, H = (1920, 1080) if ORI == 'L' else (1080, 1620)
COVER = os.path.join(HERE, '..', '..', 'covers') + '/' + ('cover-landscape-1920x1080.png' if ORI == 'L' else 'cover-portrait-800x1200.png')

# (clip, start, duration, transition INTO this clip, transition length)
SEQ = [
    ('cover', 0, 0.62, None, 0),
    ('yank', 0.0, 4.40, 'fade', 0.22),
    ('cut', 0.05, 2.05, 'fadewhite', 0.14),
    ('ribs', 0.0, 2.00, 'slideleft', 0.16),
    ('defib', 0.05, 1.95, 'fadewhite', 0.12),
    ('laser', 0.05, 2.30, 'circleopen', 0.20),
    ('bugs', 0.0, 1.95, 'slideup', 0.16),
    ('swap', 0.0, 3.10, 'fadewhite', 0.14),
    ('swap', 3.00, 2.00, 'fade', 0.12),   # report card (landscape: punched in)
]
ZOOM_LAST = 1.32 if ORI == 'L' else 1.0
HOLD_END = 0.35  # freeze the 3-star report card a moment longer

args = ['ffmpeg', '-loglevel', 'error', '-y']
for name, ss, dur, _, _ in SEQ:
    if name == 'cover':
        args += ['-loop', '1', '-framerate', '30', '-t', f'{dur:.3f}', '-i', COVER]
    else:
        args += ['-ss', f'{ss:.3f}', '-t', f'{dur:.3f}', '-i', os.path.join(CLIPS, f'{name}.mp4')]

f = []
for i, (name, ss, dur, _, _) in enumerate(SEQ):
    last = i == len(SEQ) - 1
    extra = f',tpad=stop_mode=clone:stop_duration={HOLD_END}' if last else ''
    crop = f'crop=iw/{ZOOM_LAST}:ih/{ZOOM_LAST},' if last and ZOOM_LAST != 1.0 else ''
    f.append(f'[{i}:v]{crop}scale={W}:{H}:flags=lanczos,setsar=1,fps=30,format=yuv420p,settb=AVTB{extra}[v{i}]')
cur = 'v0'
t = SEQ[0][2]
for i in range(1, len(SEQ)):
    name, ss, dur, tr, tl = SEQ[i]
    off = t - tl
    nxt = f'x{i}'
    f.append(f'[{cur}][v{i}]xfade=transition={tr}:duration={tl}:offset={off:.3f}[{nxt}]')
    cur = nxt
    t = off + dur + (HOLD_END if i == len(SEQ) - 1 else 0)
f.append(f'[{cur}]format=yuv420p[out]')
args += ['-filter_complex', ';'.join(f), '-map', '[out]', '-an', '-r', '30',
         '-c:v', 'libx264', '-preset', 'slow', '-crf', CRF, '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT]
print(f'expected duration {t:.2f}s')
subprocess.run(args, check=True)
probe = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration,size:stream=width,height,r_frame_rate,codec_type', '-of', 'json', OUT], capture_output=True, text=True).stdout
print(json.dumps(json.loads(probe)))
