from string import Formatter
import unittest
import xml.etree.ElementTree as ET
from unittest.mock import patch

from app import app
from i18n import MESSAGES


class DiceTrayTests(unittest.TestCase):
    def test_search_discovery(self):
        client = app.test_client()
        origin = "https://dicetray.vercel.app"
        robots = client.get("/robots.txt")
        self.assertEqual(robots.status_code, 200)
        self.assertEqual(robots.mimetype, "text/plain")
        self.assertIn(f"Sitemap: {origin}/sitemap.xml", robots.text)
        sitemap = client.get("/sitemap.xml")
        self.assertEqual(sitemap.status_code, 200)
        self.assertEqual(sitemap.mimetype, "application/xml")
        root = ET.fromstring(sitemap.data)
        urls = [node.text for node in root.findall("{*}url/{*}loc")]
        self.assertEqual(urls, [f"{origin}/", f"{origin}/?lang=en", f"{origin}/?lang=ko"])
        for url in urls:
            path = url.removeprefix(origin)
            response = client.get(path)
            self.assertEqual(response.status_code, 200)
            self.assertNotIn("noindex", response.headers.get("X-Robots-Tag", "").lower())
            self.assertIn(f'<link rel="canonical" href="{url}">', response.text)
            for language in ("en", "ko"):
                self.assertIn(f'hreflang="{language}" href="{origin}/?lang={language}"', response.text)

    def setUp(self):
        self.client = app.test_client()
        self.client.environ_base["HTTP_ACCEPT_LANGUAGE"] = "ko-KR"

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
                        "/api/roll", data={"expression": expression, "modifier": modifier, "mode": mode},
                    )
                self.assertEqual(result.status_code, 200)
                self.assertEqual(result.json["rounds"][0]["total"], total)

    def test_dice_icons_and_result(self):
        html = self.client.get("/").get_data(as_text=True)
        for sides in (4, 6, 8, 10, 12, 20, 100):
            self.assertIn(f'<symbol id="d{sides}"', html)
            self.assertIn(f'<use href="#d{sides}"/>', html)
        self.assertNotIn('id="roll-data"', html)
        self.assertIn('name="skip_animation"', html)

    def test_invalid_rolls_are_not_saved(self):
        for modifier in ("++1", "+", "1.5", "10000"):
            response = self.client.post("/api/roll", data={"expression": "d6", "modifier": modifier})
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.json, {"error": "error.modifier"})
        for expression, mode in [("2d6++1", "normal"), ("100d6", "normal"), ("0d6", "normal"), ("d7", "normal"), ("2d20", "disadvantage"), ("d20", "bad"), ("2d6", "advantage")]:
            with self.subTest(expression=expression, mode=mode):
                response = self.client.post("/api/roll", data={"expression": expression, "mode": mode})
                self.assertEqual(response.status_code, 400)

    def test_reject_noncanonical_repeat_counts(self):
        for value in ("01", "+1", " 1", "1 ", "１", "1" * 5000):
            with self.subTest(value=value):
                response = self.client.post("/api/roll", data={"expression": "d6", "repeat_count": value})
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json, {"error": "error.repeat"})

    def test_invalid_repeat_count(self):
        with patch("app.random.randint") as random_face:
            for value in ("", "0", "-1", "21", "1.5", "abc"):
                response = self.client.post("/api/roll", data={"expression": "d6", "repeat_count": value})
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json, {"error": "error.repeat"})
            random_face.assert_not_called()

    def test_round_details(self):
        for mode, chosen in (("normal", None), ("advantage", 5), ("disadvantage", 2)):
            for sides in (4, 6, 8, 10, 12, 20, 100):
                dice = ("2" if mode == "normal" else "") + f"d{sides}"
                high = min(sides, 5)
                with self.subTest(dice=dice, mode=mode), patch("app.random.randint", side_effect=[2, high, 2, 2]):
                    result = self.client.post("/api/roll", data={
                        "expression": dice + "-1", "mode": mode, "repeat_count": "2",
                    }).json
                pick = high if mode == "advantage" else chosen
                self.assertEqual(result, {"dice": dice, "mode": mode, "rounds": [
                    dict(faces=[2, high], chosen=pick, modifier=-1, total=(pick or 2 + high) - 1),
                    dict(faces=[2, 2], chosen=2 if pick else None, modifier=-1, total=1 if pick else 3),
                ]})

    def test_maximum_roll(self):
        with patch("app.random.randint", return_value=100) as random_face:
            response = self.client.post("/api/roll", data={"expression": "99d100", "repeat_count": "20"})
        self.assertEqual(random_face.call_count, 1980)
        self.assertEqual([r["total"] for r in response.json["rounds"]], [9900] * 20)

    def test_no_server_history(self):
        initial = self.client.get("/").data
        self.client.post("/api/roll", data={"expression": "d6"})
        self.assertEqual(self.client.get("/?result=1").data, initial)
        self.assertEqual(self.client.post("/").status_code, 405)

    def test_full_expression_applies_modifier_once(self):
        for expression, modifier, expected in [
            ("2D6+3", "+3", 11), ("2d6+3", "3", 11), ("2d6-2", "-2", 6), ("2d6-2", "", 6)
        ]:
            with self.subTest(expression=expression, modifier=modifier), patch("app.random.randint", return_value=4):
                response = self.client.post("/api/roll", data={"expression": expression, "modifier": modifier})
                self.assertEqual(response.json["rounds"][0]["total"], expected)
        self.assertEqual(self.client.post("/api/roll", data={"expression": "d6+2", "modifier": "-1"}).status_code, 400)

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

    def test_shared_link_uses_its_language_and_common_image(self):
        origin = "https://dicetray.vercel.app"
        for language, other, title, description in (
            ("ko", "en", "다이스 트레이", "TRPG 주사위 굴리기"),
            ("en", "ko", "Dice Tray", "TRPG Dice Roller"),
        ):
            with self.subTest(language=language):
                self.client.set_cookie("language", other)
                response = self.client.get(f"/?lang={language}", headers={"Accept-Language": other})
                html = response.get_data(as_text=True)
                url = f"{origin}/?lang={language}"
                self.assertIn(f'<html lang="{language}">', html)
                self.assertIn(f'property="og:url" content="{url}"', html)
                self.assertIn(f'property="og:title" content="{title}"', html)
                self.assertIn(f'property="og:description" content="{description}"', html)
                self.assertIn(f'property="og:image" content="{origin}/static/images/social-preview.jpg"', html)
                self.assertIn(f'value="{url}" readonly', html)
                self.assertNotIn("Set-Cookie", response.headers)
                fallback = self.client.get("/?lang=invalid").get_data(as_text=True)
                self.assertIn(f'<html lang="{other}">', fallback)
                self.assertIn(f'property="og:url" content="{origin}/"', fallback)
                self.assertIn(f'value="{origin}/?lang={other}" readonly', fallback)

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
