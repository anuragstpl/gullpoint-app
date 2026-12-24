# Keeper of Gull Point's icon: a red-and-white lighthouse throwing a yellow beam over the night sea.
import cairosvg

BG = "#0B1D33"

def art(scale=1.0, mono=False):
    s = scale
    X = lambda v: 512 + (v - 512) * s
    W = lambda v: v * s
    p = []
    if not mono:
        p.append(f'<path d="M{X(470)} {X(330)} L{X(1000)} {X(120)} L{X(1000)} {X(560)} Z" fill="#FFD45C" opacity="0.85"/>')
        p.append(f'<path d="M{X(0)} {X(820)} Q{X(260)} {X(780)} {X(512)} {X(820)} T{X(1024)} {X(820)} V{X(1024)} H{X(0)} Z" fill="#14365A"/>')
    tower = "#ffffff" if mono else "#F6EFD9"
    band = "#000000" if mono else "#C2402F"
    p.append(f'<path d="M{X(400)} {X(900)} L{X(436)} {X(380)} H{X(588)} L{X(624)} {X(900)} Z" fill="{tower}"/>')
    p.append(f'<path d="M{X(421)} {X(560)} H{X(603)} L{X(609)} {X(650)} H{X(415)} Z" fill="{band}"/>')
    p.append(f'<path d="M{X(409)} {X(740)} H{X(615)} L{X(620)} {X(830)} H{X(404)} Z" fill="{band}"/>')
    p.append(f'<rect x="{X(420)}" y="{X(350)}" width="{W(184)}" height="{W(36)}" fill="{"#ffffff" if mono else "#1D2B3C"}"/>')
    p.append(f'<rect x="{X(452)}" y="{X(260)}" width="{W(120)}" height="{W(92)}" fill="{"#ffffff" if mono else "#FFD45C"}"/>')
    p.append(f'<path d="M{X(430)} {X(262)} L{X(512)} {X(190)} L{X(594)} {X(262)} Z" fill="{"#ffffff" if mono else "#1D2B3C"}"/>')
    return "".join(p)

def svg(body, bg=None):
    b = f'<rect width="1024" height="1024" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">{b}{body}</svg>'

files = {"icon.svg": svg(art(1.0), BG), "icon-fg.svg": svg(art(0.7)), "icon-bg.svg": svg("", BG), "icon-mono.svg": svg(art(0.7, mono=True))}
for name, content in files.items():
    open(name, "w").write(content)
    cairosvg.svg2png(bytestring=content.encode(), write_to=name.replace(".svg", ".png"), output_width=1024, output_height=1024)
cairosvg.svg2png(bytestring=files["icon.svg"].encode(), write_to="play-icon-512.png", output_width=512, output_height=512)
print("ok")
