from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from contextlib import closing
from unittest.mock import patch

from app import app


class DiceTrayTests(unittest.TestCase):
    def setUp(self):
        directory = self.enter_directory()
        instance = patch.object(app, "instance_path", directory)
        instance.start()
        self.addCleanup(instance.stop)
        self.db_path = Path(directory) / "rolls.sqlite3"
        self.client = app.test_client()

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
        self.assertNotIn('class="rolling-die"', html)
        response = self.client.post("/", data={"expression": "2D6", "modifier": "+3"}, follow_redirects=True)
        self.assertIn('class="rolling-die" aria-hidden="true"><use href="#d6"/>', response.get_data(as_text=True))

    def test_invalid_rolls_are_not_saved(self):
        for modifier in ("++1", "+", "1.5", "10000"):
            response = self.client.post("/", data={"expression": "d6", "modifier": modifier})
            self.assertEqual(response.status_code, 400)
            self.assertIn('role="alert"', response.get_data(as_text=True))
        for expression, mode in [("2d6++1", "normal"), ("100d6", "normal"), ("0d6", "normal"), ("d7", "normal"), ("2d20", "disadvantage"), ("d20", "bad"), ("d6", "advantage")]:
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
