from contextlib import closing

import random
import re
import sqlite3
from pathlib import Path

from flask import Flask, redirect, render_template, request, url_for

app = Flask(__name__)
DICE = (4, 6, 8, 10, 12, 20, 100)
EXPRESSION = re.compile(r"([1-9][0-9]?)?d([0-9]{1,3})([+-][0-9]{1,4})?")


def roll(expression, mode):
    match = EXPRESSION.fullmatch(expression)
    if match is None:
        raise ValueError("2d6+3 또는 d20처럼 입력해 주세요.")

    count = int(match[1] or 1)
    sides = int(match[2])
    modifier = int(match[3] or 0)
    if sides not in DICE:
        raise ValueError("d4, d6, d8, d10, d12, d20, d100을 사용할 수 있어요.")
    if mode not in ("normal", "advantage", "disadvantage"):
        raise ValueError("굴림 방식을 선택해 주세요.")
    if mode != "normal" and (count != 1 or sides != 20):
        raise ValueError("이점과 불리는 d20 한 개를 굴릴 때 쓸 수 있어요.")

    faces = [random.randint(1, sides) for _ in range(count if mode == "normal" else 2)]
    if mode == "normal":
        return " + ".join(map(str, faces)), sum(faces), modifier
    chosen = max(faces) if mode == "advantage" else min(faces)
    return f"{faces[0]}, {faces[1]} → {chosen}", chosen, modifier


@app.route("/", methods=["GET", "POST"])
def index():
    db_path = Path(app.instance_path) / "rolls.sqlite3"
    db_path.parent.mkdir(parents=True, exist_ok=True)
    expression = "d20"
    mode = "normal"
    error = None


    with closing(sqlite3.connect(db_path)) as db:
        db.row_factory = sqlite3.Row
        db.execute("""
            CREATE TABLE IF NOT EXISTS rolls (
                id INTEGER PRIMARY KEY,
                expression TEXT NOT NULL,
                mode TEXT NOT NULL,
                detail TEXT NOT NULL,
                total INTEGER NOT NULL
            )
        """)
        if request.method == "POST":
            expression = request.form.get("die", request.form.get("expression", "")).strip().lower()
            mode = request.form.get("mode", "normal") if "die" not in request.form else "normal"
            try:
                detail, subtotal, modifier = roll(expression, mode)
            except ValueError as exc:
                error = str(exc)
            else:
                if modifier:
                    detail += f" {'+' if modifier > 0 else '−'} {abs(modifier)}"
                with db:
                    cursor = db.execute(
                        "INSERT INTO rolls (expression, mode, detail, total) VALUES (?, ?, ?, ?)",
                        (expression, mode, detail, subtotal + modifier),
                    )
                return redirect(url_for("index", result=cursor.lastrowid), code=303)
        history = db.execute("SELECT * FROM rolls ORDER BY id DESC LIMIT 12").fetchall()
        result = db.execute(
            "SELECT * FROM rolls WHERE id = ?", (request.args.get("result", type=int),)
        ).fetchone()
        if result and request.method == "GET":
            expression, mode = result["expression"], result["mode"]

    return render_template(
        "index.html", dice=DICE, expression=expression, mode=mode,
        modes={"normal": "일반", "advantage": "이점", "disadvantage": "불리"},
        error=error, history=history, result=result,
    ), 400 if error else 200
