---
title: 'Airflow Context로 시간별 파일 적재하기: data_interval, Jinja, PostgresHook'
pubDate: 2026-12-28
description: '위키백과 조회 수를 날마다 PostgreSQL에 쌓는 DAG이 엉뚱한 한 시간만 세고도 성공했다. 실행이 맡은 날짜를 Context에서 꺼내는 방법과, 그 날짜에 맞는 파일을 고르는 방법을 정리했다. KeyError: data_interval_start가 나는 이유도 담았다.'
---

위키백과에서 회사 문서 다섯 개가 하루에 몇 번 조회됐는지 세는 DAG을 만들었다. 네 태스크가 모두 성공했고, 테이블에는 이런 숫자가 쌓였다.

| 문서 | 조회 수 |
| --- | --- |
| Facebook | 746 |
| Google | 642 |
| Microsoft | 133 |
| Apple | 113 |
| Amazon | 8 |

하루치가 아니었다. 이 DAG은 12월 27일을 맡기면 **26일 밤 11시부터 자정까지, 한 시간만 세고 있었다.** 문서 다섯 개가 모두 있고 음수도 없어서, 표만 봐서는 알 수 없었다. 파일을 고를 때 시각 하나를 잘못 넣은 탓이었다.

시각은 모두 UTC이고, 동작은 Airflow 3.4.1에서 확인했다.

## 한눈에 보기

| 하려는 일 | 방법 |
| --- | --- |
| [태스크에서 처리할 날짜 꺼내기](#task-함수-인자-이름으로-받기) | 함수의 인자 이름을 `data_interval_start`로 적는다. 이 실행이 처리할 구간이 시작하는 시각이 들어온다. |
| [명령어와 SQL에 날짜 넣기](#명령어와-sql-jinja-템플릿) | `{{ data_interval_start }}`라고 적으면 실행할 때 값으로 바뀐다. |
| [날짜에 맞는 파일 고르기](#간격의-시작을-이름에-넣으면-전날을-센다) | 이름에 적힌 시각이 구간의 시작인지 끝인지 먼저 확인한다. 위키미디어는 끝이다. |
| [다시 돌려도 안전하게 저장하기](#postgreshook으로-저장하기-delete와-insert를-한-트랜잭션으로) | 그날의 행을 지우고 다시 넣는다. 둘을 함께 커밋한다. |
| [여러 서버에서 태스크를 돌리기](#워커가-여럿일-때-공유-저장소와-xcom) | 파일은 공유 저장소에 두고 다음 태스크에는 경로만 넘긴다. |
| [`KeyError: data_interval_start`가 날 때](#keyerror-data_interval_start가-날-때) | 처리할 구간이 없는 실행이다. 날짜를 붙여 실행하지 말고, 그날의 실행을 다시 돌리거나 새로 만든다. |
| [실행을 구별하기](#logical_date-data_interval_start-run_id의-차이) | 모든 실행에 있는 `run_id`를 쓴다. |

## 데이터 간격(data interval): 실행마다 맡은 구간

27일의 조회 수는 27일이 다 지나야 셀 수 있다. 그래서 27일 치를 세는 실행은 28일 0시에 시작한다.

이때 태스크가 오늘 날짜를 보고 파일을 고르면 28일 파일을 찾는다. 사흘 뒤에 같은 실행을 다시 돌리면 31일 파일을 찾는다. 둘 다 27일이 아니다.

Airflow는 실행마다 어느 구간을 맡았는지 적어 둔다. 이 구간이 **데이터 간격**이다. 27일 치 실행에는 이렇게 적혀 있고, 나중에 다시 돌려도 그대로다.

| 이름 | 27일 치 실행의 값 |
| --- | --- |
| `data_interval_start` | 27일 0시 |
| `data_interval_end` | 28일 0시 |

Airflow 3에서는 스케줄을 `CronDataIntervalTimetable("@daily", timezone="UTC")`로 적어야 하루짜리 간격이 생긴다. `"@daily"`라고만 적으면 [시작과 끝이 같은 시각이 된다](/posts/airflow-scheduling/#airflow-3에서-daily의-간격이-0으로-나올-때).

## Context에서 데이터 간격 꺼내기

태스크가 실행될 때 Airflow는 그 실행의 정보를 딕셔너리 하나에 담아 준다. 이것이 **Context**다. 데이터 간격도 여기에 들어 있다.

### @task 함수: 인자 이름으로 받기

함수의 인자를 Context에 있는 이름으로 적으면 값이 들어온다.

```python
from airflow.sdk import task

@task
def show_interval(data_interval_start, data_interval_end):
    print(data_interval_start, data_interval_end)
```

27일 치 실행의 로그에는 이렇게 찍힌다.

```text
2026-12-27 00:00:00+00:00 2026-12-28 00:00:00+00:00
```

자주 쓰는 이름은 이 정도다.

| 이름 | 담긴 것 |
| --- | --- |
| `data_interval_start`, `data_interval_end` | 맡은 간격의 시작과 끝 |
| `run_id` | 실행마다 다른 이름 |
| `logical_date` | 스케줄이 실행에 붙인 날짜. [간격의 시작과 다를 수 있다](#logical_date-data_interval_start-run_id의-차이) |
| `ti` | 지금 도는 태스크의 정보. `ti.try_number`는 몇 번째 시도인지 알려 준다 |
| `params` | DAG에 적어 두거나 실행할 때 넘긴 값 |

### 태스크가 부르는 함수: get_current_context()

뒤에서 만들 DAG은 센 결과를 CSV 파일에 적고, 다음 태스크가 그 파일을 읽는다. 두 태스크가 같은 이름을 쓰도록 이름 만드는 코드를 함수로 떼어 낸다.

이 함수에는 `@task`가 없어서 인자가 저절로 채워지지 않는다. 대신 `get_current_context()`를 불러 Context를 통째로 받는다.

```python
from airflow.sdk import get_current_context

def csv_name():
    start = get_current_context()["data_interval_start"]
    return start.strftime("counts-%Y%m%d.csv")  # counts-20261227.csv
```

`get_current_context()`는 태스크가 도는 동안에만 부를 수 있다. 함수 밖에 적으면 Airflow가 DAG 파일을 읽을 때 불리는데, 그때는 실행 중인 태스크가 없어서 오류가 난다.

### 명령어와 SQL: Jinja 템플릿

`BashOperator`의 명령어는 문자열이라 인자로 값을 받을 수 없다. 값이 들어갈 자리를 `{{ }}`로 적어 두면, 태스크를 실행할 때 Airflow가 Context의 값으로 채운다. 이렇게 빈자리가 있는 문자열을 **Jinja 템플릿**이라고 한다.

```python
from airflow.providers.standard.operators.bash import BashOperator

BashOperator(
    task_id="print_day",
    bash_command="echo {{ data_interval_start.strftime('%Y/%m/%d') }}",
)
# 2026/12/27
```

모든 인자가 채워지지는 않는다. `BashOperator`에서는 `bash_command`, `env`, `cwd` 세 가지다. 다른 인자에 적은 `{{ }}`는 글자 그대로 남는다. 어떤 인자가 채워지는지는 연산자(operator)마다 다르고, 그 연산자의 `template_fields`에 적혀 있다.

## 위키미디어 페이지뷰 파일에서 하루치 고르기

처음 만든 DAG도 데이터 간격은 제대로 꺼냈다. 틀린 것은 그 시각으로 파일을 고르는 코드였다.

위키미디어는 문서별 조회 수를 한 시간에 파일 하나씩 [공개한다](https://dumps.wikimedia.org/other/pageviews/). 압축을 풀면 한 줄에 문서 하나가 적혀 있다.

```text
en Main_Page 42 0
```

영어 위키백과(`en`)의 `Main_Page` 문서가 한 시간 동안 42번 조회됐다는 뜻이다. 마지막 칸은 응답 크기를 적던 자리인데, 이제는 집계하지 않아 늘 0이다.

### 간격의 시작을 이름에 넣으면 전날을 센다

파일 이름에는 날짜와 시각이 들어간다. 처음에는 간격의 시작을 그대로 넣었다.

```python
name = data_interval_start.strftime("pageviews-%Y%m%d-%H0000.gz")
# 27일 치 실행: pageviews-20261227-000000.gz
```

27일 0시부터 센 파일처럼 보이지만, 안에는 **26일 23시부터 24시까지**의 조회 수가 들어 있다. 위키미디어는 한 시간을 세고 나서 [그 시간이 끝난 시각](https://wikitech.wikimedia.org/wiki/Analytics/Data_Lake/Traffic/Pageviews)을 이름에 적는다.

### 1시 파일부터 이튿날 0시 파일까지 24개를 모은다

27일의 첫 한 시간은 0시에 시작해 1시에 끝난다. 그래서 이름이 27일 1시인 파일에 있다. 마지막 한 시간은 23시에 시작해 28일 0시에 끝나므로, 이름이 28일 0시인 파일에 있다.

```runs 27일을 맡은 실행이 세는 구간
날짜: 12월 26일, 27일, 28일
고르기: 파일을 고르는 방법
= 간격의 시작으로 파일 하나
맡은 간격: 27일-28일, 실행 28일
센 구간: 26일 23시-27일, 실행 28일
고른 파일: 이름이 27일 0시인 하나 !
= 간격 안에서 끝나는 파일 모두
맡은 간격: 27일-28일, 실행 28일
센 구간: 27일-28일, 실행 28일
고른 파일: 이름이 27일 1시부터 28일 0시까지인 24개
```

코드로는 간격의 시작에 한 시간을 더하고, 간격의 끝에 닿을 때까지 한 시간씩 늘린다.

```python
from airflow.sdk import get_current_context

def dump_hours():
    """받을 파일의 시각을 하나씩 낸다"""
    context = get_current_context()
    hour = context["data_interval_start"].add(hours=1)
    while hour <= context["data_interval_end"]:
        yield hour
        hour = hour.add(hours=1)

def dump_name(hour):
    return hour.strftime("pageviews-%Y%m%d-%H0000.gz")
```

### 다른 곳의 시간별 파일을 받을 때 확인할 것

1. 이름에 적힌 시각이 구간의 시작인지 끝인지 본다. 파일을 만드는 쪽의 문서에서 찾는다.
2. 하루치라면 파일이 몇 개여야 하는지 정하고, 고른 파일의 수와 견준다.

## 하루치를 세어 PostgreSQL에 저장하는 DAG

고른 파일 24개를 받아 세고, 저장하고, 확인하는 태스크를 차례로 만든다. 앞에서 만든 `csv_name()`, `dump_hours()`, `dump_name()`도 같은 파일에 둔다.

### 파일을 내려받아 문서별로 세기

처음 표에는 틀린 것이 하나 더 있었다. `Apple`과 `Amazon`은 회사 문서가 아니다. 영어 위키백과에서 `Apple`은 과일 문서이고, `Amazon`은 이름이 같은 여러 문서를 안내하는 문서다. 회사를 세려면 `Apple_Inc.`와 `Amazon_(company)`라고 적는다.

```python
import csv
import gzip
from datetime import timedelta
from pathlib import Path

import requests
from airflow.sdk import task

BASE_URL = "https://dumps.wikimedia.org/other/pageviews"
WORK_DIR = Path("/tmp/wikipedia_pageviews")
PAGES = ("Google", "Amazon_(company)", "Apple_Inc.", "Microsoft", "Facebook")

@task(retries=4, retry_delay=timedelta(minutes=30))
def extract_pageviews_dump():
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    for hour in dump_hours():
        url = f"{BASE_URL}/{hour:%Y/%Y-%m}/{dump_name(hour)}"
        headers = {"User-Agent": "airflow-wikipedia-pageviews/1.0 (you@example.com)"}
        with requests.get(url, headers=headers, stream=True, timeout=60) as response:
            response.raise_for_status()
            with (WORK_DIR / dump_name(hour)).open("wb") as f:
                for chunk in response.iter_content(chunk_size=1024 * 1024):
                    f.write(chunk)

@task
def transform_pageviews():
    hours = list(dump_hours())
    if len(hours) != 24:
        raise ValueError(f"하루치 파일은 24개여야 하는데 {len(hours)}개다")

    counts = dict.fromkeys(PAGES, 0)
    for hour in hours:
        with gzip.open(WORK_DIR / dump_name(hour), "rt", encoding="utf-8") as f:
            for line in f:
                fields = line.split(" ")
                if fields[0] == "en" and fields[1] in counts:
                    counts[fields[1]] += int(fields[2])
    with (WORK_DIR / csv_name()).open("w", newline="", encoding="utf-8") as f:
        csv.writer(f).writerows(counts.items())
```

돌리기 전에 알아 둘 것이 세 가지 있다.

- **메일 주소:** `User-Agent`에 적은 것을 자기 주소로 바꾼다. 위키미디어는 자동으로 접속하는 프로그램에 연락처를 적으라고 [요구한다](https://phabricator.wikimedia.org/T400119).
- **모바일 조회:** `en.m`이라는 코드로 따로 적혀 있다. 이 DAG은 `en`만 세므로 빠진다.
- **내려받은 파일:** 지우는 코드가 없다. 날마다 돌린다면 센 뒤에 지우는 태스크를 더한다.

### PostgresHook으로 저장하기: DELETE와 INSERT를 한 트랜잭션으로

센 값을 넣을 테이블을 만든다. 어느 날의 숫자인지 알 수 있게 간격의 시작을 함께 저장한다.

```sql
CREATE TABLE pageview_counts (
    pagename       text,
    pageviewcount  bigint,
    interval_start timestamptz,
    PRIMARY KEY (interval_start, pagename)
);
```

데이터베이스의 주소와 비밀번호는 코드에 적지 않고 Airflow 화면의 Admin, Connections에 저장한다. 저장한 접속 정보 하나를 **Connection**이라고 한다. 코드에는 그 ID만 적는다.

Connection에 적힌 정보로 접속해 요청을 보내는 클래스가 **Hook**이다. PostgreSQL에는 `PostgresHook`을 쓴다.

```python
from airflow.providers.postgres.hooks.postgres import PostgresHook

@task
def load_pageviews_to_postgres():
    start = get_current_context()["data_interval_start"]
    with (WORK_DIR / csv_name()).open(newline="", encoding="utf-8") as f:
        rows = [(name, int(views), start) for name, views in csv.reader(f)]

    hook = PostgresHook(postgres_conn_id="test_postgres")
    with hook.get_conn() as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM pageview_counts WHERE interval_start = %s", (start,))
        cur.executemany(
            "INSERT INTO pageview_counts (pagename, pageviewcount, interval_start)"
            " VALUES (%s, %s, %s)",
            rows,
        )
```

27일 치를 다시 돌릴 수 있게 INSERT 앞에 DELETE를 둔다. INSERT만 하면 이미 있는 27일의 행과 기본 키가 겹쳐 실패한다. 먼저 지우면 몇 번을 돌려도 27일의 행은 다섯 개다.

두 명령은 함께 커밋한다. DELETE만 커밋된 채 INSERT가 실패하면 27일의 숫자가 사라진다. `with hook.get_conn() as conn`은 블록이 끝까지 돌면 둘을 한꺼번에 커밋하고, 중간에 오류가 나면 둘 다 되돌린다. 이렇게 함께 커밋되거나 함께 취소되는 묶음이 **트랜잭션**이다.

`apache-airflow-providers-postgres`가 7.0보다 낮으면 대개 psycopg2라는 예전 라이브러리로 접속한다. 그러면 블록이 끝나도 연결이 열린 채 남으니 `contextlib.closing`으로 닫는다. `closing`은 연결을 닫기만 하고, 커밋은 그다음에 적은 `conn`이 한다.

```python
with closing(hook.get_conn()) as conn, conn, conn.cursor() as cur:
```

### 저장한 값 검증하기: 행의 수와 파일의 수

저장이 끝나면 행이 다섯 개인지, 음수가 없는지 확인한다.

```python
@task
def validate_pageviews_in_postgres():
    start = get_current_context()["data_interval_start"]
    hook = PostgresHook(postgres_conn_id="test_postgres")
    total, invalid = hook.get_first(
        "SELECT COUNT(*), COUNT(*) FILTER (WHERE pageviewcount < 0)"
        " FROM pageview_counts WHERE interval_start = %s",
        parameters=(start,),
    )
    if total != len(PAGES) or invalid:
        raise ValueError(f"행 {total}개, 잘못된 값 {invalid}개")
```

한 시간만 센 처음 DAG도 이 검사는 통과한다. 그때도 행은 다섯 개였고 음수는 없었다.

그래서 `transform_pageviews()`가 세기 전에 파일이 24개인지 확인하게 했다. 파일을 하나만 고르면 여기서 멈춘다.

개수가 맞아도 하루가 밀렸을 수는 있다. 처음 돌린 날에는 내려받은 파일의 이름도 본다. 27일 치라면 27일 1시에서 시작해 28일 0시로 끝나야 한다.

### 파일이 올라올 때까지 기다리기: TimeDeltaSensor

이 태스크들을 바로 이으면 내려받기가 404로 실패하기 쉽다. 27일 치 실행은 28일 0시에 시작하는데, 마지막 파일에는 28일 0시 직전까지의 조회 수가 들어간다. 시작하자마자 받으려 하면 아직 올라와 있지 않을 것이다.

위키미디어 담당자는 [2022년의 답변](https://www.mail-archive.com/analytics@lists.wikimedia.org/msg05451.html)에서 집계에 50분쯤, 공개 서버로 복사하는 데 적어도 한 시간이 걸린다고 했다. 더하면 거의 두 시간이다.

그래서 첫 태스크로 `TimeDeltaSensor`를 둔다. 간격이 끝난 때부터 정한 시간만큼 기다리는 태스크다. 여기서는 넉넉하게 세 시간을 기다린다. 그래도 파일이 없으면 내려받는 태스크가 30분마다 네 번까지 다시 시도한다.

```python
import pendulum
from airflow.providers.standard.sensors.time_delta import TimeDeltaSensor
from airflow.sdk import DAG, CronDataIntervalTimetable

with DAG(
    dag_id="daily_wikipedia_pageviews",
    start_date=pendulum.datetime(2026, 1, 1),
    schedule=CronDataIntervalTimetable("@daily", timezone="UTC"),
    catchup=False,
):
    wait_for_dumps = TimeDeltaSensor(
        task_id="wait_for_dumps",
        delta=timedelta(hours=3),
        deferrable=True,  # 기다리는 동안 다른 태스크가 돌 자리를 비워 둔다
    )
    (
        wait_for_dumps
        >> extract_pageviews_dump()
        >> transform_pageviews()
        >> load_pageviews_to_postgres()
        >> validate_pageviews_in_postgres()
    )
```

환경에 따라 맞춰야 할 것이 있다.

- **기다릴 시간:** 2022년과 다를 수 있으니, 파일 목록에 적힌 시각을 보고 정한다.
- **`deferrable=True`:** 기다리는 일을 triggerer라는 별도 프로세스에 맡기는 설정이다. 이 프로세스가 떠 있지 않으면 `wait_for_dumps`가 끝나지 않는다. `airflow triggerer`로 띄운다.
- **Airflow 3.1까지:** `CronDataIntervalTimetable`을 `airflow.timetables.interval`에서 가져온다.

## 워커가 여럿일 때: 공유 저장소와 XCom

이 DAG은 앞 태스크가 `/tmp`에 둔 파일을 다음 태스크가 읽는다. 모든 태스크가 한 서버에서 돌 때만 된다.

태스크를 실행하는 프로세스를 워커(worker)라고 한다. 워커가 서버 두 대에 나뉘어 있으면 서버 A에서 내려받은 파일을 서버 B에서 세게 될 수 있다. B의 `/tmp`에는 파일이 없으니 실패한다.

이럴 때는 파일을 Amazon S3나 Google Cloud Storage처럼 모든 서버가 볼 수 있는 곳에 둔다.

다음 태스크에는 파일의 경로만 넘긴다. 태스크 사이에 이런 작은 값을 넘기는 기능이 **XCom**이다. 파일 내용처럼 큰 것은 XCom에 싣지 않는다.

## KeyError: data_interval_start가 날 때

만든 DAG을 바로 시험해 보려고 `airflow dags trigger`로 실행하면 내려받는 태스크가 이 오류로 실패한다. 날짜 없이 실행하면 맡은 간격이 없어서, Context에 `data_interval_start`라는 이름이 아예 없다.

오류는 세 시간 뒤에야 보인다. 첫 태스크 `wait_for_dumps`는 간격이 없으면 실행한 때부터 세 시간을 기다리기 때문이다.

- **함수 인자로 받았을 때:** `KeyError` 대신 인자가 빠졌다는 `TypeError`가 난다.
- **asset으로 시작된 실행:** 다른 DAG이 데이터를 갱신하면 따라 시작되는 실행이다. 여기에도 간격이 없어 같은 오류가 난다.

### `--logical-date`를 붙이면 다른 날을 센다

`--logical-date`로 날짜를 적으면 오류는 사라진다. 하지만 Airflow 3은 적은 날짜와 상관없이 **가장 최근에 끝난 간격**을 맡긴다. 28일 낮에 20일을 적어 실행하면 27일을 세고 성공한다.

지난 날을 돌리는 방법은 그날의 실행이 있는지에 따라 다르다.

| 그날의 실행 | 방법 |
| --- | --- |
| 있다 | 그 실행을 초기화해서 다시 돌린다([clear](/posts/airflow-scheduling/#실패한-날-다시-돌리기-clear)) |
| 없다 | 지난 날짜의 실행을 새로 만든다([백필](/posts/airflow-scheduling/#지난-날-채우기-백필backfill과-catchup)) |

## logical_date, data_interval_start, run_id의 차이

`--logical-date`에 적은 20일은 그 실행의 `logical_date`가 된다. 그런데 실제로 센 날은 27일이었다. `logical_date`는 처리할 날짜와 다를 수 있다.

스케줄로 시작된 실행도 그렇다. 똑같이 28일 0시에 시작해도 스케줄을 적은 방법에 따라 값이 다르다. 날짜 없이 직접 실행하면 값이 아예 없다.

| 실행 | `logical_date` | 데이터 간격 |
| --- | --- | --- |
| `CronDataIntervalTimetable("@daily")` | 27일 0시 | 27일 0시부터 28일 0시까지 |
| `"@daily"` (Airflow 3의 기본값) | 28일 0시 | 28일 0시부터 28일 0시까지 |
| 날짜 없이 직접 실행 | 없음 | 없음 |

`logical_date`는 비어 있을 수 있어서 실행을 구별하는 데도 쓸 수 없다. 로그나 파일이 어느 실행의 것인지 적어 둘 때는 `run_id`를 쓴다. 모든 실행에 있고, 실행을 초기화해서 다시 돌려도 바뀌지 않는다.

## 참고 자료

『Apache Airflow 기반의 데이터 파이프라인』 4장을 공부하며 정리했다. 위키백과 페이지뷰 실습도 이 책의 예제를 따랐고, 코드는 Airflow 3에 맞춰 다시 썼다.

동작은 Airflow 공식 문서의 [Templates reference](https://airflow.apache.org/docs/apache-airflow/3.4.1/templates-ref.html)를, 파일의 형식과 이름은 위키미디어의 [Pageviews](https://wikitech.wikimedia.org/wiki/Analytics/Data_Lake/Traffic/Pageviews) 설명을 참고했다.
