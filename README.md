# 다이스 트레이

Flask와 SQLite로 만든 로컬 TRPG 다이스 롤러입니다. 주사위 버튼을 선택하거나 수식(예: `2d6`)을 입력하고, 보정치(예: `+3`, `-1`)를 별도로 입력한 뒤 **굴리기**를 누르세요. d20 한 개에는 이점과 불리를 적용할 수 있습니다. 최근 굴림을 선택하면 수식, 보정치, 방식이 입력란에 채워집니다.

## 기술 스택

| 역할 | 기술 |
| --- | --- |
| 언어 | Python 3 |
| 웹 프레임워크 | Flask |
| HTML 템플릿 | Jinja2 |
| 굴림 기록 저장 | SQLite |
| 자동 테스트 | Python 표준 라이브러리 `unittest` |

## 로컬 실행

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m flask --app app run
```

브라우저에서 [다이스 트레이](http://127.0.0.1:5000)를 엽니다. 굴림은 `instance/rolls.sqlite3`에 저장됩니다.

## CodeRabbit 리뷰

GitHub 저장소를 [CodeRabbit](https://docs.coderabbit.ai/getting-started/quickstart)에 연결한 뒤 굴림 로직을 담은 PR을 열면 리뷰를 받을 수 있습니다. 음수 보정치, 잘못된 수식, 이점·불리의 눈 선택을 첫 리뷰에서 살펴볼 수 있습니다.

## 개발과 검증

1. [v1 기능 명세](docs/spec.md)에 변경할 동작과 완료 기준을 적습니다.
2. [PR 분할 기준과 v1 순서](docs/pr-plan.md)에 따라 작업을 나누고, 브랜치에서 구현한 뒤 [테스트](#테스트)를 실행합니다.
3. [PR과 커밋 메시지 작성 가이드](docs/pr-commit-guide.md)에 따라 변경 이유와 검증 결과를 적고, 화면을 변경했다면 스크린샷을 첨부합니다.
4. CodeRabbit 코멘트를 확인하고 필요한 수정과 재검증을 마친 뒤 병합합니다.

## 테스트

[로컬 실행](#로컬-실행)의 가상 환경 생성과 패키지 설치를 마친 뒤, 프로젝트 루트에서 실행합니다.

```sh
.venv/bin/python -m unittest discover -s tests -v
```

테스트는 임시 SQLite DB를 사용합니다. 실제 굴림 기록에는 영향을 주지 않습니다.
