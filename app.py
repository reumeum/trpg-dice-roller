from contextlib import closing

import json
import random
import re
import sqlite3
from pathlib import Path

from flask import Flask, redirect, render_template, request, url_for

from i18n import language_context

app = Flask(__name__)
app.context_processor(language_context)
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


def format_detail(result):
    faces, chosen, modifier = result["faces"], result["chosen"], result["modifier"]
    detail = " + ".join(map(str, faces)) if chosen is None else f"{faces[0]}, {faces[1]} → {chosen}"
    if modifier:
        detail += f" {'+' if modifier > 0 else '−'} {abs(modifier)}"
    return detail


def init_db(db):
    db.execute("""
        CREATE TABLE IF NOT EXISTS rolls (
            id INTEGER PRIMARY KEY,
            expression TEXT NOT NULL,
            mode TEXT NOT NULL,
            detail TEXT NOT NULL,
            total INTEGER NOT NULL,
            repeat_count INTEGER NOT NULL DEFAULT 1,
            results_json TEXT
        )
    """)
    columns = {row["name"] for row in db.execute("PRAGMA table_info(rolls)")}
    if "repeat_count" not in columns or "results_json" not in columns:
        with db:
            db.execute("BEGIN IMMEDIATE")
            columns = {row["name"] for row in db.execute("PRAGMA table_info(rolls)")}
            if "repeat_count" not in columns:
                db.execute("ALTER TABLE rolls ADD COLUMN repeat_count INTEGER NOT NULL DEFAULT 1")
            if "results_json" not in columns:
                db.execute("ALTER TABLE rolls ADD COLUMN results_json TEXT")


def save_roll(db, expression, mode, results):
    first = results[0]
    if first["modifier"]:
        expression += f"{first['modifier']:+d}"
    with db:
        cursor = db.execute("""
            INSERT INTO rolls (expression, mode, detail, total, repeat_count, results_json)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (expression, mode, format_detail(first), first["total"], len(results), json.dumps(results)))
    return cursor.lastrowid


def get_history(db):
    return db.execute("""
        SELECT expression, mode, repeat_count FROM rolls ORDER BY id DESC LIMIT 12
    """).fetchall()


@app.template_filter()
def split_expression(value):
    dice, *suffix = re.split(r"(?=[+-])", value, maxsplit=1)
    return dice, suffix[0] if suffix else ""


@app.route("/", methods=["GET", "POST"])
def index():
    db_path = Path(app.instance_path) / "rolls.sqlite3"
    db_path.parent.mkdir(parents=True, exist_ok=True)
    expression = "d20"
    adjustment = ""
    mode = "normal"
    error = None
    repeat_count = 1

    with closing(sqlite3.connect(db_path)) as db:
        db.row_factory = sqlite3.Row
        init_db(db)
        if request.method == "POST":
            expression = request.form.get("expression", "").strip().lower()
            adjustment = request.form.get("modifier", "").strip()
            # The full expression and the separate modifier describe the same bonus.
            base, suffix = split_expression(expression)
            if suffix and EXPRESSION.fullmatch(base) and re.fullmatch(r"[+-][0-9]{1,4}", suffix):
                if not adjustment or adjustment == suffix or "+" + adjustment == suffix:
                    expression, adjustment = base, suffix
            mode = request.form.get("mode", "normal")
            try:
                repeat_count = validate_repeat_count(request.form.get("repeat_count", "1"))
                results = roll_multiple(expression, mode, adjustment, repeat_count)
            except ValueError as exc:
                error = str(exc)
            else:
                roll_id = save_roll(db, expression, mode, results)
                return redirect(url_for("index", result=roll_id), code=303)
        history = get_history(db)
        result = None
        if request.method == "GET" and "result" in request.args:
            result = db.execute(
                "SELECT * FROM rolls WHERE id = ?", (request.args.get("result", type=int),)
            ).fetchone()
        if result:
            result = dict(result)
            result["rounds"] = json.loads(result["results_json"] or "[]")
            repeat_count = result["repeat_count"]
            expression, adjustment = split_expression(result["expression"])
            mode = result["mode"]

    return render_template(
        "index.html", dice=DICE, expression=expression, modifier=adjustment, mode=mode,
        error=error, repeat_count=repeat_count, history=history, result=result,
    ), 400 if error else 200
