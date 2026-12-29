"""python build.py : src.html -> prototype.html with the fonts, logo and cover thumbs inlined."""
import base64, pathlib
here = pathlib.Path(__file__).parent
root = here.parents[2]
b64 = lambda p: base64.b64encode((root / p).read_bytes()).decode()
face = lambda fam, f, w: f"@font-face{{font-family:'{fam}';src:url(data:font/woff2;base64,{b64('node_modules/' + f)}) format('woff2');font-weight:{w}}}"
h = '@fontsource-variable/heebo/files/heebo-%s-wght-normal.woff2'
bc = '@fontsource/barlow-condensed/files/barlow-condensed-latin-%s-normal.woff2'
fonts = face('Heebo', h % 'latin', '100 900') + face('Heebo', h % 'hebrew', '100 900') + face('Barlow Condensed', bc % '700', '700') + face('Barlow Condensed', bc % '800', '800')
img = ','.join(f'"{i}":"data:image/webp;base64,{b64(f"public/images/thumb/{i}.webp")}"' for i in (1, 2, 3))
img += f',"logo":"data:image/png;base64,{b64("public/brand/logo-transparent.png")}"'
out = (here / 'src.html').read_text('utf-8').replace('/*FONTS*/', fonts).replace('/*IMG*/{}', '{' + img + '}')
(here / 'prototype.html').write_text(out, 'utf-8')
print(round(len(out) / 1e6, 2), 'MB')
