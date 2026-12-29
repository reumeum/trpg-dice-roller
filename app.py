import random
import re
from datetime import date

from flask import Flask, Response, render_template, request

from i18n import language_context

app = Flask(__name__)
app.context_processor(language_context)
SITE_ORIGIN = "https://dicetray.vercel.app"
APP_VERSION = "1.0.0"
DICE = (4, 6, 8, 10, 12, 20, 100)
MODES = ("normal", "advantage", "disadvantage")
MAX_REPEAT = 20
MAX_MODIFIER = 9999
EXPRESSION = re.compile(r"([1-9][0-9]?)?d([0-9]{1,3})")


def parse_expression(expression, mode, adjustment):
    match = EXPRESSION.fullmatch(expression)
    if match is None:
        raise ValueError("error.expression")

    count = int(match[1] or 1)
    sides = int(match[2])
    if adjustment and not re.fullmatch(r"[+-]?[0-9]{1,4}", adjustment):
        raise ValueError("error.modifier")
    modifier = int(adjustment or 0)
    if sides not in DICE:
        raise ValueError("error.sides")
    if mode not in MODES:
        raise ValueError("error.mode")
    if mode != "normal" and count != 1:
        raise ValueError("error.single")

    return count, sides, modifier


def validate_repeat_count(value):
    if not re.fullmatch(r"[1-9][0-9]?", value) or int(value) > MAX_REPEAT:
        raise ValueError("error.repeat")
    return int(value)


def roll_once(count, sides, modifier, mode):
    faces = [random.randint(1, sides) for _ in range(count if mode == "normal" else 2)]
    chosen = None
    if mode != "normal":
        chosen = max(faces) if mode == "advantage" else min(faces)
    subtotal = chosen if chosen is not None else sum(faces)
    return dict(faces=faces, chosen=chosen, modifier=modifier, total=subtotal + modifier)


def roll_from_form(form):
    expression = form.get("expression", "").strip().lower()
    adjustment = form.get("modifier", "").strip()
    mode = form.get("mode", "normal")

    # The full expression and the separate field describe the same bonus.
    match = re.fullmatch(r"([0-9]*d[0-9]+)([+-][0-9]{1,4})", expression)
    if match and (not adjustment or match[2] in (adjustment, "+" + adjustment)):
        expression, adjustment = match.groups()

    repeat = validate_repeat_count(form.get("repeat_count", "1"))
    count, sides, modifier = parse_expression(expression, mode, adjustment)
    rounds = [roll_once(count, sides, modifier, mode) for _ in range(repeat)]
    return {"dice": expression, "mode": mode, "rounds": rounds}


@app.get("/")
def index():
    return render_template(
        "index.html", dice=DICE, modes=MODES, max_repeat=MAX_REPEAT,
        max_modifier=MAX_MODIFIER, year=date.today().year, version=APP_VERSION,
    )


@app.post("/api/roll")
def roll():
    try:
        return roll_from_form(request.form)
    except ValueError as exc:
        return {"error": str(exc)}, 400


@app.get("/robots.txt")
def robots():
    return Response(
        f"User-agent: *\nAllow: /\nSitemap: {SITE_ORIGIN}/sitemap.xml\n",
        mimetype="text/plain",
    )


@app.get("/sitemap.xml")
def sitemap():
    urls = [f"{SITE_ORIGIN}/", f"{SITE_ORIGIN}/?lang=en", f"{SITE_ORIGIN}/?lang=ko"]
    entries = "".join(f"<url><loc>{url}</loc></url>" for url in urls)
    return Response(
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        f"{entries}</urlset>",
        mimetype="application/xml",
    )
