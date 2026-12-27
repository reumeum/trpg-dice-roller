import json
from pathlib import Path
from string import Formatter
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from contextlib import closing
from unittest.mock import patch

from app import app
from i18n import MESSAGES


class DiceTrayTests(unittest.TestCase):
    def setUp(self):
        directory = self.enter_directory()
        instance = patch.object(app, "instance_path", directory)
        instance.start()
        self.addCleanup(instance.stop)
        self.db_path = Path(directory) / "rolls.sqlite3"
        self.client = app.test_client()
        self.client.environ_base["HTTP_ACCEPT_LANGUAGE"] = "ko-KR"

    def enter_directory(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        return directory.name

    def test_roll_results(self):
        cases = [
            ("2D6", "+3", "normal", [4, 5], 12),
            ("2d6", "-1", "normal", [4, 5], 8),
            ("d20", "2", "advantage", [7, 16], 18),
            ("d20", "2", "disadvantage", [7, 16], 9),
        ]
        for expression, modifier, mode, faces, total in cases:
            with self.subTest(expression=expression, mode=mode):
                with patch("app.random.randint", side_effect=faces):
                    result = self.client.post(
                        "/", data={"expression": expression, "modifier": modifier, "mode": mode},
                        follow_redirects=True,
                    )
                self.assertEqual(result.status_code, 200)
                self.assertIn(f"<output>{total}</output>", result.get_data(as_text=True))

    def test_selection_and_history_controls(self):
        for expression in ("d6", "D6", "99d6"):
            with patch("app.random.randint", return_value=1) as random_face:
                response = self.client.post("/", data={"expression": expression, "modifier": "-2"},
                                            follow_redirects=True)
            self.assertEqual(random_face.call_count, 99 if expression == "99d6" else 1)
            html = response.get_data(as_text=True)
            self.assertIn(f'name="expression" value="{expression.lower()}"', html)
            self.assertIn('name="modifier" value="-2"', html)
            self.assertIn(f'type="button" data-dice="{expression.lower()}" data-modifier="-2" data-mode="normal"', html)
            for sides in (4, 6, 8, 10, 12, 20, 100):
                self.assertIn(f'type="button" data-dice="d{sides}">', html)

    def test_dice_icons_and_result(self):
        html = self.client.get("/").get_data(as_text=True)
        for sides in (4, 6, 8, 10, 12, 20, 100):
            self.assertIn(f'<symbol id="d{sides}"', html)
            self.assertIn(f'<use href="#d{sides}"/>', html)
        self.assertNotIn('id="roll-data"', html)
        self.assertIn('name="skip_animation"', html)

    def test_animation_uses_saved_faces(self):
        for repeat in (1, 3):
            with patch("app.random.randint", side_effect=[2, 5] * repeat):
                response = self.client.post("/", data={
                    "expression": "2D6", "modifier": "+3", "repeat_count": repeat,
                }, follow_redirects=True)
            html = response.get_data(as_text=True)
            data = json.loads(html.split('id="roll-data">')[1].split("</script>")[0])
            self.assertEqual(data["sides"], 6)
            self.assertEqual(data["rounds"], [
                {"faces": [2, 5], "chosen": None, "modifier": 3, "total": 10}
            ] * repeat)

    def test_invalid_rolls_are_not_saved(self):
        for modifier in ("++1", "+", "1.5", "10000"):
            response = self.client.post("/", data={"expression": "d6", "modifier": modifier})
            self.assertEqual(response.status_code, 400)
            self.assertIn('role="alert"', response.get_data(as_text=True))
            self.assertNotIn('id="roll-data"', response.get_data(as_text=True))
        for expression, mode in [("2d6++1", "normal"), ("100d6", "normal"), ("0d6", "normal"), ("d7", "normal"), ("2d20", "disadvantage"), ("d20", "bad"), ("2d6", "advantage")]:
            with self.subTest(expression=expression, mode=mode):
                response = self.client.post("/", data={"expression": expression, "mode": mode})
                self.assertEqual(response.status_code, 400)
        with closing(sqlite3.connect(self.db_path)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM rolls").fetchone(), (0,))

    def test_refresh_preserves_one_record(self):
        with patch("app.random.randint", return_value=5):
            response = self.client.post("/", data={"expression": "d6"})
        self.assertEqual(response.status_code, 303)
        for _ in range(2):
            result = self.client.get(response.headers["Location"])
            self.assertIn("<output>5</output>", result.get_data(as_text=True))
        with closing(sqlite3.connect(self.db_path)) as db:
            self.assertEqual(db.execute("SELECT expression, total FROM rolls").fetchall(), [("d6", 5)])

    def test_single_roll_separates_faces_from_modifier(self):
        for mode, modifier in [("normal", "+3"), ("advantage", "-2"), ("disadvantage", "0")]:
            data = {"expression": "2d6" if mode == "normal" else "d6", "modifier": modifier, "mode": mode}
            with self.subTest(mode=mode), patch("app.random.randint", side_effect=[2, 5]):
                html = self.client.post("/", data=data, follow_redirects=True).get_data(as_text=True)
                self.assertIn('class="faces single-roll"', html)
                self.assertEqual(html.count('class="face ') + html.count('class="face"'), 2)
                if mode != "normal":
                    chosen = 5 if mode == "advantage" else 2
                    self.assertIn(f'class="face chosen">{chosen}</span>', html)
                if modifier == "0":
                    self.assertNotIn('class="roll-modifier"', html)
                else:
                    self.assertIn(f'class="roll-modifier" aria-label="보정치">{modifier}</span>', html)

    def test_repeated_rolls_and_refresh(self):
        data = {"expression": "2d6", "modifier": "+3", "repeat_count": "3"}
        with patch("app.random.randint", side_effect=[4, 5, 2, 6, 1, 3]):
            response = self.client.post("/", data=data)
        for _ in range(2):
            html = self.client.get(response.location).get_data(as_text=True)
            self.assertEqual(html.count("<output>"), 3)
            history = html.split('<h2 id="history">')[1].split("</section>")[0]
            self.assertNotIn("12 / 11 / 7", history)
            self.assertIn('<span class="times">3회</span>', history)
            for total in (12, 11, 7):
                self.assertIn(f"<output>{total}</output>", html)
            self.assertIn('data-repeat-count="3"', html)
        with closing(sqlite3.connect(self.db_path)) as db:
            rows = db.execute("SELECT repeat_count, results_json FROM rolls").fetchall()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0][0], 3)
        results = json.loads(rows[0][1])
        self.assertEqual([r["faces"] for r in results], [[4, 5], [2, 6], [1, 3]])
        self.assertEqual([r["total"] for r in results], [12, 11, 7])

    def test_keep_high_or_low_for_any_single_die(self):
        for sides in (4, 6, 8, 10, 12, 20, 100):
            for mode, label, chosen in (("advantage", "큰 값", sides), ("disadvantage", "작은 값", 1)):
                with self.subTest(sides=sides, mode=mode), patch("app.random.randint", side_effect=[1, sides]):
                    response = self.client.post("/", data={
                        "expression": f"1d{sides}", "modifier": "+2", "mode": mode,
                    }, follow_redirects=True)
                    html = response.get_data(as_text=True)
                    self.assertEqual(response.status_code, 200)
                    self.assertIn(f"<output>{chosen + 2}</output>", html)
                    self.assertIn(f"<small>{label}</small>", html)

    def test_repeated_modes(self):
        for mode, totals in [("advantage", [14, 7]), ("disadvantage", [5, 7])]:
            data = {"expression": "d20", "mode": mode, "modifier": "-2", "repeat_count": "2"}
            with patch("app.random.randint", side_effect=[7, 16, 9, 9]):
                html = self.client.post("/", data=data, follow_redirects=True).get_data(as_text=True)
            self.assertEqual(html.count('class="face chosen"'), 2)
            for total in totals:
                self.assertIn(f"<output>{total}</output>", html)

    def test_invalid_repeat_count(self):
        with patch("app.random.randint") as random_face:
            for value in ("", "0", "-1", "21", "1.5", "abc"):
                response = self.client.post("/", data={"expression": "d6", "repeat_count": value})
                self.assertEqual(response.status_code, 400)
                self.assertIn("굴림 횟수는", response.get_data(as_text=True))
            random_face.assert_not_called()
        with closing(sqlite3.connect(self.db_path)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM rolls").fetchone(), (0,))

    def test_maximum_roll_and_history_limit(self):
        for n in range(1, 13):
            self.client.post("/", data={"expression": "d6", "modifier": str(n)})
        with patch("app.random.randint", return_value=100) as random_face:
            response = self.client.post("/", data={"expression": "99d100", "repeat_count": "20"},
                                        follow_redirects=True)
        self.assertEqual(random_face.call_count, 1980)
        html = response.get_data(as_text=True)
        self.assertEqual(html.count("<output>9900</output>"), 20)
        self.assertEqual(html.count("data-repeat-count="), 12)
        self.assertIn("최근 굴림 <span>12</span>", html)
        self.assertNotIn('data-modifier="+1"', html)
        self.assertIn('data-modifier="+2"', html)

    def test_legacy_history(self):
        with closing(sqlite3.connect(self.db_path)) as db:
            db.executescript("""
                CREATE TABLE rolls (id INTEGER PRIMARY KEY, expression TEXT NOT NULL,
                    mode TEXT NOT NULL, detail TEXT NOT NULL, total INTEGER NOT NULL);
                INSERT INTO rolls VALUES (1, 'd6+2', 'normal', '5 + 2', 7);
            """)
        for _ in range(2):
            html = self.client.get("/?result=1").get_data(as_text=True)
            self.assertIn("<output>7</output>", html)
            self.assertIn("5 + 2", html)
            history = html.split('<h2 id="history">')[1].split("</section>")[0]
            self.assertNotIn(">7<", history)
            self.assertIn('<span class="times">1회</span>', history)
            self.assertIn('data-repeat-count="1"', html)
        self.assertEqual(self.client.post("/", data={"expression": "d6", "repeat_count": "2"}).status_code, 303)

    def test_full_expression_applies_modifier_once(self):
        for expression, modifier, expected in [
            ("2D6+3", "+3", 11), ("2d6+3", "3", 11), ("2d6-2", "-2", 6), ("2d6-2", "", 6)
        ]:
            with self.subTest(expression=expression, modifier=modifier), patch("app.random.randint", return_value=4):
                response = self.client.post("/", data={"expression": expression, "modifier": modifier},
                                            follow_redirects=True)
                self.assertIn(f"<output>{expected}</output>", response.get_data(as_text=True))
        self.assertEqual(self.client.post("/", data={"expression": "d6+2", "modifier": "-1"}).status_code, 400)

    def test_browser_language(self):
        for header, expected in [
            (None, "en"), ("ja-JP", "en"), ("ko-KR", "ko"), ("en-GB", "en"),
            ("ja-JP,ko;q=0.9,en;q=0.8", "ko"), ("ko-KR,en;q=0.5", "ko"),
            ("ko;q=0.2,en-US;q=0.9", "en"), ("ko;q=0", "en"),
        ]:
            with self.subTest(header=header):
                client = app.test_client()
                headers = {"Accept-Language": header} if header else {}
                response = client.get("/", headers=headers)
                self.assertIn(f'<html lang="{expected}">', response.get_data(as_text=True))
                self.assertNotIn("Set-Cookie", response.headers)

    def test_language_preference(self):
        self.client.set_cookie("language", "en")
        for _ in range(2):
            html = self.client.get("/").get_data(as_text=True)
            self.assertIn('<html lang="en">', html)
            self.assertIn('value="en" selected', html)
            self.assertIn("Automatic (한국어)", html)
        self.client.set_cookie("language", "invalid")
        self.assertIn('<html lang="ko">', self.client.get("/").get_data(as_text=True))
        self.client.delete_cookie("language")
        html = self.client.get("/").get_data(as_text=True)
        self.assertIn('<option value="" selected>자동 감지 (한국어)', html)

    def test_localized_site_titles(self):
        for language, name, description in (
            ("ko", "다이스 트레이", "TRPG 주사위 굴리기"),
            ("en", "Dice Tray", "TRPG Dice Roller"),
        ):
            self.client.set_cookie("language", language)
            html = self.client.get("/").get_data(as_text=True)
            self.assertIn('<h1 lang="en">Dice Tray</h1>', html)
            self.assertIn(f"<title>{name} | {description}</title>", html)

    def test_translation_keys_and_fallback(self):
        def fields(message):
            return sorted(name for _, name, _, _ in Formatter().parse(message) if name)

        english = MESSAGES["en"]
        korean = MESSAGES["ko"]
        self.assertEqual(english.keys(), korean.keys())
        for key in english:
            self.assertEqual(fields(english[key]), fields(korean[key]), key)
        with patch.dict(korean):
            del korean["title"]
            del korean["title_description"]
            html = self.client.get("/").get_data(as_text=True)
            self.assertIn("<title>Dice Tray | TRPG Dice Roller</title>", html)
            self.assertIn('<html lang="ko">', html)

    def test_english_results_history_and_errors(self):
        self.client.set_cookie("language", "en")
        error = self.client.post("/", data={"expression": "d7"})
        self.assertEqual(error.status_code, 400)
        self.assertIn('role="alert">Choose d4', error.get_data(as_text=True))
        self.client.post("/", data={"expression": "d6"})
        with patch("app.random.randint", return_value=4):
            result = self.client.post("/", data={
                "expression": "d20+3", "mode": "advantage", "repeat_count": 2,
            })
        url = result.headers["Location"]
        html = self.client.get(url).get_data(as_text=True)
        self.assertIn("d20+3 · Keep high · 2 rolls", html)
        self.assertIn('<span class="times">1 roll</span>', html)
        self.assertIn("<span>Round 2</span>", html)
        self.assertEqual(html.count("<output>7</output>"), 2)
        self.client.delete_cookie("language")
        html = self.client.get(url).get_data(as_text=True)
        self.assertIn("d20+3 · 큰 값 · 2회", html)
        self.assertEqual(html.count("<output>7</output>"), 2)
        self.assertIn("최근 굴림 <span>2</span>", html)
