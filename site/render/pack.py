"""Cuts the renders in out/ into the pictures the page asks for, in ../public/. Needs ImageMagick (`convert`)."""
import json
import subprocess
from pathlib import Path

HERE = Path(__file__).parent
OUT, PUBLIC = HERE / 'out', HERE.parent / 'public'
LAYOUT = json.loads((HERE.parent / 'src/layout.json').read_text())


def convert(source, *how, to):
    subprocess.run(['convert', OUT / source, *how, '-quality', '90', PUBLIC / to], check=True)


for kind, width in (('d', 1800), ('m', 1200)):
    left, bottom, view_width, view_height = LAYOUT[kind]['view']
    scale = width / view_width

    def cut(box):
        x, z, w, h = box
        across, down = (x - w / 2 - left) * scale, (bottom + view_height - z - h / 2) * scale
        return ['-crop', f'{round(w * scale)}x{round(h * scale)}+{round(across)}+{round(down)}', '+repage']

    for part in ('body', 'arm', 'press'):
        convert(f'{part}-{kind}.png', to=f'a/{part}-{kind}.webp')
    if kind == 'd':
        for name, box in LAYOUT['d']['t'].items():
            convert('arm-d.png' if name == 'arm' else 'mods.png', *cut(box), to=f'a/mod-{name}.webp')
for name in ('frame', 'cta', 'cta-press'):
    convert(f'{name}.png', to=f'a/{name}.webp')

convert('icon-light.png', '-resize', '1000', to='a/icon.webp')
convert('icon-dark.png', '-resize', '320', to='a/icon-dark.webp')
for size, name in ((512, 'icon-512'), (192, 'icon-192'), (180, 'apple-touch-icon')):
    convert('icon-light.png', '-resize', str(size), '-background', '#dcdcda', '-flatten', to=f'{name}.png')
