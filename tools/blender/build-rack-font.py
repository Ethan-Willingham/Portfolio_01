"""Bake the rack sticker using the same unmodified Selawik TTF Unity loads."""
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = root / 'unity/OneShiftRackLab/Assets/Resources/RackLabFont.ttf'

# A small readable shelf-location sticker, shared by every cosmetic variant.
from PIL import Image, ImageDraw, ImageFont
image=Image.new('RGB',(256,64),'white')
draw=ImageDraw.Draw(image)
font=ImageFont.truetype(str(out),32)
draw.text((10,0),'A01-01',font=font,fill=(24,28,25))
bars='10110010101101100100111010010110011010100101'
for i,bar in enumerate(bars):
    if bar=='1': draw.rectangle((11+i*5,43,13+i*5,57),fill=(24,28,25))
texture=root/'unity/OneShiftRackLab/Assets/RackLab/Textures/rack-location-label.png'
texture.parent.mkdir(parents=True,exist_ok=True)
image.save(texture)
