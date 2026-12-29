"""Builds the standalone prototype files: python build.py <screenshots dir> (fonts from node_modules, SIL OFL)."""
import base64, io, pathlib, sys
from PIL import Image

here = pathlib.Path(__file__).parent
root = here.parents[2]
shots_dir = pathlib.Path(sys.argv[1])

def b64(data): return base64.b64encode(data).decode()

def font(family, file, weight):
    data = (root / 'node_modules' / file).read_bytes()
    return f"@font-face{{font-family:'{family}';src:url(data:font/woff2;base64,{b64(data)}) format('woff2');font-weight:{weight};font-display:swap}}"

heebo = '@fontsource-variable/heebo/files/heebo-%s-wght-normal.woff2'
barlow = '@fontsource/barlow-condensed/files/barlow-condensed-latin-%s-normal.woff2'
fonts = ''.join([font('Heebo', heebo % 'latin', '100 900'), font('Heebo', heebo % 'hebrew', '100 900'),
                 font('Barlow Condensed', barlow % '700', '700'), font('Barlow Condensed', barlow % '800', '800')])

def shot(name):
    im = Image.open(shots_dir / f'{name}.png').convert('RGB')
    im.thumbnail((1100, 1100) if 'desktop' in name else (460, 1000))
    out = io.BytesIO(); im.save(out, 'JPEG', quality=78)
    return 'data:image/jpeg;base64,' + b64(out.getvalue())

themes = ['', '-dark', '-contrast']
looks = ('classic', 'modern')
names = [f'{l}-{n}{t}' for l in looks for n in ('list', 'menu-schedule', 'setup-schedule', 'setup-edit') for t in themes]
names += [f'{l}-{n}-desktop' for l in looks for n in ('list', 'menu-schedule')]

def read(f): return (here / 'src' / f).read_text('utf-8')

html = read('index.html')
for mark, text in (('/*FONTS*/', fonts), ('/*CSS*/', read('shared.css') + read('cards.css') + read('schedule.css') + read('refined.css')),
                   ('/*SHELL*/', read('shared.js')), ('/*SCREENS*/', read('cards.js') + read('refined.js') + read('schedule.js'))):
    html = html.replace(mark, text)
html = html.replace('/*SHOTS*/{}', '{' + ','.join(f'"{n}":"{shot(n)}"' for n in names) + ',"logo":"data:image/png;base64,' + b64((root / 'public/brand/icon.png').read_bytes()) + '"}')
(here / 'preview.html').write_text(html, 'utf-8')
print('preview.html', round(len(html.encode()) / 1e6, 2), 'MB')
