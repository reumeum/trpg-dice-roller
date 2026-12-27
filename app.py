import random
import re
from datetime import date

from flask import Flask, render_template, request

from i18n import language_context

app = Flask(__name__)
app.context_processor(language_context)
APP_VERSION = "0.1.0"
DICE = (4, 6, 8, 10, 12, 20, 100)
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
    if mode not in ("normal", "advantage", "disadvantage"):
        raise ValueError("error.mode")
    if mode != "normal" and count != 1:
        raise ValueError("error.single")

    return count, sides, modifier


def validate_repeat_count(value):
    if not re.fullmatch(r"[1-9]|1[0-9]|20", value):
        raise ValueError("error.repeat")
    return int(value)


def roll_once(count, sides, modifier, mode):
    faces = [random.randint(1, sides) for _ in range(count if mode == "normal" else 2)]
    chosen = None
    if mode != "normal":
        chosen = max(faces) if mode == "advantage" else min(faces)
    subtotal = chosen if chosen is not None else sum(faces)
    return dict(faces=faces, chosen=chosen, modifier=modifier, total=subtotal + modifier)


def roll_multiple(expression, mode, adjustment, repetitions):
    count, sides, modifier = parse_expression(expression, mode, adjustment)
    return [roll_once(count, sides, modifier, mode) for _ in range(repetitions)]


@app.get("/")
def index():
    return render_template("index.html", dice=DICE, year=date.today().year, version=APP_VERSION)


@app.post("/api/roll")
def roll():
    expression = request.form.get("expression", "").strip().lower()
    adjustment = request.form.get("modifier", "").strip()
    mode = request.form.get("mode", "normal")

    # The full expression and the separate field describe the same bonus.
    match = re.fullmatch(r"([0-9]*d[0-9]+)([+-][0-9]{1,4})", expression)
    if match and (not adjustment or match[2] in (adjustment, "+" + adjustment)):
        expression, adjustment = match.groups()

    try:
        repeat = validate_repeat_count(request.form.get("repeat_count", "1"))
        rounds = roll_multiple(expression, mode, adjustment, repeat)
    except ValueError as exc:
        return {"error": str(exc)}, 400
    return {"dice": expression, "mode": mode, "rounds": rounds}
