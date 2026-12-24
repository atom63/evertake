"""Where every block of the recorder goes, on the desktop (`d`) and on a phone (`m`): writes ../src/layout.json.

Both the renderer and the page read that file. Boxes are [centre x, centre z, width, height].
"""
import json
import math
from pathlib import Path

WIDTH, GAP = 15.6, 0.2


def layout(kind):
    if kind == 'd':  # four columns: the screen takes three, over a row of keys
        unit = 3.75
        x = [(c - 1.5) * (unit + GAP) for c in range(4)]
        z = [4.05 - r * (unit + GAP) for r in range(3)]
        boxes = {
            'screen': [x[1], (z[0] + z[1]) / 2, 3 * unit + 2 * GAP, 2 * unit + GAP],
            'counter': [x[3], z[0], unit, unit],
            'dial': [x[3], z[1], unit, unit],
            **{name: [x[i], z[2], unit, unit] for i, name in enumerate(('take', 'play', 'compare', 'post'))},
        }
        arm_height, angle, video_width = 1.6, 11, 10.8
    else:  # three columns, so the keys are large enough for a thumb
        unit = (WIDTH - 2 * GAP) / 3
        x = [(c - 1) * (unit + GAP) for c in range(3)]
        low = -12 + unit / 2
        high = low + unit + GAP
        screen_height = 9.9
        boxes = {
            'screen': [0, -12 + 2 * unit + 2 * GAP + screen_height / 2, WIDTH, screen_height],
            'counter': [x[0], high, unit, unit],
            'dial': [x[1], high, unit, unit],
            'take': [x[2], high, unit, unit],
            **{name: [x[i], low, unit, unit] for i, name in enumerate(('play', 'compare', 'post'))},
        }
        arm_height, angle, video_width = 2.0, 8, 14.72
    screen = boxes['screen']
    top, bottom = screen[1] + screen[3] / 2, boxes['post'][1] - unit / 2
    boxes['arm'] = [0, top + GAP + arm_height / 2, WIDTH, arm_height]
    arm_z = boxes['arm'][1]
    highest = arm_z + (WIDTH - arm_height / 2) * math.sin(math.radians(angle)) + arm_height / 2 + 0.15
    video_height = video_width * 9 / 16
    inset = 0.25 + (screen[2] - 0.5 - video_width) / 2
    return {
        'u': unit,
        't': boxes,
        'ang': angle,  # how far the arm stands open
        'pivot': [-WIDTH / 2 + arm_height / 2, arm_z],
        'video': [screen[0], top - inset - video_height / 2, video_width, video_height],
        'view': [-7.9, bottom - 0.1, 15.8, highest - bottom + 0.1],  # left, bottom, width, height of the picture
        'tick': [-WIDTH / 2 + arm_height * 1.5, 7.2, arm_z - arm_height * 0.36],  # the ruler: from x, to x, at z
    }


path = Path(__file__).parent.parent / 'src/layout.json'
path.write_text(json.dumps({kind: layout(kind) for kind in 'dm'}))
