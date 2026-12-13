#!/usr/bin/env python3
"""The nine brand-book pages of the Plepic design system: Foundations, Type,
Voice, The mark, Layout, Motion, Components, The author page and Title page.

Everything a rule can be read off is pulled from css/styles.css, index.html
and training/index.html at build time, so no page restates a value the
repository owns. Token usage notes come from USAGE in build.py, their one home.
The build stops unless the mark is 22 facets, the hinge partition is 11/11
and exactly two facet slots are swapped.

design-system/build.py runs this file with USAGE in its globals. It writes
plain HTML pages to design-system/build/boards/; build.py turns each into a
showcase page and a Markdown section. Ligatures are off on every page,
because JetBrains Mono ligates a double hyphen into one long dash.
"""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "design-system" / "build" / "boards"
OUT.mkdir(parents=True, exist_ok=True)
CSS = (ROOT / "css" / "styles.css").read_text()
INDEX = (ROOT / "index.html").read_text()
TRAINING = (ROOT / "training" / "index.html").read_text()


# --- values lifted from the stylesheet, never typed twice -------------------
def token(name):
    m = re.search(r"^\s*" + re.escape(name) + r":\s*(.+?);", CSS, re.M)
    if not m:
        raise SystemExit("missing token " + name)
    return m.group(1).strip()


# Same pattern as scripts/check-claims.mjs: copy read off a page never carries a volatile value here.
CLAIM_PAT = re.compile(r"(€[0-9][0-9.,]*|[0-9][0-9.,]* ?€|&euro;|[0-9][0-9.,]* ?EUR|[0-9][0-9.,]*%|"
                       r"20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]|[0-9]+\.[0-9]+\.20[0-9][0-9])")


def no_claims(label, text):
    if CLAIM_PAT.search(text):
        raise SystemExit("%s carries a volatile value: %s" % (label, CLAIM_PAT.search(text).group(0)))
    return text


def css_rule(selector, prop):
    m = re.search(r"^" + re.escape(selector) + r"\s*\{([^}]*)\}", CSS, re.M)
    if not m:
        raise SystemExit("missing rule " + selector)
    return prop_of(m.group(1), prop, selector)


def prop_of(body, prop, label):
    v = re.search(r"(?:^|[;\s])" + re.escape(prop) + r":\s*([^;]+);", body)
    if not v:
        raise SystemExit("missing %s in %s" % (prop, label))
    return v.group(1).strip()


def top_rules(*prefixes):
    """The stylesheet's own top-level rules for these selectors, so a specimen renders as the site does."""
    found = re.findall(r"^(?:" + "|".join(re.escape(p) for p in prefixes) + r")[^{}]*\{[^}]*\}", CSS, re.M)
    if not found:
        raise SystemExit("no rules for " + ", ".join(prefixes))
    return "\n".join(found) + "\n"


def cap(value):
    m = re.fullmatch(r"(?:clamp|min)\((.+),\s*([^,]+)\)", value)
    return m.group(2).strip() if m else value


# The Book's page values: the title scale, the chapter rhythm.
TITLE_SCALE = token("--title")
_TITLE_RULE = re.search(r"^\.title-page h1,\n\.closing-section h2 \{([^}]*)\}", CSS, re.M).group(1)
GRID_COLS = int(re.search(r"^\.book-grid \{[^}]*repeat\((\d+),", CSS, re.M).group(1))
MARGIN_COLS = int(css_rule(".chapter-num", "grid-column").split("/")[1]) - 1

MARK = re.search(r'<svg class="mark-flat".*?</svg>', INDEX, re.S).group(0)
if MARK.count("<polygon") != 22:
    raise SystemExit("mark geometry is not 22 facets")

# The hinge partition: a facet belongs to the wing its first point sits on, about the viewBox's midline.
VIEWBOX = re.search(r'viewBox="0 0 ([0-9.]+) ([0-9.]+)"', MARK)
VB_W, VB_H = float(VIEWBOX.group(1)), float(VIEWBOX.group(2))
AXIS = VB_W / 2
_polys = re.findall(r'<polygon[^>]*/>', MARK)
_left = [p for p in _polys if float(re.search(r'points="([0-9.]+),', p).group(1)) < AXIS]
_right = [p for p in _polys if float(re.search(r'points="([0-9.]+),', p).group(1)) > AXIS]
if len(_left) != 11 or len(_right) != 11:
    raise SystemExit("hinge partition is not 11/11: %d/%d" % (len(_left), len(_right)))
_core = re.findall(r'<(?:path|circle)[^>]*/>', MARK)

TOKEN_NAMES = [
    "--green-vivid", "--green-brand", "--green-dark", "--green-light", "--green-surface",
    "--accent", "--bg", "--bg-alt", "--surface",
    "--text", "--text-2", "--text-3", "--border", "--error",
    "--font-display", "--font-body", "--font-mono",
    "--fs-body", "--fs-body-lg", "--fs-h2", "--fs-h3", "--fs-h4", "--fs-faq-q",
    "--rounded-sm", "--rounded-md", "--rounded-lg", "--rounded-2xl", "--rounded-pill",
    "--space-xs", "--space-sm", "--space-md", "--space-lg", "--space-xl",
    "--space-2xl", "--space-3xl", "--space-4xl",
    "--card-shadow-hover", "--photo-grade",
    "--dur-fast", "--dur-base", "--dur-settle", "--dur-entrance",
    "--ease-settle", "--ease-calm", "--header-height",
    "--pm", "--gutter", "--chapter-h", "--rule",
    "--transition-fast",
    "--breath-period", "--breath-open", "--breath-offset", "--breath-bob",
    "--wingbeat-dur", "--wingbeat-open",
]
T = {n: token(n) for n in TOKEN_NAMES}


def use(name):
    return USAGE[name.lstrip("-")]


# The facet colour law, read off the geometry: the build stops if the number of swapped slots changes.
FACET_NAME = {T["--green-dark"]: "DK", T["--green-brand"]: "B", T["--green-vivid"]: "V"}


def _facet(poly):
    return FACET_NAME[re.search(r'fill="([^"]+)"', poly).group(1)]


SLOTS = [(i, _facet(l), _facet(r)) for i, (l, r) in enumerate(zip(_left, _right))]
SWAPS = [i for i, l, r in SLOTS if l != r]
if len(SWAPS) != 2:
    raise SystemExit("expected 2 swapped facet slots, found %d: %s" % (len(SWAPS), SWAPS))

BASE = """    :root {
%s
    }
    * { box-sizing: border-box; font-variant-ligatures: none; }
    body { margin: 0; background: var(--bg); color: var(--text);
           font-family: var(--font-body); font-weight: 400;
           -webkit-font-smoothing: antialiased; }
    .board { padding: 56px 64px; }
    .eyebrow { font-family: var(--font-mono); font-size: 9.5px; line-height: normal;
               letter-spacing: 0.16em; text-transform: uppercase; color: var(--text-3);
               margin: 0 0 10px; }
    .board > h1 { font-family: var(--font-display); font-weight: 700; font-size: 2.6rem;
                  line-height: 1.15; letter-spacing: -0.01em; margin: 0 0 10px; }
    .lede { font-size: 1.05rem; line-height: 1.6; color: var(--text-2);
            max-width: 62ch; margin: 0 0 40px; }
    h2.sec { font-family: var(--font-display); font-weight: 700; font-size: 1.25rem;
             line-height: 1.15; margin: 0 0 4px; }
    .sec-note { font-size: 0.9rem; line-height: 1.5; color: var(--text-3);
                margin: 0 0 18px; max-width: 68ch; }
    .mono { font-family: var(--font-mono); font-size: 0.92em; }
    hr.rule { border: 0; border-top: 1px solid var(--border); margin: 40px 0 32px; }
    .canon { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px;
             border-top: 1.5px solid var(--text); padding-top: 16px; }
    .canon h3 { font-family: var(--font-display); font-weight: 700; font-size: 1rem; margin: 0 0 6px; }
    .canon p { font-size: 0.88rem; line-height: 1.55; color: var(--text-2); margin: 0; }
    .kv { display: grid; grid-template-columns: 150px 1fr; gap: 16px; padding: 11px 0;
          border-top: 1px solid var(--border); }
    .kv b { font-family: var(--font-display); font-weight: 700; font-size: 0.95rem; color: var(--text); }
    .kv span { font-size: 0.88rem; line-height: 1.5; color: var(--text-2); }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: 0 48px; }
    .cap { font-family: var(--font-mono); font-size: 9.5px; letter-spacing: 0.16em;
           text-transform: uppercase; color: var(--text-3); margin: 12px 0 0; }
    .slot { display: inline-block; padding: 0.2rem 0.6rem;
            outline: 1px dashed var(--accent); outline-offset: -1px;
            font-family: var(--font-mono); font-size: 0.72rem; letter-spacing: 0.04em;
            color: var(--accent); }
""" % "\n".join("      %s: %s;" % (k, v) for k, v in T.items())


def page(body, extra_css=""):
    return ("<!doctype html>\n<html lang=\"en\">\n<head><meta charset=\"utf-8\">\n"
            "<style>\n" + BASE + extra_css + "</style>\n</head>\n<body>\n" + body + "\n</body>\n</html>\n")


def head(title, lede):
    return ('  <div class="board">\n    <p class="eyebrow">Plepic &middot; Design system</p>\n'
            '    <h1>%s</h1>\n    <p class="lede">%s</p>\n' % (title, lede))


def kv(rows):
    return "".join('    <div class="kv"><b>%s</b><span>%s</span></div>\n' % r for r in rows)


def canon(rows):
    return ('    <div class="canon">\n' + "".join('      <div><h3>%s</h3><p>%s</p></div>\n' % r for r in rows)
            + "    </div>\n")


# --- Foundations ------------------------------------------------------------
# One ramp, lightest to darkest, then the accent after a break: it is not a step on the ramp.
BRAND = ["--green-surface", "--green-light", "--green-vivid", "--green-brand", "--green-dark"]
NEUTRALS = ["--bg", "--bg-alt", "--surface", "--border", "--text", "--text-2", "--text-3", "--error"]
INKS = {"--text", "--text-2", "--text-3"}


def swatch(name, extra=""):
    return ('      <div class="sw%s"><div class="chip" style="background: %s"></div>'
            '<p class="sw-name mono">%s</p><p class="sw-hex mono">%s</p><p class="sw-role">%s</p></div>\n'
            % (extra, T[name], name, T[name], use(name)))


def nrow(name):
    role, note = use(name).split(": ", 1)
    note = note[0].upper() + note[1:]
    ink = ' style="color: %s"' % T[name] if name in INKS else ""
    return ('      <div class="nrole"><span class="nrole-name">%s</span><span class="nrole-note">%s</span></div>\n'
            '      <div class="ncell"><span class="nchip" style="background: %s"></span>'
            '<span class="ntok mono"%s>%s</span><span class="nhex mono">%s</span></div>\n'
            % (role, note, T[name], ink, name, T[name]))


main_css = """    .sw-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 0 18px; align-items: start; }
    .sw-break { border-left: 1px solid var(--border); padding-left: 18px; margin-left: -18px; }
    .chip { height: 76px; outline: 1px solid rgba(28, 28, 26, 0.1); outline-offset: -1px; }
    .sw-name { font-size: 11px; color: var(--text); margin: 9px 0 2px; }
    .sw-hex { font-size: 10.5px; color: var(--text-3); margin: 0 0 5px; }
    .sw-role { font-size: 0.8rem; line-height: 1.45; color: var(--text-2); margin: 0; }
    .ngrid { display: grid; grid-template-columns: 1fr 300px; align-items: stretch; }
    .nrole { display: flex; flex-direction: column; justify-content: center; padding: 11px 20px 11px 0;
             border-bottom: 1px solid var(--border); }
    .nrole-name { font-family: var(--font-display); font-weight: 700; font-size: 0.95rem; color: var(--text); }
    .nrole-note { font-size: 0.82rem; line-height: 1.4; color: var(--text-2); margin-top: 2px; }
    .ncell { display: flex; align-items: center; gap: 12px; padding: 11px 16px;
             border-bottom: 1px solid var(--border); }
    .nchip { width: 26px; height: 26px; flex: none; outline: 1px solid rgba(128, 128, 122, 0.35); outline-offset: -1px; }
    .ntok { font-size: 11px; flex: 1; color: var(--text); }
    .nhex { font-size: 10.5px; color: var(--text-3); }
"""

main_body = head("Foundations", "Colour names a role and holds it. Every value is read from "
                 "<span class='mono'>css/styles.css</span>, so this page is never a second opinion.") + f"""
    <h2 class="sec">Brand</h2>
    <p class="sec-note">One ramp, lightest to darkest, and one colour that is not green.</p>
    <div class="sw-grid">
{"".join(swatch(n) for n in BRAND)}{swatch("--accent", " sw-break")}    </div>

    <hr class="rule">
    <h2 class="sec">Neutrals</h2>
    <p class="sec-note">Named by the job, not the hue. The site has one mode, light, so each role has one value.</p>
    <div class="ngrid">
{"".join(nrow(n) for n in NEUTRALS)}    </div>

    <hr class="rule">
    <h2 class="sec">Five laws</h2>
{canon([
    ("The 73% rule", "Every green is hue 137&deg; at 73% saturation; vivid alone runs at 100%. The accent sits at hue 15&deg; and 73%, so orange and green look mixed by one hand."),
    ("One accent per viewport", "One call to action or one accent figure. Never two: the mobile sticky CTA yields, and a state uses opacity, never a second orange."),
    ("The vivid text ban", "<span class='mono'>--green-vivid</span> is never text on light: 2.5:1 on cream fails AA. It is facet light and decoration."),
    ("One mode", "Light on every page. No dark section, token or hex; a guard fails any production page that reaches for one."),
    ("Nothing shines", "No cyan, neon, glassmorphism, gradient text, glow or blur. If it could be any company, it is not this one."),
])}  </div>"""

(OUT / "Main.dc.html").write_text(page(main_body, main_css))

# --- Type -------------------------------------------------------------------
type_css = """    .spec { display: grid; grid-template-columns: 168px 1fr; gap: 24px;
            padding: 20px 0; border-top: 1px solid var(--border); align-items: baseline; }
    .spec:last-of-type { border-bottom: 1px solid var(--border); }
    .spec .meta p { margin: 0 0 2px; font-family: var(--font-mono); font-size: 10.5px;
                    line-height: 1.5; color: var(--text-3); }
    .spec .meta p.tok { color: var(--text); }
    .d { font-family: var(--font-display); font-weight: 700; color: var(--text); margin: 0; }
    .b { font-family: var(--font-body); color: var(--text); margin: 0; }
    .m { font-family: var(--font-mono); margin: 0; }
    .stack { display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px; }
    .stack div { border-top: 1.5px solid var(--text); padding-top: 12px; }
    .stack h3 { margin: 0 0 4px; font-size: 1rem; font-weight: 700; font-family: var(--font-display); }
    .stack p { margin: 0; font-size: 0.88rem; line-height: 1.55; color: var(--text-2); }
"""


def spec(tok, resolved, note, cls, style, sample):
    return ("    <div class=\"spec\">\n"
            "      <div class=\"meta\"><p class=\"tok\">%s</p><p>%s</p><p>%s</p></div>\n"
            "      <p class=\"%s\" style=\"%s\">%s</p>\n"
            "    </div>\n" % (tok, resolved, note, cls, style, sample))


def title_prop(prop):
    return prop_of(_TITLE_RULE, prop, "the title scale")


def rule_spec(label, selector, face, cls, sample, color=None):
    """A specimen set by the site's own rule for the selector."""
    body = re.search(r"^" + re.escape(selector) + r"\s*\{([^}]*)\}", CSS, re.M).group(1)
    size, lh = prop_of(body, "font-size", selector), prop_of(body, "line-height", selector)
    weight = re.search(r"font-weight:\s*([^;]+);", body)
    weight = weight.group(1) if weight else "400"
    ls = re.search(r"letter-spacing:\s*([^;]+);", body)
    style = "font-size: %s; line-height: %s; font-weight: %s;" % (cap(size), lh, weight)
    style += " letter-spacing: %s;" % ls.group(1) if ls else ""
    style += " text-transform: uppercase;" if "text-transform: uppercase;" in body else ""
    style += " color: var(%s);" % color if color else ""
    note = "%s %s / %s" % (face, weight, lh) + (" &middot; " + color if color else "")
    return spec(label, size, note, cls, style, sample)


H = "font-size: %s; line-height: 1.15; letter-spacing: -0.01em;"
type_body = head("Type", "Three faces, one job each. Bitter carries every heading, Hanken Grotesk every sentence, "
                 "JetBrains Mono every label and every line of code.") + f"""
    <div class="stack">
      <div><h3>Bitter</h3><p>Display, 400 to 700 upright, 400 to 500 italic. Headings, chapter numerals, the running head, the colophon and FAQ questions.</p></div>
      <div><h3>Hanken Grotesk</h3><p>Body, 400 to 700 upright, 400 italic. Running text at 1.7 line height; UI text at 1.5.</p></div>
      <div><h3>JetBrains Mono</h3><p>Label and code. Uppercase labels track 0.12em to 0.16em; code keeps its natural tracking.</p></div>
    </div>

    <hr class="rule">
    <h2 class="sec">Scale</h2>
    <p class="sec-note">Headings ramp with the viewport; body does not. Each clamp shows at its upper bound.</p>
{spec("title scale", TITLE_SCALE, "Bitter 700 / " + title_prop("line-height"), "d",
      "font-size: %s; line-height: %s; letter-spacing: %s;" % (cap(TITLE_SCALE), title_prop("line-height"), title_prop("letter-spacing")),
      "Agentic Engineering")}{spec("--chapter-h", T["--chapter-h"], "Bitter 700 / " + css_rule(".chapter h2", "line-height"), "d",
      "font-size: %s; line-height: %s; letter-spacing: %s;" % (cap(T["--chapter-h"]), css_rule(".chapter h2", "line-height"), css_rule(".chapter h2", "letter-spacing")),
      "Before you book")}{rule_spec("chapter numeral", ".chapter-num", "Bitter", "d", "IV")}{spec("--fs-h2", T["--fs-h2"], "Bitter 700 / 1.15", "d", H % cap(T["--fs-h2"]),
      "Learn the craft from people who ship")}{spec("--fs-h3", T["--fs-h3"], "Bitter 700 / 1.15", "d", H % cap(T["--fs-h3"]),
      "What a performance-based price rests on")}{spec("--fs-h4", T["--fs-h4"], "Bitter 700 / 1.15", "d", H % T["--fs-h4"],
      "What a cohort actually covers")}{rule_spec("author name", ".tt-name", "Bitter", "d", "Joosep Simm")}{spec("--fs-body", T["--fs-body"], "Hanken 400 / 1.7", "b",
      "font-size: %s; line-height: 1.7;" % T["--fs-body"],
      "An engineer arrives able to write code and leaves able to direct agents that write it.")}{rule_spec("author role", ".tt-role", "Hanken", "b", "Ships code at Gridraven.", "--text-2")}{rule_spec("label", ".label", "Mono", "m", "What you leave with")}
    <hr class="rule">
    <h2 class="sec">What the scale assumes</h2>
{canon([
    ("One title scale", "Every page opens on a title page whose title sets at %s. The closing chapter returns to it. An h1 elsewhere takes %s." % (TITLE_SCALE, css_rule("h1", "font-size"))),
    ("Display type follows the window", "The root stays 16px, so running text holds its size and browser zoom reaches it. The title and the chapter heading and numeral take the lower of a width term and a height term, each with a rem part."),
    ("12px is the floor", "No text renders under 12px at any window. A label that must stay small stays at 12px and gains weight or tracking, never a smaller size."),
    ("Weight carries the bottom", "At clamp minimums h3, h4 and body are one size; weight separates them, so an h3 is never 400."),
    ("Two namespaces", "<span class='mono'>--fs-</span> is size, <span class='mono'>--text-</span> is colour. A token that sets both is wrong for one of them."),
    ("The Line-Height Trap", "A control that inherits the body&rsquo;s 1.7 grows a box nobody asked for. Buttons and labels set <span class='mono'>line-height: normal</span>."),
    ("No all-caps headings", "Uppercase belongs to mono labels, never to a heading."),
])}  </div>"""

(OUT / "Type.dc.html").write_text(page(type_body, type_css))

# --- The author page --------------------------------------------------------
# The entries render through the stylesheet's own .tt-* rules, so the specimen is the site's.
AUTHOR_RULES = top_rules(".team-grid", ".tt-")
_CV = re.search(r"\n  \.instructor-cvs \.cv \{\n(.*?)\n  \}", CSS, re.S).group(1)
CV = {p: prop_of(_CV, p, ".instructor-cvs .cv") for p in ("background", "border-radius", "box-shadow", "transition")}
CV_TURN = re.search(r"transform ([0-9.]+s) var\((--[a-z-]+)\)", CV["transition"])
CV_FADE = re.search(r"opacity ([0-9.]+s)", CV["transition"]).group(1)
CV_SHORT = re.search(r"@media \(max-height: (\d+px)\) \{\n    \.instructor-cvs \.cv \{", CSS).group(1)
CV_FROM = re.search(r"@media \(hover: hover\) and \(min-width: (\d+px)\) \{\n  \.instructor-cvs \{", CSS).group(1)

author_css = AUTHOR_RULES + """    .tt-setglyph svg { display: block; width: 100%; height: auto; }
    .hovered .tt-name { color: var(--green-brand); }
    .part { display: grid; grid-template-columns: 130px 170px 1fr; gap: 20px;
            padding: 11px 0; border-top: 1px solid var(--border); align-items: baseline; }
    .part b { font-family: var(--font-display); font-weight: 700; font-size: 0.95rem; color: var(--text); }
    .part code { font-family: var(--font-mono); font-size: 10.5px; color: var(--text-3); }
    .part span { font-size: 0.85rem; line-height: 1.5; color: var(--text-2); }
    .spread { display: grid; grid-template-columns: 1fr 1fr; align-items: start; padding: 16px 0 28px; margin-bottom: 8px;
              border-top: 1px solid var(--border); }
    .stub { padding: 24px 32px 0 0; }
    .stub p { margin: 0; padding: 14px 0; border-bottom: 1px solid var(--border);
              font-family: var(--font-display); font-weight: 600; font-size: 1.4rem; color: var(--text); }
    .stub p:first-child { border-top: var(--rule); }
    .stub p.on { color: var(--green-brand); }
    .sheet { display: grid; align-content: start; gap: 12px; padding: 28px 32px;
             background: CV_BG; border-radius: CV_RADIUS; box-shadow: CV_SHADOW; }
    .sheet p { margin: 0; }
"""
author_css = (author_css.replace("CV_BG", CV["background"]).replace("CV_RADIUS", CV["border-radius"])
              .replace("CV_SHADOW", CV["box-shadow"]))


def entry(who, name, role_html, hovered=False):
    return ('      <div class="tt-seat%s">\n        <article class="tt-card" data-instructor="%s">\n'
            '          <p class="tt-type">Instructor &middot; Practitioner</p>\n'
            '          <h3 class="tt-name">%s<span class="tt-setglyph">%s</span></h3>\n'
            '          <div class="tt-art"><span class="tt-ink"><img class="tt-portrait" src="%s.jpg" alt="%s"></span></div>\n'
            '          <p class="tt-role">%s</p>\n        </article>\n      </div>\n'
            % (" hovered" if hovered else "", who, name, MARK, who, name, role_html))


PARTS = [
    ("Seat", ".tt-seat", "Owns hover and focus, which turn the name green."),
    ("Entry", ".tt-card", "The portrait left; the label, name and role right. A hairline closes each entry; the first line opens on the ink rule."),
    ("Label", ".tt-type", "Mono in <span class='mono'>--text-3</span>. It names the role, never a number."),
    ("Name", ".tt-name", "Bitter, balanced. The set glyph follows the last word."),
    ("Portrait", ".tt-art .tt-ink .tt-portrait", "A square on <span class='mono'>--bg-alt</span>, no frame. Multiply pulls the cream into the photograph."),
    ("Role", ".tt-role", "Present tense in <span class='mono'>--text-2</span>, the employer in ink."),
]

author_body = head("The author page", "The instructors are set as a book&rsquo;s page about its authors: a ruled list, "
                   "two entries a line in the text column, each as tall as its text.") + f"""
    <h2 class="sec">Entries</h2>
    <p class="sec-note">As the stylesheet sets them; the second entry shows hover.</p>
    <div class="team-grid">
{entry("joosep", "Joosep Simm", "Ships code at <span class='tt-company'>Gridraven</span>.")}{entry("kaido", "Kaido Koort", "Builds the <span class='tt-company'>Plepic</span> website and product.", hovered=True)}{entry("vootele", "Vootele R&otilde;tov", "Builds <span class='tt-company'>Balancing.services</span>.")}    </div>

    <hr class="rule">
    <h2 class="sec">Part by part</h2>
{"".join('    <div class="part"><b>%s</b><code>%s</code><span>%s</span></div>%s' % (n, c, d, chr(10)) for n, c, d in PARTS)}
    <hr class="rule">
    <h2 class="sec">The facing page</h2>
    <p class="sec-note">The career opens over the other column as the one white page on the site, as tall as its text. The entry being read stays in view.</p>
    <div class="spread">
      <div class="stub"><p>Joosep Simm</p><p class="on">Kaido Koort</p><p>Vootele R&otilde;tov</p></div>
      <div class="sheet">
        <p><span class="slot">nameplate &middot; portrait</span></p>
        <p><span class="slot">headline &middot; Instructor, the one green phrase</span></p>
        <p><span class="slot">Experience &middot; Focus &middot; one to four items each</span></p>
        <p><span class="slot">one keyword line</span></p>
        <p><span class="slot">timeline &middot; one row above the axis, one below</span></p>
      </div>
    </div>
{kv([
    ("When", "From %s on a hovering pointer. Below that, or on touch, the list stands alone." % CV_FROM),
    ("Where", "Across the spine: an entry in the left column opens a right-hand page, one in the right column a left-hand page."),
    ("Sheet", "<span class='mono'>--surface</span> under <span class='mono'>--card-shadow-hover</span>. The spine edge is square and shaded, the fore-edge <span class='mono'>--rounded-2xl</span>."),
    ("Turn", "It fades in over %s and turns flat from the spine over %s on <span class='mono'>%s</span>. Reduced motion shows it flat." % (CV_FADE, CV_TURN.group(1), CV_TURN.group(2))),
    ("Fit", "Under %s of window height it sets tighter, so the whole career fits." % CV_SHORT),
    ("Close", "It never takes the pointer, so moving away closes it. Escape closes it until the reader moves to another entry."),
    ("Template", "Every career follows the one template above. design-guard checks the order and the counts."),
])}
    <hr class="rule">
    <h2 class="sec">What an entry never does</h2>
{canon([
    ("Rank a person", "No tier, score or power bar on a face. The number behind a rank cannot be verified."),
    ("Spend the accent", "Its only warm pixel is the ember inside the mark, so the list leaves the viewport&rsquo;s accent unspent."),
    ("Redraw a face", "A photograph is not raw material. Crop it, grade it or replace it; never triangulate a person."),
    ("Need the script", "Hover is CSS alone, so it works before any script loads and under reduced motion."),
    ("Grade one face", "Every portrait takes the same <span class='mono'>--photo-grade</span>. If a face needs its own number, the grade is wrong, and CI fails it."),
])}  </div>"""

(OUT / "Author.dc.html").write_text(page(author_body, author_css))

# --- Mark -------------------------------------------------------------------
LOGO_MARK = re.search(r'<svg class="logo-butterfly".*?</svg>', INDEX, re.S).group(0)
if LOGO_MARK.count("<polygon") != 22:
    raise SystemExit("logo mark geometry is not 22 facets")

TAGLINE = (ROOT / "design-system" / "tagline.html").read_text().strip()
# The site's own lockup rules, so the board cannot show a lockup the stylesheet does not draw.
LOGO_RULES = "\n".join(re.findall(r"^\.logo-(?:lockup|wordmark|tagline|butterfly\s)[^{]*\{[^}]*\}", CSS, re.M))


def lockup(arrangement="", domain=False):
    com = "<span style=\"color: var(--text-2)\">.com</span>" if domain else ""
    return ("        <span class=\"logo-lockup%s\"><span class=\"logo-wordmark\">Plepic%s</span>%s%s</span>\n"
            % (" logo-lockup--" + arrangement if arrangement else "", com, LOGO_MARK, TAGLINE))


mark_css = LOGO_RULES + """
    .locks { display: flex; align-items: flex-end; gap: 56px; flex-wrap: wrap; }
    .locks .logo-lockup { zoom: 1.6; }
    .lcap-note { font-size: 0.85rem; line-height: 1.5; color: var(--text-2); margin: 4px 0 0; max-width: 26ch; }
    .sizes { display: flex; align-items: flex-end; gap: 60px; padding: 8px 0 0; }
    .size .m { display: block; }
    .size .use { font-size: 0.85rem; line-height: 1.5; color: var(--text-2); margin: 4px 0 0; max-width: 22ch; }
    .size svg { display: block; width: 100%; height: auto; }
    .pair { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 48px; align-items: start; }
    .slots { width: 100%; border-collapse: collapse; }
    .slots th, .slots td { text-align: left; font-family: var(--font-mono); font-size: 10.5px;
                           letter-spacing: 0.04em; padding: 5px 8px; border-bottom: 1px solid var(--border); }
    .slots th { color: var(--text-3); text-transform: uppercase; letter-spacing: 0.16em; font-size: 9.5px; font-weight: 400; }
    .slots td:first-child { color: var(--text-3); }
    .slots .sw td { color: var(--accent); }
    .keys { display: flex; gap: 18px; margin: 0 0 14px; }
    .key { display: inline-flex; align-items: center; gap: 7px; font-family: var(--font-mono); font-size: 10.5px; color: var(--text-2); }
    .key i { width: 14px; height: 14px; display: block; }
    .why { font-size: 0.9rem; line-height: 1.55; color: var(--text-2); margin: 0; }
"""


def mark_at(width, cls, label):
    return ("      <div class=\"size\">\n"
            "        <span class=\"m\" style=\"width: %s;\">%s</span>\n"
            "        <p class=\"cap\">%s &middot; %s</p>\n"
            "        <p class=\"use\">%s</p>\n"
            "      </div>\n" % (width, MARK, cls, width, label))


mark_body = head("The mark", "One locked cut at every size: twenty-two facets, a leaf body, two antennae and one ember. "
                 "Copy the geometry. Never redraw, re-facet, stretch or recolour it, not even in one colour.") + f"""
    <h2 class="sec">The lockup</h2>
    <p class="sec-note">Wordmark, butterfly and tagline as one unit, in three arrangements. The wordmark is Bitter 600 at 1.5rem, and every other size is a ratio of it.</p>
    <div class="locks">
      <div>
{lockup()}        <p class="cap">One row &middot; .logo-lockup</p>
        <p class="lcap-note">Signature, document footer, slide master and the site header, which shows its tagline on a wide screen.</p>
      </div>
      <div>
{lockup("stacked")}        <p class="cap">Stacked &middot; .logo-lockup--stacked</p>
        <p class="lcap-note">A square or centred space: avatar, sticker, slide closer.</p>
      </div>
      <div>
{lockup("mark-first")}        <p class="cap">Mark first &middot; .logo-lockup--mark-first</p>
        <p class="lcap-note">A cover.</p>
      </div>
    </div>
    <p class="sec-note" style="margin-top: 36px">Print, merchandise and the social card carry Plepic.com: Plepic in <span class="mono">--green-brand</span>, .com in <span class="mono">--text-2</span>. The web never does.</p>
    <div class="locks">
      <div>
{lockup(domain=True)}        <p class="cap">Domain &middot; one row</p>
      </div>
      <div>
{lockup("stacked", domain=True)}        <p class="cap">Domain &middot; stacked</p>
      </div>
      <div>
{lockup("mark-first", domain=True)}        <p class="cap">Domain &middot; mark first</p>
      </div>
    </div>

    <hr class="rule">
    <h2 class="sec">Four host widths, and no fifth</h2>
    <p class="sec-note">The viewBox owns the ratio: size the host and the mark follows.</p>
    <div class="sizes">
{mark_at(css_rule(".mark-display", "width"), ".mark-display", "Display")}{mark_at(css_rule(".mark-art", "width"), ".mark-art", "Art")}{mark_at(css_rule(".mark-nav", "width"), ".mark-nav", "The header lockup")}{mark_at(css_rule(".tt-setglyph", "width"), ".tt-setglyph", "The set glyph after an author&rsquo;s name")}    </div>

    <hr class="rule">
    <h2 class="sec">Construction</h2>
    <p class="sec-note">Every number is in the page&rsquo;s markup. Use this list to check a placement, never to retype one.</p>
{kv([
    ("viewBox", "0 0 %g %g." % (VB_W, VB_H)),
    ("Wing facets", "11 triangles per wing, 22 in all. They share edges, so no light shows through."),
    ("Centre seam", "Left wings end at x=147, right wings begin at x=153. The 6px channel lets the wings hinge without clipping."),
    ("Body", "One bezier leaf from (150,92) to (150,200) in <span class='mono'>--green-dark</span>."),
    ("Antennae", "Two paths from (150,86) to (136,42) and (164,42), <span class='mono'>--green-dark</span> at 1.8px, opacity 0.7."),
    ("Tips and head", "Two r=3.5 circles in <span class='mono'>--green-vivid</span>. One r=8 ember at (150,90) in <span class='mono'>--accent</span>, the mark&rsquo;s only orange."),
    ("Seam fix", "Each polygon is stroked in its own fill at 0.5px. With <span class='mono'>shape-rendering</span> on the root, no hairline shows between triangles."),
])}
    <hr class="rule">
    <h2 class="sec">The facet law</h2>
    <p class="sec-note">No two adjacent facets share a colour. The outlines mirror exactly; the asymmetry lives in the fills.</p>
    <div class="pair">
      <div>
        <div class="keys">
          <span class="key"><i style="background: {T["--green-dark"]}"></i>DK &middot; --green-dark</span>
          <span class="key"><i style="background: {T["--green-brand"]}"></i>B &middot; --green-brand</span>
          <span class="key"><i style="background: {T["--green-vivid"]}"></i>V &middot; --green-vivid</span>
        </div>
        <p class="why">Slots {SWAPS[0]} and {SWAPS[1]} carry it: the right wing swaps B and DK. That one hand-made swap is why a wing cannot be made by flipping the other. The build refuses to run if the count changes.</p>
      </div>
      <table class="slots">
        <tr><th>Slot</th><th>Left</th><th>Right</th><th></th></tr>
{"".join('        <tr%s><td>%d</td><td>%s</td><td>%s</td><td>%s</td></tr>%s' % (' class="sw"' if l != r else "", i, l, r, "fill swap" if l != r else "", chr(10)) for i, l, r in SLOTS)}      </table>
    </div>

    <hr class="rule">
{canon([
    ("It breathes", "The wings open and close on a long, calm loop while the core bobs. Rotation and translation only, never colour."),
    ("It beats on hover", "Hovering an author entry beats its set glyph on top of the breath, because nested rotations compose."),
    ("Three layers, one source", "The page ships the flat SVG in a <span class='mono'>&lt;plepic-mark&gt;</span> host. The script re-stacks it into two wings and a core and draws nothing of its own."),
])}  </div>"""

(OUT / "Mark.dc.html").write_text(page(mark_body, mark_css))

# --- Voice ------------------------------------------------------------------
voice_css = """    .slogan { font-family: var(--font-body); font-weight: 500; font-size: 1.75rem; line-height: normal;
              color: var(--text-2); margin: 18px 0 0; }
    .slogan i { font-style: normal; color: var(--green-brand); }
    .decoder { display: flex; align-items: baseline; gap: 4px; font-family: var(--font-display); font-weight: 700;
               font-size: 2.6rem; line-height: 1.15; letter-spacing: -0.01em; margin: 0 0 6px; }
    .decoder .dim { color: var(--text-3); font-weight: 400; }
    .g { color: var(--green-brand); }
    .langs, .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; }
    .lang .tag, .say h3, .dont h3 { font-family: var(--font-mono); font-size: 9.5px; letter-spacing: 0.16em;
                                    text-transform: uppercase; color: var(--text-3); margin: 0 0 8px; font-weight: 400; }
    .say h3 { color: var(--green-brand); }
    .dont h3 { color: var(--accent); }
    .line, .ex { font-family: var(--font-display); font-weight: 700; font-size: 1.5rem; line-height: 1.2;
                 color: var(--text); margin: 0 0 8px; }
    .line em, .ex em { font-style: normal; color: var(--green-brand); }
    .ex-all { color: var(--green-brand); }
    .why { font-size: 0.88rem; line-height: 1.5; color: var(--text-2); margin: 0; }
    .never { border-top: 1.5px solid var(--text); padding-top: 16px; }
    .never p { font-size: 0.9rem; line-height: 1.55; color: var(--text-2); margin: 0 0 10px; }
    .never ul { margin: 0; padding-left: 18px; }
    .never li { font-size: 0.88rem; line-height: 1.6; color: var(--text-2); }
"""

# The category line is the training page's own headline, read rather than typed.
_cat = re.search(r'<h1 class="hero-entrance[^"]*">(.*?)</h1>', TRAINING, re.S)
if not _cat:
    raise SystemExit("training page h1 not found")
CATEGORY = no_claims("category line", _cat.group(1)).replace('<span class="highlight">', "<em>").replace("</span>", "</em>")

voice_body = head("Voice", "Words are as fixed as the greens. Write like a practitioner: calm, exact, a little playful, "
                  "and never longer than the thought.") + f"""
    <h2 class="sec">Who the words are for</h2>
    <p class="sec-note">Plepic Strategy owns the mission sentence. This is what it asks of a line.</p>
    <div class="langs">
      <div class="lang">
        <p class="tag">The believer</p>
        <p class="line">becoming an <em>agentic engineer</em></p>
        <p class="why">The software engineer on the team. Show the craft: real code, real checks, the engineer directing and verifying. Never promise that the agent does the job.</p>
      </div>
      <div class="lang">
        <p class="tag">The decider</p>
        <p class="line">an <em>entrepreneurial</em> engineering leader</p>
        <p class="why">Buys for the team. Show the proof: course ratings, graduates&rsquo; speedup, capstones and testimonials.</p>
      </div>
    </div>

    <hr class="rule">
    <h2 class="sec">The tone</h2>
    <p class="sec-note">Five qualities, each heard on the live site.</p>
{kv([
    ("Professional", "Exact nouns and checked numbers. A boast becomes a fact or goes."),
    ("A little playful", "One small image or a turn of rhythm; no puns, no exclamation marks. &ldquo;This page is a cocoon.&rdquo; (404)"),
    ("Invites experiment", "Low-stakes verbs: try, sketch, break, undo. &ldquo;&hellip;we&rsquo;ll sketch what an agent would do with it.&rdquo;"),
    ("Grounded", "The engineer is the subject. Agents are directed and checked, never partners or minds; your checks decide when the work is done."),
    ("Inspiring", "Name the after-state, not the tool. &ldquo;In six weeks you build it into how your team works.&rdquo;"),
    ("Never", "Revolutionise, 10x, magic, supercharge, autonomy as a selling point, a wellbeing promise."),
])}
    <hr class="rule">
    <h2 class="sec">The tagline decodes the name</h2>
    <p class="sec-note">PLEPIC is PL(ay) plus EPIC, and each half of the tagline names one half. So nobody rewords it, and Estonian carries it in English, never translated.</p>
    <p class="decoder"><span class="g">PL</span><span class="dim">(ay)</span><span class="g">EPIC</span></p>
    <p class="slogan">Curious <i>pl</i>ay. <i>Epic</i> growth.</p>
    <p class="sec-note" style="margin-top: 14px">Hanken Grotesk 500 in <span class="mono">--text-2</span>; pl and Epic in <span class="mono">--green-brand</span> are the only green in the line. In the footer it signs off inside the one-row lockup.</p>

    <hr class="rule">
    <h2 class="sec">The category line</h2>
    <p class="sec-note">Read from the training page&rsquo;s headline at build time. It names what Plepic sells.</p>
    <p class="ex" style="font-size: 2rem">{CATEGORY}</p>

    <hr class="rule">
    <h2 class="sec">The headline pattern</h2>
    <p class="sec-note">A heading is ink, and at most one phrase inside it carries green. The green phrase is the claim.</p>
    <div class="pair">
      <div class="say">
        <h3>This</h3>
        <p class="ex">We Make Engineers <em>Agentic</em></p>
        <p class="why">Green marks what the page is about; ink carries the rest. Remove the green and the heading still reads.</p>
      </div>
      <div class="dont">
        <h3>Never this</h3>
        <p class="ex ex-all">We Make Engineers Agentic</p>
        <p class="why">A fully green heading emphasises nothing and leaves the next green phrase nothing to earn.</p>
      </div>
    </div>

    <hr class="rule">
    <h2 class="sec">Rules that travel</h2>
    <p class="sec-note">They hold in a heading, a slide, an email and a proposal.</p>
{kv([
    ("No em-dashes", "Not in anything a customer reads. Commas, colons and full stops carry the same joins."),
    ("Cohort", "Write cohort, never squad."),
    ("Sentence, then proof", "The supporting line sits in the quieter ink. If it is not quieter, the heading is not carrying."),
    ("Never longer", "A rewrite earns its music by losing words; it never outgrows the line it replaces."),
])}
    <hr class="rule">
    <div class="never">
      <p><b>What never enters this system.</b> A volatile value lives in the page that states it, where the claims gate can see it.</p>
      <ul>
        <li>Prices, discounts and any figure with a currency on it</li>
        <li>Cohort dates, deadlines and anything counted in weeks from today</li>
        <li>Seat counts, developers trained, ratings, any number that grows</li>
        <li>Names of people who have not signed</li>
      </ul>
    </div>
  </div>"""

(OUT / "Voice.dc.html").write_text(page(voice_body, voice_css))


# --- Motion -----------------------------------------------------------------
# The pages are live HTML, so motion is shown moving. Every keyframe is lifted from css/styles.css verbatim.
def keyframes(*names):
    out = []
    for n in names:
        m = re.search(r'@keyframes\s+' + n + r'\s*\{(?:[^{}]|\{[^{}]*\})*\}', CSS)
        if not m:
            raise SystemExit("missing @keyframes " + n)
        out.append("    " + m.group(0).replace("\n", "\n    "))
    return "\n".join(out) + "\n"


def hinged(px, beat=False):
    """The mark the module builds: each wing inside its own hinge box, because the breath and the beat cannot share one."""
    svg = ('<svg class="mk-layer mk-%s" viewBox="0 0 %g %g" '
           'xmlns="http://www.w3.org/2000/svg" shape-rendering="geometricPrecision" '
           'aria-hidden="true">%s</svg>')
    return ("      <span class=\"mk%s\" style=\"width: %dpx\">"
            "<span class=\"mk-hinge mk-hinge--left\">%s</span>"
            "<span class=\"mk-hinge mk-hinge--right\">%s</span>%s</span>\n" % (
                " mk--beat" if beat else "", px,
                svg % ("left", VB_W, VB_H, "".join(_left)),
                svg % ("right", VB_W, VB_H, "".join(_right)),
                svg % ("core", VB_W, VB_H, "".join(_core))))


DURATIONS = ["--dur-fast", "--dur-base", "--dur-settle", "--dur-entrance"]
CYCLE = 2400  # ms; every track restarts together so the four can be compared


def track(name):
    pct = int(T[name].replace("ms", "")) / CYCLE * 100
    key = "run-" + name.strip("-")
    css = "    @keyframes %s { 0%% { left: 0; } %.4f%%, 100%% { left: calc(100%% - 14px); } }\n" % (key, pct)
    html = ("      <div class=\"trk\">\n"
            "        <div class=\"trk-meta\"><span class=\"trk-tok mono\">%s</span><span class=\"trk-val mono\">%s</span></div>\n"
            "        <div class=\"trk-rail\"><span class=\"trk-dot\" style=\"animation-name: %s\"></span></div>\n"
            "        <p class=\"trk-note\">%s</p>\n"
            "      </div>\n" % (name, T[name], key, use(name)))
    return css, html


_tracks = [track(d) for d in DURATIONS]
REVEAL = re.search(r"^\.js-reveal \.reveal \{([^}]*)\}", CSS, re.M).group(1)
REVEAL_RISE = re.search(r"translateY\(([^)]+)\)", REVEAL).group(1)
REVEAL_DUR = re.search(r"opacity ([0-9.]+s)", REVEAL).group(1)
REVEAL_STEP = css_rule(".reveal-delay-1", "transition-delay")
CHAPTER_DRAW = re.search(r"transition: transform ([0-9.]+s)", re.search(r"^\.chapter-head::before \{([^}]*)\}", CSS, re.M).group(1)).group(1)

motion_css = """    .trk { display: grid; grid-template-columns: 210px 1fr 300px; align-items: center; gap: 24px;
           padding: 14px 0; border-top: 1px solid var(--border); }
    .trk-meta { display: flex; flex-direction: column; }
    .trk-tok { font-size: 11px; color: var(--text); }
    .trk-val { font-size: 10.5px; color: var(--text-3); margin-top: 2px; }
    .trk-rail { position: relative; height: 14px; border-bottom: 1px solid var(--border); }
    .trk-dot { position: absolute; bottom: -4px; left: 0; width: 14px; height: 14px; background: var(--green-brand);
               animation-duration: CYCLEms; animation-timing-function: EASE; animation-iteration-count: infinite; }
    .trk-note { font-size: 0.85rem; line-height: 1.45; color: var(--text-2); margin: 0; }
    .eases { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; }
    .ease h3 { font-family: var(--font-display); font-weight: 700; font-size: 1rem; margin: 0 0 2px; }
    .ease .mono { font-size: 10.5px; color: var(--text-3); }
    .ease p { font-size: 0.85rem; line-height: 1.45; color: var(--text-2); margin: 8px 0 0; }
    .ease .trk-rail { margin-top: 14px; }
    .ease .trk-dot { animation-name: run-ease; }
    @keyframes run-ease { 0% { left: 0; } 29.1667%, 100% { left: calc(100% - 14px); } }
    .rev { display: flex; gap: 16px; }
    .rev span { display: block; width: 132px; height: 62px; border-top: 1.5px solid var(--text);
                background: var(--bg-alt); animation: rev-loop 3s var(--ease-settle) infinite; }
    .rev span:nth-child(2) { animation-delay: 100ms; }
    .rev span:nth-child(3) { animation-delay: 200ms; }
    @keyframes rev-loop { 0% { opacity: 0; transform: translateY(20px); }
      20%, 88% { opacity: 1; transform: translateY(0); } 100% { opacity: 0; transform: translateY(20px); } }
    .draw { height: 0; border-top: 1.5px solid var(--text); transform-origin: left center;
            animation: draw-loop 3s var(--ease-settle) infinite; }
    @keyframes draw-loop { 0% { transform: scaleX(0); } 45%, 100% { transform: scaleX(1); } }
    .marks { display: flex; align-items: flex-end; gap: 64px; }
    .mk { position: relative; display: block; aspect-ratio: VBW / VBH; perspective: 480px; }
    .mk-layer { position: absolute; inset: 0; width: 100%; height: 100%; transform-origin: 50% 50%; }
    .mk-hinge { position: absolute; inset: 0; transform-origin: 50% 50%; transform-style: preserve-3d; }
    .mk .mk-hinge--left  { animation: mark-breath-left var(--breath-period) var(--ease-calm) infinite; }
    .mk .mk-hinge--right { animation: mark-breath-right var(--breath-period) var(--ease-calm) var(--breath-offset) infinite; }
    .mk .mk-core  { animation: mark-bob var(--breath-period) var(--ease-calm) infinite; }
    .mk--beat:hover .mk-left  { animation: mark-wingbeat-left var(--wingbeat-dur) var(--ease-settle) infinite; }
    .mk--beat:hover .mk-right { animation: mark-wingbeat-right var(--wingbeat-dur) var(--ease-settle) infinite; }
""".replace("CYCLE", str(CYCLE)).replace("EASE", T["--ease-settle"]).replace("VBW", "%g" % VB_W).replace("VBH", "%g" % VB_H) \
    + keyframes("mark-breath-left", "mark-breath-right", "mark-bob", "mark-wingbeat-left", "mark-wingbeat-right") \
    + "".join(c for c, _ in _tracks)

motion_body = head("Motion", "Everything here runs. Motion puts things down: a reveal, a chapter rule, a turning page, "
                   "the mark&rsquo;s breath. Each is a duration and an ease, never a colour.") + f"""
    <h2 class="sec">Four durations</h2>
    <p class="sec-note">All four dots restart together every {CYCLE / 1000:g} seconds; compare how soon each arrives.</p>
{"".join(h for _, h in _tracks)}
    <hr class="rule">
    <h2 class="sec">Two eases, and no third</h2>
    <p class="sec-note">One for arriving, one for never stopping. A linear ease is a bug.</p>
    <div class="eases">
      <div class="ease">
        <h3>Arriving</h3><span class="mono">--ease-settle &middot; {T["--ease-settle"]}</span>
        <div class="trk-rail"><span class="trk-dot"></span></div>
        <p>{use("--ease-settle")}</p>
      </div>
      <div class="ease">
        <h3>Idling</h3><span class="mono">--ease-calm &middot; {T["--ease-calm"]}</span>
        <div class="trk-rail"><span class="trk-dot" style="animation-timing-function: {T["--ease-calm"]}"></span></div>
        <p>{use("--ease-calm")}</p>
      </div>
    </div>

    <hr class="rule">
    <h2 class="sec">The reveal and the chapter rule</h2>
    <p class="sec-note">A block rises {REVEAL_RISE} over {REVEAL_DUR}, each {REVEAL_STEP} after the last. A chapter&rsquo;s ink rule draws from the left over {CHAPTER_DRAW}. Content hides only once the script has proved it runs, so a failed script still shows the page.</p>
    <div class="rev"><span></span><span></span><span></span></div>
    <div class="draw" style="margin-top: 24px"></div>

    <hr class="rule">
    <h2 class="sec">The breath, and the beat</h2>
    <p class="sec-note">Two wings and a core. At rest the wings open to {T["--breath-open"]} over {T["--breath-period"]}, a third of a second apart, while the core bobs {T["--breath-bob"]}. Hover the right one.</p>
    <div class="marks">
      <div>
{hinged(160)}        <p class="trk-note" style="margin-top: 14px">At rest. Breath only.</p>
      </div>
      <div>
{hinged(160, beat=True)}        <p class="trk-note" style="margin-top: 14px">Hover me. The beat opens to {T["--wingbeat-open"]} in {T["--wingbeat-dur"]} on top of the breath.</p>
      </div>
    </div>

    <hr class="rule">
    <h2 class="sec">The printer&rsquo;s device</h2>
    <p class="sec-note">On the homepage title page a crystalline caterpillar crawls, cocoons and unfurls into the locked mark. The code line beside it becomes the agentic loop.</p>
{kv([
    ("Movements", "Crawl 4.6s, gather 2.6s, chrysalis 3.0s, unfurl 3.4s, then rest. The 22 facets stay constant; matter moves, geometry never changes."),
    ("Trigger", "One replay 3000ms after boot. After that the visitor owns it: hover or tap the resting mark. No scroll trigger, no loop, no button."),
    ("Springs, not tweens", "A deadband snap and a shader rest gate land the pose byte-exact on the locked mark."),
    ("Fallback", "Reduced motion, 900px or narrower, Save-Data, low memory or no WebGL2 download nothing. A still poster and the finished line show instead."),
])}

    <hr class="rule">
    <h2 class="sec">Two rules that outrank any effect</h2>
{kv([
    ("Mark-motion", "Motion that resolves to the locked mark is sanctioned. Glow, gradient, drop shadow, per-facet opacity and outline wings stay banned."),
    ("Reduced motion", "Every loop, reveal and page turn lands on its end state at once and hides nothing. Shipping without that branch is a defect."),
])}
  </div>"""

(OUT / "Motion.dc.html").write_text(page(motion_body, motion_css))

# --- Components -------------------------------------------------------------
# Three sizes by three variants: a variant sets colour and never touches the box.
BTN_RULES = top_rules(".btn")
BTN_SIZES = [("btn-lg", "Title pages and closing chapters"), ("btn", "The default"), ("btn-sm", "Dense rows")]
BTN_VARIANTS = [("btn-primary", "Talk to Kaido"), ("btn-outline", "View curriculum"), ("btn-ghost", "Learn more")]
FOCUS = css_rule(".btn:focus-visible", "outline")
PANEL_RULE = css_rule(".panel::before", "border-top")
FILTER = {p: css_rule(".capstone-filter", p) for p in ("background", "border", "border-radius")}

# The whole shadow vocabulary. The build refuses a box-shadow outside it, or a listed value that left the stylesheet.
SHADOWS = [
    ("Tooltip", "0 8px 24px color-mix(in srgb, var(--text) 10%, transparent)", "A floating note above the page."),
    ("Lifted sheet", T["--card-shadow-hover"], use("--card-shadow-hover")),
]
_shadow_ok = {v for _, v, _ in SHADOWS} | {"none", "none !important", "var(--card-shadow-hover)"}
for _v in re.findall(r"box-shadow:\s*([^;]+);", CSS):
    if " ".join(_v.split()) not in _shadow_ok:
        raise SystemExit("box-shadow outside the vocabulary: " + _v)
for _, _v, _ in SHADOWS[:-1]:
    if _v not in CSS:
        raise SystemExit("listed shadow not in the stylesheet: " + _v)


def size_spec(cls):
    sel = "." + cls
    return "%s &middot; %s &middot; radius %s" % (css_rule(sel, "font-size"), css_rule(sel, "padding"), css_rule(sel, "border-radius"))


def btn_row(cls, use_note):
    size = "" if cls == "btn" else " " + cls
    return ('    <div class="btnrow"><span class="btnrow-name">.%s</span><span class="btnrow-set">%s</span>'
            '<span class="btnrow-spec">%s<br>%s</span></div>\n'
            % (cls, "".join('<a class="btn%s %s" href="#">%s</a>' % (size, v, label) for v, label in BTN_VARIANTS),
               size_spec(cls), use_note))


comp_css = BTN_RULES + """    .demo { display: flex; align-items: flex-start; gap: 56px; flex-wrap: wrap; }
    .demo-note { font-size: 0.85rem; line-height: 1.45; color: var(--text-2); margin: 4px 0 0; max-width: 34ch; }
    .b-focus { outline: FOCUS; outline-offset: 2px; }
    .btnrow { display: grid; grid-template-columns: 120px 1fr 260px; gap: 24px; align-items: center;
              padding: 14px 0; border-top: 1px solid var(--border); }
    .btnrow-name { font-family: var(--font-mono); font-size: 11px; color: var(--text); }
    .btnrow-set { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    .btnrow-spec { font-family: var(--font-mono); font-size: 10px; line-height: 1.6; color: var(--text-3); }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; }
    .pair h3 { font-family: var(--font-mono); font-size: 9.5px; letter-spacing: 0.16em; text-transform: uppercase;
               margin: 0 0 14px; font-weight: 400; }
    .pair .yes { color: var(--green-brand); }
    .pair .no { color: var(--accent); }
    .why { font-size: 0.88rem; line-height: 1.5; color: var(--text-2); margin: 14px 0 0; }
    .ruled { display: grid; grid-template-columns: 180px 1fr 1fr; column-gap: 28px; }
    .ruled-label { grid-column: 1; grid-row: 2 / span 9; margin: 0; font-family: var(--font-mono); font-size: 0.75rem;
                   line-height: 1.5; letter-spacing: 0.16em; text-transform: uppercase; color: var(--text-2); }
    .ruled-open { grid-column: 2 / -1; border-top: var(--rule); margin-bottom: 1.1rem; }
    .ruled-row { grid-column: 2 / -1; display: grid; grid-template-columns: subgrid; padding: 0 0 1rem;
                 margin-bottom: 1rem; border-bottom: 1px solid var(--border); }
    .ruled-row b { font-family: var(--font-display); font-weight: 600; font-size: 1.2rem; line-height: 1.25; color: var(--text); }
    .ruled-row span { font-size: 1rem; line-height: 1.55; color: var(--text-2); }
    .cols { display: grid; grid-template-columns: repeat(2, 1fr); grid-template-rows: repeat(4, auto); column-gap: 40px; }
    .col { display: grid; grid-row: span 4; grid-template-rows: subgrid; justify-items: start;
           padding-top: 12px; border-top: var(--rule); }
    .col .k { font-family: var(--font-mono); font-size: 0.72rem; letter-spacing: 0.08em; text-transform: uppercase;
              color: var(--green-dark); margin: 0 0 8px; }
    .col ul { list-style: none; margin: 0 0 20px; padding: 0; width: 100%; border-top: 1px solid var(--border); }
    .col li { padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 0.9rem; color: var(--text-2); }
    .col .q { margin: 6px 0 0; font-size: 0.8rem; color: var(--text-3); }
    .qa { max-width: 460px; }
    .qa-item { border-bottom: 1px solid var(--border); }
    .qa-item:first-child { border-top: var(--rule); }
    .qa-row { display: flex; align-items: last baseline; gap: 0.75rem; padding: 1.25rem 0; font-family: var(--font-display);
              font-weight: 500; font-size: var(--fs-faq-q); line-height: 1.3; color: var(--text); }
    .qa-row::before { content: ""; order: 1; flex: 1 1 2rem; min-width: 2rem; border-bottom: 0.12rem dotted var(--text-3);
                      transform: translateY(-0.28em); }
    .qa-row::after { content: '+'; order: 2; min-width: 1em; text-align: right; font-family: var(--font-mono);
                     font-size: 1.1rem; color: var(--green-brand); flex-shrink: 0; font-weight: 400; line-height: 1; }
    .qa-item--open .qa-row::after { content: '\\2212'; }
    .qa-body { font-size: 1.1rem; line-height: 1.75; color: var(--text-2); margin: 0 0 1.75rem; }
    .navdemo { display: flex; align-items: center; gap: 1.75rem; }
    .navdemo a { font-size: 1rem; line-height: normal; color: var(--text-2); text-decoration: none; font-weight: 500; }
    .navdemo a.cur { color: var(--green-brand); text-decoration: underline; text-underline-offset: 6px;
                     text-decoration-thickness: 1.5px; }
    .navdemo a.ext::after { content: "\\2197"; margin-left: 0.25em; font-size: 0.85em; opacity: 0.55; }
    .pill { display: inline-block; padding: 0.65rem 0.95rem; font-weight: 600; font-size: 0.95rem; line-height: 1;
            color: var(--text-2); background: F_BG; border: F_BORDER; border-radius: F_RADIUS; }
    .pill.on { color: var(--text); border-width: 2.5px; border-color: var(--text); }
    .sh { display: grid; grid-template-columns: 150px 340px 1fr; gap: 20px; padding: 11px 0;
          border-top: 1px solid var(--border); align-items: baseline; }
    .sh b { font-family: var(--font-display); font-weight: 700; font-size: 0.95rem; }
    .sh code { font-family: var(--font-mono); font-size: 10.5px; color: var(--text-3); }
    .sh span { font-size: 0.85rem; line-height: 1.45; color: var(--text-2); }
""".replace("FOCUS", FOCUS).replace("F_BG", FILTER["background"]).replace("F_BORDER", FILTER["border"]) \
    .replace("F_RADIUS", FILTER["border-radius"])

comp_body = head("Components", "The furniture every page shares. A one-page need stays on its page until a second "
                 "page wants it.") + f"""
    <h2 class="sec">Ruled, never boxed</h2>
    <p class="sec-note">No content sits in a box. An ink rule, <span class="mono">{PANEL_RULE}</span>, opens a block. A hairline closes each row, a row&rsquo;s heading stands left of its text, and a label hangs in the margin column. No fill, no radius, no shadow.</p>
    <div class="ruled">
      <span class="ruled-open"></span>
      <p class="ruled-label">Capstone projects</p>
      <div class="ruled-row"><b>Agent-written code nobody has checked</b><span>A review gate and a verify gate.</span></div>
      <div class="ruled-row"><b>Slow, and nobody knows why</b><span>Profiling found the library at fault.</span></div>
    </div>
    <p class="cap">.panel, the capstone rows, the syllabus, a proposal, a demo&rsquo;s tenders</p>

    <hr class="rule">
    <h2 class="sec">Ruled columns</h2>
    <p class="sec-note">Columns side by side each open on an ink rule. They share one set of rows, so their calls to action stand on one line. A note that only one column needs goes under its button.</p>
    <div class="cols">
      <div class="col"><p class="k">Standard</p><ul><li>Full program</li><li>Capstone on your own code</li><li>Certificate included</li></ul><a class="btn btn-outline" href="#">Reserve a seat</a><p class="q">Opens a form</p></div>
      <div class="col"><p class="k">Subsidy</p><ul><li>Course price</li><li>The state reimburses</li></ul><a class="btn btn-primary" href="#">Reserve a seat</a><p class="q">Opens a form</p></div>
    </div>
    <p class="cap">the pricing columns, Scopeful&rsquo;s flow and stats</p>

    <hr class="rule">
    <h2 class="sec">Buttons</h2>
    <p class="sec-note">Three sizes by three variants; a variant sets colour, a size sets the box. Outline and ghost are ink and hover to <span class="mono">--green-surface</span> under <span class="mono">--green-dark</span>.</p>
{"".join(btn_row(c, u) for c, u in BTN_SIZES)}
    <div class="demo" style="margin-top: 24px">
      <div>
        <a class="btn btn-outline b-focus" href="#">Keyboard focus</a>
        <p class="cap">Focus ring</p>
        <p class="demo-note"><span class="mono">{FOCUS}</span>, offset 2px. Never removed or restyled per control.</p>
      </div>
    </div>
    <div class="pair" style="margin-top: 32px">
      <div>
        <h3 class="yes">This</h3>
        <div class="btnrow-set"><a class="btn btn-primary" href="#">Talk to Kaido</a><a class="btn btn-ghost" href="#">View the full program &rarr;</a></div>
        <p class="why">Primary plus ghost: one thing to do, one to read.</p>
      </div>
      <div>
        <h3 class="no">Never this</h3>
        <div class="btnrow-set"><a class="btn btn-primary" href="#">Talk to Kaido</a><a class="btn btn-outline" href="#">View the full program</a></div>
        <p class="why">Two solid-looking buttons compete and neither wins. Use <span class="mono">.btn-outline</span> only where no primary shares the row.</p>
      </div>
    </div>

    <hr class="rule">
    <h2 class="sec">Rows, navigation and controls</h2>
    <div class="demo">
      <div>
        <div class="qa">
          <div class="qa-item qa-item--open">
            <div class="qa-row">Do I need to know Python?</div>
            <p class="qa-body">No. You need two years of shipping something, in any language.</p>
          </div>
          <div class="qa-item"><div class="qa-row">How much of it is hands on keyboard?</div></div>
        </div>
        <p class="cap">FAQ row &middot; open and closed</p>
        <p class="demo-note">An ink rule above the first row, a hairline under each, a dotted leader to the sign.</p>
      </div>
      <div>
        <nav class="navdemo">
          <a href="#" class="cur">Training</a><a href="#">Team</a><a href="#">Jobs</a><a href="#" class="ext">Skill Tree</a><a href="#">EST</a>
        </nav>
        <p class="cap">Navigation</p>
        <p class="demo-note">Quieter ink at rest, full ink on hover, green and underlined for the current page. An external link earns an arrow, nothing more.</p>
        <div style="display: flex; gap: 8px; margin-top: 36px"><span class="pill on">All</span><span class="pill">Testing</span><span class="pill">Legacy code</span></div>
        <p class="cap">Filter</p>
        <p class="demo-note">A control may be white. The pressed one takes an ink ring, never an ink fill. A choice is a native radio in <span class="mono">--green-dark</span>.</p>
      </div>
    </div>

    <hr class="rule">
    <h2 class="sec">Flat by default, and two shadows</h2>
    <p class="sec-note">No shadow rests on content. A shadow marks a layer above the page, and the build refuses a third.</p>
{"".join('    <div class="sh"><b>%s</b><code>%s</code><span>%s</span></div>%s' % (a, b, c, chr(10)) for a, b, c in SHADOWS)}
    <hr class="rule">
{canon([
    ("Judge a flourish at its count", "Craft on one specimen is noise across a row. Judge a flourish at the number it ships."),
    ("A photograph carries its claim", "A photograph that is not a face comes with the headline it proves. It skips <span class='mono'>--photo-grade</span>, and a licensed one shows its credit under the frame."),
])}  </div>"""

(OUT / "Components.dc.html").write_text(page(comp_body, comp_css))

# --- Layout -----------------------------------------------------------------
SPACES = ["--space-xs", "--space-sm", "--space-md", "--space-lg", "--space-xl", "--space-2xl", "--space-3xl", "--space-4xl"]
RADII = ["--rounded-sm", "--rounded-md", "--rounded-lg", "--rounded-2xl", "--rounded-pill"]
BREAKS = [
    (re.search(r"@media \(max-width: (\d+px)\) \{\n  \.fp-plate img", CSS).group(1),
     "At and under: a frontispiece&rsquo;s picture crops, and its facts stand under it"),
    ("768px", "At and under: the nav folds behind the toggle"),
    ("900px", "At and under: the homepage drops its printer&rsquo;s device"),
    ("1024px", "Below: the book grid drops its margin column, and numerals run above their heading"),
    (CV_FROM, "From here, on a hovering pointer: an author entry opens its facing page"),
    ("1100px", "From here: the header lockup shows its tagline"),
    ("1280px", "From here: the header shows the running head"),
]

layout_css = """    .sp { display: grid; grid-template-columns: 130px 92px 1fr 360px; align-items: center; gap: 20px;
          padding: 9px 0; border-top: 1px solid var(--border); }
    .sp-tok { font-family: var(--font-mono); font-size: 11px; color: var(--text); }
    .sp-val { font-family: var(--font-mono); font-size: 10.5px; color: var(--text-3); }
    .sp-bar { height: 14px; background: var(--green-brand); }
    .sp-use { font-size: 0.82rem; line-height: 1.45; color: var(--text-2); }
    .two .kv { grid-template-columns: 130px 1fr; }
    .two .kv b { font-family: var(--font-mono); font-size: 11px; font-weight: 400; }
    .rad { display: flex; gap: 28px; align-items: flex-start; flex-wrap: wrap; }
    .rad-box { width: 74px; height: 74px; background: var(--bg-alt); border: 1px solid var(--border); }
    .rad-cap { font-family: var(--font-mono); font-size: 10.5px; color: var(--text); margin: 8px 0 0; }
    .rad-use { font-size: 0.8rem; line-height: 1.4; color: var(--text-2); margin: 2px 0 0; max-width: 16ch; }
    .cols { display: grid; gap: 8px; height: 92px; }
    .cols span { background: var(--bg-alt); border-top: 1.5px solid var(--text); }
    .cols span.m { background: none; border-top-color: var(--text-3); }
    .cols-cap { display: grid; gap: 8px; font-family: var(--font-mono); font-size: 10.5px; color: var(--text-3); margin: 8px 0 0; }
"""


def sp_row(s):
    px = round(float(T[s].replace("rem", "")) * 16)
    return ('    <div class="sp"><span class="sp-tok">%s</span><span class="sp-val">%s &middot; %dpx</span>'
            '<span class="sp-bar" style="width: %dpx"></span><span class="sp-use">%s</span></div>\n' % (s, T[s], px, px, use(s)))


layout_body = head("Layout", "One scale, one grid, one rhythm. Vertical space and rules separate blocks, so the scale "
                   "does more work than any component.") + f"""
    <h2 class="sec">The book grid</h2>
    <p class="sec-note">Every page is set on one type area: {GRID_COLS} columns between page margins of {T["--pm"]}, with gutters of {T["--gutter"]}. Header, footer and chapters share it, so lockup, rule and numeral line up across pages. The first {MARGIN_COLS} columns hold numerals, margin notes and group titles. Text takes the other {GRID_COLS - MARGIN_COLS}; plates take the full measure. Prose stays under 75 characters a line.</p>
    <div class="cols" style="grid-template-columns: repeat({GRID_COLS}, 1fr)">{"".join('<span class="m"></span>' if i < MARGIN_COLS else "<span></span>" for i in range(GRID_COLS))}</div>
    <div class="cols-cap" style="grid-template-columns: {MARGIN_COLS}fr {GRID_COLS - MARGIN_COLS}fr"><span>margin column &middot; {MARGIN_COLS}</span><span>text column &middot; {GRID_COLS - MARGIN_COLS}</span></div>

    <hr class="rule">
    <div class="two">
      <div>
        <h2 class="sec">The book&rsquo;s parts</h2>
{kv([
    (".chapter", "Padding %s. A chapter opens on the ink rule, <span class='mono'>--rule</span>, beside its roman numeral, and closes on space." % css_rule(".chapter", "padding")),
    (".chapter-head", "%s from the head to its matter. The numeral holds the chapter&rsquo;s label, <span class='mono'>.chapter-num .label</span>." % css_rule(".chapter-head", "margin-bottom")),
    ("anchors", "A link to a chapter lands on its rule, just under the header."),
    (".margin-note", "A quiet aside beside its block, italic in text-3. Below 1024px it runs full width."),
    (".running-head", "The header&rsquo;s middle names the chapter in view, numeral then title, in Bitter italic."),
    (".plate", "A picture across the full measure. From 1024px the harness plate stands beside its text and gives up width on a short window."),
    (".colophon", "The footer&rsquo;s last line, what the book is set in, in Bitter italic."),
    ("--header-height", "%s. The header is fixed, and content passes under it through a 12px blur." % T["--header-height"]),
])}      </div>
      <div>
        <h2 class="sec">Breakpoints</h2>
{kv(BREAKS)}      </div>
    </div>

    <hr class="rule">
    <h2 class="sec">Two rules about arrangement</h2>
{kv([
    ("Asymmetric", "Three columns of margin against nine of text, never 50/50. A page split down the middle argues for neither side."),
    ("From the left", "Everything reads from the left page margin. Centre no block of a page."),
])}

    <hr class="rule">
    <h2 class="sec">The space scale</h2>
    <p class="sec-note">Eight steps for the space inside and between blocks. Group tight and separate generously; even spacing everywhere reads as an unfinished wireframe.</p>
{"".join(sp_row(s) for s in SPACES)}
    <hr class="rule">
    <h2 class="sec">Radii</h2>
    <p class="sec-note">Controls round; content does not. A ruled block has no radius.</p>
    <div class="rad">
{"".join('      <div><div class="rad-box" style="border-radius: %s"></div><p class="rad-cap">%s &middot; %s</p><p class="rad-use">%s</p></div>%s' % (T[r], r, T[r], use(r), chr(10)) for r in RADII)}    </div>
  </div>"""

(OUT / "Layout.dc.html").write_text(page(layout_body, layout_css))

# --- Title page -------------------------------------------------------------
# A wireframe, not a screenshot: every volatile value is a marked slot, because pixels would hide it from the claims gate.
_h1 = re.search(r'<h1 class="tp-title hero-entrance hero-entrance-2">(.*?)</h1>', INDEX, re.S)
_desc = re.search(r'<p class="tp-desc[^"]*">\s*(.*?)\s*(?:<br>|</p>)', INDEX, re.S)
_ctas = re.search(r'<div class="btn-group hero-entrance[^"]*">(.*?)</div>', INDEX, re.S)
_trust = re.search(r'<p class="tp-trust-label">([^<]+)</p>', INDEX)
if not (_h1 and _desc and _ctas and _trust):
    raise SystemExit("homepage title page markup not found")
HERO_H1 = no_claims("title", _h1.group(1))
HERO_DESC = no_claims("title page sentence", " ".join(_desc.group(1).split()))
HERO_CTA = re.findall(r'<a [^>]*>(.*?)</a>', _ctas.group(1))
if len(HERO_CTA) != 2:
    raise SystemExit("expected two title page CTAs, found %d" % len(HERO_CTA))
HERO_TRACK = re.search(r"\.tp-desc \{ max-width: ([^;]+);", INDEX).group(1)
STAGE = re.search(r"\.hero-visual \.meta-stage \{\s*position: relative;\s*width: ([^;]+);\s*height: ([^;]+);", INDEX)
ENTRANCE = re.search(r"^\.hero-entrance \{([^}]*)\}", CSS, re.M).group(1)

# The frontispiece: every value below is read off its rules in the stylesheet.
_FP_WIDE = re.search(r"@media \(min-width: (\d+px)\) \{\n  \.title-page\.frontispiece \{ container-type: inline-size; \}\n"
                     r"  \.frontispiece \.book-grid \{\n    position: relative;\n    min-height: ([^;]+);\n"
                     r"    grid-template-rows: auto auto minmax\(min-content, 1fr\);[\s\S]*?"
                     r"  \.fp-text \{\n    grid-column: 1 / 5;\n    grid-row: 3;\n    min-height: ([^;]+);[\s\S]*?"
                     r"    height: min\(100%, calc\(\(100cqi - 2 \* var\(--pm\)\) \* ([0-9.]+)\), max\(", CSS)
_FP_FLUID = re.search(r"@media \(min-width: (\d+px)\) \{\n  \.fp-text \{ grid-column: 1 / 6; \}\n  \.fp-plate \{\n"
                      r"    grid-column: 6 / -1;\n    height: min\(100%, calc\(\(100cqi - 2 \* var\(--pm\)\) \* ([0-9.]+)\), max\(", CSS)
_FP_PHONE = re.search(r"@media \(max-width: (\d+px)\) \{\n  \.fp-plate img \{ aspect-ratio: ([0-9 /]+); \}", CSS)
_FP_FACTS = re.search(r"\.fp-facts \{\n    position: absolute;\n    top: 50%;\n    left: ([0-9.]+%);\n    max-width: ([0-9.]+%);", CSS)
_FP_BIG = re.search(r"@media \(min-width: (\d+px)\) and \(min-height: (\d+px)\) \{\n  \.fp-value \{ font-size: var\((--fs-h\d)\); \}", CSS)
_FP_PHONE_FIG = re.search(r"@media \(max-width: \d+px\) \{\n  \.fp-plate img[^@]*?\.fp-value \{ font-size: var\((--fs-h\d)\); \}", CSS)
if not (_FP_WIDE and _FP_FLUID and _FP_PHONE and _FP_FACTS and _FP_BIG and _FP_PHONE_FIG and STAGE):
    raise SystemExit("title page rules not found")
FP = {
    "wide": _FP_WIDE.group(1), "min_h": _FP_WIDE.group(2), "floor": _FP_WIDE.group(3), "cap_narrow": _FP_WIDE.group(4),
    "fluid": _FP_FLUID.group(1), "cap": _FP_FLUID.group(2),
    "phone": _FP_PHONE.group(1), "crop": _FP_PHONE.group(2),
    "left": _FP_FACTS.group(1), "width": _FP_FACTS.group(2),
    "value": css_rule(".fp-value", "font-size").removeprefix("var(").removesuffix(")"),
    "label": css_rule(".fp-label", "font-size"),
    "big_w": _FP_BIG.group(1), "big_h": _FP_BIG.group(2), "big": _FP_BIG.group(3),
    "phone_fig": _FP_PHONE_FIG.group(1),
}

title_css = """    .hgrid { display: grid; grid-template-columns: 1.4fr 0.6fr; gap: 2rem; align-items: end; padding: 26px 0 10px; }
    .hh1 { font-family: var(--font-display); font-weight: 700; font-size: 5rem; line-height: 0.92;
           letter-spacing: -0.03em; margin: 0 0 2rem; color: var(--text); }
    .hh1 .highlight { color: var(--green-brand); }
    .hdesc { font-size: var(--fs-body-lg); line-height: 1.6; color: var(--text-2); max-width: 480px; margin: 0 0 2.5rem; }
    .hdesc strong { color: var(--text); font-weight: 600; }
    .hctas { display: flex; align-items: center; gap: 1.5rem; }
    .hbtn { display: inline-flex; align-items: center; font-family: var(--font-body); font-weight: 600; font-size: 1.05rem;
            padding: 0.7rem 1.4rem; border-radius: var(--rounded-md); text-decoration: none; }
    .hbtn--p { background: var(--accent); color: var(--text); }
    .hbtn--t { color: var(--text); text-decoration: underline; text-underline-offset: 4px; }
    .hqual { margin: 0.5rem 0 0; font-size: 0.9rem; line-height: normal; color: var(--text-3); }
    .hstage { width: 100%; aspect-ratio: 22 / 15; background: var(--bg-alt); display: flex; align-items: center;
              justify-content: center; text-align: center; padding: 20px; }
    .hstage p, .fplate > p { font-family: var(--font-mono); font-size: 0.72rem; line-height: 1.7; letter-spacing: 0.04em;
                             color: var(--text-3); margin: 0; }
    .hcode { font-family: var(--font-mono); font-size: 0.75rem; line-height: normal; color: var(--green-dark); margin: 0.5rem 0 0; }
    .htrust { display: flex; align-items: center; gap: 20px; margin-top: 30px; border-top: 1px solid var(--border); padding-top: 16px; }
    .htrust .cap { margin: 0; }
    .htrust-line { flex: 1; border-top: 1px solid var(--border); }
    .ftitle { font-family: var(--font-display); font-weight: 700; font-size: 3rem; line-height: 0.95;
              letter-spacing: -0.028em; margin: 0 0 1.25rem; color: var(--text); }
    .fband { display: grid; grid-template-columns: 5fr 7fr; gap: 1.5rem; align-items: start; padding-bottom: 10px; }
    .ftext p { margin: 0 0 0.75rem; }
    .fplate { position: relative; aspect-ratio: 1600 / 893; background: var(--bg-alt); display: flex; align-items: center;
              justify-content: flex-end; padding: 20px; }
    .fplate > p { text-align: right; }
    .ffacts { position: absolute; left: FP_LEFT; top: 50%; transform: translateY(-50%); max-width: FP_WIDTH;
              padding-left: 0.75rem; border-left: 1px solid var(--text-3); }
    .ffacts p { margin: 0 0 0.4rem; }
    .cant { border-top: 1.5px solid var(--text); padding-top: 16px; }
    .cant p { font-size: 0.9rem; line-height: 1.55; color: var(--text-2); margin: 0; }
""".replace("FP_LEFT", FP["left"]).replace("FP_WIDTH", FP["width"])

title_body = head("Title page", "Every page opens on a title page: a series line, the title at the title scale, then the "
                  "opening matter on the book grid. The words below are read from the homepage. Values that change are dashed slots.") + f"""
    <div class="hgrid">
      <div>
        <p style="margin: 0 0 0.75rem"><span class="slot">series line &middot; a claim and its footnote mark</span></p>
        <h2 class="hh1">{HERO_H1}</h2>
        <p class="hdesc">{HERO_DESC}</p>
        <div class="hctas"><a class="hbtn hbtn--p" href="#">{HERO_CTA[0]}</a><a class="hbtn hbtn--t" href="#">{HERO_CTA[1]}</a></div>
        <p class="hqual"><span class="slot">proof line &middot; refund share &middot; engineers trained &middot; rating</span></p>
      </div>
      <div>
        <div class="hstage"><p>the printer&rsquo;s device<br>{STAGE.group(1)} stage<br>WebGL</p></div>
        <p class="hcode">{{ explore &rarr; act &rarr; verify }}|</p>
      </div>
    </div>
    <div class="htrust"><p class="cap">{_trust.group(1)}</p><span class="htrust-line"></span><p class="cap">client wordmarks, ink at rest</p></div>

    <hr class="rule">
    <h2 class="sec">The homepage&rsquo;s title page</h2>
    <p class="sec-note">It overrides the type scale, so check these first when it looks wrong.</p>
{kv([
    ("grid", "The book grid, aligned to the bottom: the title across the type area, the body under it, the device beside the body."),
    ("title", "Title Case, -0.03em, 0.92 leading. Each line is markup, never a wrap. From 901px it sets at the title scale, %s." % TITLE_SCALE),
    ("text track", "The type area less the stage and two gutters; the sentence %s." % HERO_TRACK),
    ("device", "The crystalline mark on a %s by %s stage. An em is one quarter of the title, never under 1rem, so the device scales with the title. At 900px and under the page drops it rather than shrink it." % (STAGE.group(1), STAGE.group(2))),
    ("accent", "The body call to action spends the viewport&rsquo;s accent. The header&rsquo;s is an ink outline."),
    ("entrance", "Content starts %s low and fully legible, then settles once the fonts land." % re.search(r"translateY\(([^)]+)\)", ENTRANCE).group(1)),
    ("imprint", "A hairline closes the title page, with the client wordmarks beside a mono label."),
])}
    <hr class="rule">
    <h2 class="sec">A title page with a frontispiece</h2>
    <p class="sec-note">For an interior page whose picture carries its key numbers, as on the training pages. The title, the picture and its facts open the page together at every size.</p>
    <p style="margin: 22px 0 0.5rem"><span class="slot">series line</span></p>
    <p class="ftitle">The title, at the title scale</p>
    <div class="fband">
      <div class="ftext">
        <p><span class="slot">opening matter &middot; .fp-text</span></p>
        <p><a class="hbtn hbtn--p" href="#">One call to action</a></p>
        <p class="hqual"><span class="slot">qualifier</span></p>
      </div>
      <div class="fplate">
        <div class="ffacts"><p><span class="slot">facts &middot; .fp-facts</span></p><p><span class="slot">figure &middot; label</span></p></div>
        <p>the picture &middot; .fp-plate<br>its own ratio, never stretched</p>
      </div>
    </div>
{kv([
    ("markup", "Add .frontispiece to the title page. Put the opening matter in .fp-text and the picture with its facts in .fp-plate. Each fact is an .fp-value over an .fp-label."),
    ("the picture", "Landscape, no wider than 16:9, with calm ground over its left 40 of 100 and the subject to the right. Its width and height attributes set the plate&rsquo;s ratio."),
    ("first viewport", "From %s the title page is at least %s tall. The plate fills what the series line and title leave, up to a cap." % (FP["wide"], FP["min_h"])),
    ("the cap", "The lower of what the window&rsquo;s height leaves and %s of the type area&rsquo;s width from %s; %s below that. The row never drops under %s." % (FP["cap"], FP["fluid"], FP["cap_narrow"], FP["floor"])),
    ("smaller", "Below %s the plate moves above the opening matter. At %s and under it crops to %s from the left, so only the calm ground goes." % (FP["wide"], FP["phone"], FP["crop"])),
    ("facts", "%s in from the picture&rsquo;s left edge, at most %s of its width, on a hairline spine. Figures in Bitter, green-dark, at %s; at %s on a phone, and at %s from %s wide and %s tall. Labels %s in mono caps, all on one column." % (FP["left"], FP["width"], FP["value"], FP["phone_fig"], FP["big"], FP["big_w"], FP["big_h"], FP["label"])),
])}
    <hr class="rule">
    <div class="cant">
      <p><b>The device does not travel.</b> It is a WebGL module with a byte-exact rest pose and a still poster, so it is never redrawn here. Its geometry and choreography belong to <span class="mono">js/crystalline-metamorphosis.js</span> alone.</p>
    </div>
  </div>"""

(OUT / "Title.dc.html").write_text(page(title_body, title_css))

# --- pages ------------------------------------------------------------------
# Order is reading order. Each height is the measured content height at 1120px plus about five percent.
BOARDS = [
    ("Main.dc.html", "Foundations", "Foundations", 1630),
    ("Type.dc.html", "Type", "Type", 2300),
    ("Voice.dc.html", "Voice", "Voice", 2360),
    ("Mark.dc.html", "TheMark", "The mark", 2710),
    ("Layout.dc.html", "Layout", "Layout", 2320),
    ("Motion.dc.html", "Motion", "Motion", 2230),
    ("Components.dc.html", "Components", "Components", 2730),
    ("Author.dc.html", "AuthorPage", "The author page", 2530),
    ("Title.dc.html", "TitlePage", "Title page", 2640),
]
