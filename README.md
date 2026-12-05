# 다이스 트레이

Flask와 SQLite로 만든 로컬 TRPG 다이스 롤러입니다. 빠른 주사위 버튼이나 `2d6+3` 같은 수식을 사용해 굴릴 수 있습니다. `d20`에는 이점과 불리를 적용할 수 있고, 최근 굴림은 클릭해서 다시 굴릴 수 있습니다.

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
2. 기능 하나를 브랜치에서 구현하고 아래 테스트를 실행합니다.
3. PR에 변경 이유, 검증 결과, 화면 변경이 있으면 스크린샷을 적습니다.
4. CodeRabbit 코멘트를 확인하고 필요한 수정과 재검증을 마친 뒤 병합합니다.

```sh
.venv/bin/python -m unittest discover -s tests -v
```

테스트는 임시 SQLite DB를 사용합니다. 실제 굴림 기록에는 영향을 주지 않습니다.
