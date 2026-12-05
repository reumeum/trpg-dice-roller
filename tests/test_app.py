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
            ("2d6+3", "normal", [4, 5], 12),
            ("2d6-1", "normal", [4, 5], 8),
            ("d20+2", "advantage", [7, 16], 18),
            ("d20+2", "disadvantage", [7, 16], 9),
        ]
        for expression, mode, faces, total in cases:
            with self.subTest(expression=expression, mode=mode):
                with patch("app.random.randint", side_effect=faces):
                    result = self.client.post(
                        "/", data={"expression": expression, "mode": mode},
                        follow_redirects=True,
                    )
                self.assertEqual(result.status_code, 200)
                self.assertIn(f"<output>{total}</output>", result.get_data(as_text=True))

    def test_invalid_rolls_are_not_saved(self):
        for expression, mode in [("2d6++1", "normal"), ("d7", "normal"), ("d6", "advantage")]:
            with self.subTest(expression=expression, mode=mode):
                response = self.client.post("/", data={"expression": expression, "mode": mode})
                self.assertEqual(response.status_code, 400)
        with closing(sqlite3.connect(self.db_path)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM rolls").fetchone(), (0,))

    def test_refresh_preserves_one_record(self):
        with patch("app.random.randint", return_value=5):
            response = self.client.post("/", data={"die": "d6"})
        self.assertEqual(response.status_code, 303)
        for _ in range(2):
            result = self.client.get(response.headers["Location"])
            self.assertIn("<output>5</output>", result.get_data(as_text=True))
        with closing(sqlite3.connect(self.db_path)) as db:
            self.assertEqual(db.execute("SELECT expression, total FROM rolls").fetchall(), [("d6", 5)])
