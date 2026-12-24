#!/usr/bin/env bash
# Every picture of the recorder: about 10 minutes on 4 cores. Needs `pip install bpy` and ImageMagick.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out
python layout.py
for kind in d m; do
  python recorder.py $kind out/body-$kind.png --part body
  python recorder.py $kind out/arm-$kind.png --part arm
  python recorder.py $kind out/press-$kind.png --part body --pressed
done
python recorder.py d out/mods.png --part body --no-plate
python recorder.py frame out/frame.png
python recorder.py cta out/cta.png
python recorder.py cta out/cta-press.png --pressed
python recorder.py icon out/icon-light.png --samples 48
python recorder.py icon out/icon-dark.png --dark --samples 48
python pack.py
