import json
from pathlib import Path

from flask import request

LANGUAGES = {"en": "English", "ko": "한국어"}
DEFAULT = "en"
LOCALES = Path(__file__).parent / "locales"
MESSAGES = {
    code: json.loads((LOCALES / f"{code}.json").read_text(encoding="utf-8"))
    for code in LANGUAGES
}


def language_context():
    preference = request.cookies.get("language")
    if preference not in LANGUAGES:
        preference = ""
    detected = DEFAULT
    for tag, quality in request.accept_languages:
        code = tag.lower().split("-")[0]
        if quality > 0 and code in LANGUAGES:
            detected = code
            break
    shared_language = request.args.get("lang")
    if shared_language not in LANGUAGES:
        shared_language = ""
    language = shared_language or preference or detected
    messages = {**MESSAGES[DEFAULT], **MESSAGES[language]}

    def translate(key, **values):
        return messages[key].format(**values)

    return dict(
        language=language, languages=LANGUAGES, detected=detected,
        preference=preference, shared_language=shared_language, messages=messages, t=translate,
    )
