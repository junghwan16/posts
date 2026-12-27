---
title: 'Airflow Context로 시간별 파일 적재하기: data_interval, Jinja, PostgresHook'
pubDate: 2026-12-28
description: 'data_interval_start를 태스크에서 꺼내는 방법과 KeyError가 나는 이유, 그 시각으로 위키백과 페이지뷰 파일을 골라 PostgreSQL에 저장하는 DAG을 정리했다. 파일 이름의 시각이 구간의 끝이면 간격의 시작을 그대로 넣었을 때 전날을 센다.'
---

Airflow는 실행마다 시간의 한 구간, 곧 데이터 간격(data interval)을 맡긴다. 하루에 한 번 도는 DAG에서 27일을 맡은 실행이라면 27일 0시부터 28일 0시까지다. 이 글은 태스크가 그 간격을 꺼내 파일 이름과 데이터베이스에 쓰는 방법을 정리한 것이다.

꺼내는 데는 한 줄이면 된다. 틀리기 쉬운 곳은 그 시각으로 파일을 고를 때다. **위키미디어 페이지뷰 파일의 이름에 적힌 시각은 구간의 시작이 아니라 끝이다.** 간격의 시작을 그대로 넣으면 전날의 마지막 한 시간을 세고도 실행은 성공으로 끝난다.

시각은 모두 UTC로 적었고, 동작은 Airflow 3.4.1에서 확인했다. 간격이 길이 0으로 나온다면 [Airflow 3에서 @daily의 간격이 0으로 나올 때](/posts/airflow-scheduling/#airflow-3에서-daily의-간격이-0으로-나올-때)를 먼저 본다.

## 한눈에 보기

| 하려는 일 | 방법 |
| --- | --- |
| [시각이 적힌 파일 고르기](#파일-이름의-시각은-구간의-끝이다) | 이름의 시각이 구간의 시작인지 끝인지 먼저 확인한다. 위키미디어는 끝이다. |
| [태스크 안에서 간격 꺼내기](#context에서-간격을-꺼내는-세-가지-방법) | 함수 인자, `get_current_context()`, Jinja 템플릿 가운데 쓰는 곳에 맞는 것을 고른다. |
| [`data_interval_start`에서 `KeyError`가 날 때](#keyerror-data_interval_start가-날-때) | 날짜 없이 실행했거나 asset으로 시작해서 간격이 없는 것이다. 지난 날은 백필로 돌린다. |
| [실행을 구별하기](#logical_date-data_interval_start-run_id의-차이) | `logical_date`가 아니라 `run_id`를 쓴다. |
| [다시 돌려도 안전하게 저장하기](#postgreshook으로-저장하기-delete와-insert를-한-트랜잭션으로) | 같은 간격의 행을 지우고 다시 넣는다. 둘을 한 트랜잭션으로 묶는다. |
| [태스크끼리 파일 넘기기](#워커가-여럿일-때-공유-저장소와-xcom) | 공유 저장소에 두고 XCom으로는 경로만 넘긴다. |

## Context에서 간격을 꺼내는 세 가지 방법

어느 구간을 맡았는지, 식별자는 무엇인지 같은 실행의 정보를 모아 둔 것이 **Context**다. 꺼내는 방법은 어디에서 쓰느냐에 따라 고른다.

| 쓰는 곳 | 방법 |
| --- | --- |
| `@task` 함수 | 인자 이름을 `data_interval_start`로 적는다 |
| 태스크가 부르는 다른 함수 | `get_current_context()`를 부른다 |
| 명령어, SQL 같은 연산자의 인자 | Jinja 템플릿 `{{ data_interval_start }}`를 적는다 |

### 파이썬 함수: 인자와 get_current_context()

```python
from airflow.sdk import get_current_context, task

@task
def show_interval():
    context = get_current_context()
    print(context["data_interval_start"], context["data_interval_end"])
```

`get_current_context()`는 태스크가 도는 동안에만 부를 수 있다. DAG 파일을 읽는 시점에는 실행이 없으니 오류가 난다.

자주 쓰는 값은 이 정도다.

| 이름 | 담긴 것 |
| --- | --- |
| `data_interval_start`, `data_interval_end` | 맡은 간격의 시작과 끝 |
| `logical_date` | 스케줄에서 이 실행이 놓인 시각 |
| `run_id` | 실행의 식별자 |
| `ti` | 지금 도는 태스크 인스턴스 |
| `params` | DAG이나 실행에 넘긴 파라미터 |

### Jinja 템플릿: 명령어와 SQL에 간격 넣기

```python
from airflow.providers.standard.operators.bash import BashOperator

BashOperator(
    task_id="print_interval",
    bash_command="echo {{ data_interval_start }}",
)
```

꺼낸 값은 시각이므로 필요한 모양으로 바꿔 쓸 수 있다.

```text
{{ data_interval_start.strftime('%Y/%m/%d') }}   ->   2026/12/27
```

모든 인자에서 되는 것은 아니다. 연산자가 `template_fields`에 적어 둔 인자만 바뀐다. `BashOperator`라면 `bash_command`, `env`, `cwd`다. 그 밖의 인자에 적은 `{{ }}`는 글자 그대로 남는다. `@task` 함수의 본문도 템플릿이 아니다.

### logical_date, data_interval_start, run_id의 차이

`logical_date`는 태스크가 실제로 시작한 시각이 아니다. 간격의 시작과 늘 같지도 않다. 28일 0시에 시작한 실행이 받는 값은 스케줄을 어떻게 적었는지에 따라 달라진다.

| 실행 | `logical_date` | 간격 |
| --- | --- | --- |
| `CronDataIntervalTimetable("@daily")` | 27일 0시 | 27일 0시부터 28일 0시까지 |
| `"@daily"` (Airflow 3의 기본값) | 28일 0시 | 28일 0시부터 28일 0시까지 |
| 날짜 없이 직접 실행 | 없음 | 없음 |

구간의 데이터를 처리하는 태스크라면 `logical_date`가 아니라 간격의 시작과 끝을 쓴다. 실행을 구별할 때는 `run_id`를 쓴다. 날짜가 없는 실행에도 늘 있기 때문이다. 끝난 실행을 초기화(clear)해서 다시 돌려도 `run_id`는 그대로이고 시도 횟수만 늘어난다. 날짜가 있는 실행끼리는 한 DAG 안에서 `logical_date`가 겹칠 수 없다.

### KeyError: data_interval_start가 날 때

`context["data_interval_start"]`가 `KeyError`로 실패하면 간격이 없는 실행이다. `airflow dags trigger`로 날짜 없이 실행했을 때 이렇게 된다. asset이 갱신되어 시작된 실행도 마찬가지다. 값이 비어 있는 것이 아니라 이름 자체가 Context에 없다. 함수 인자로 받았다면 `KeyError` 대신 인자가 없다는 `TypeError`가 난다.

`--logical-date`를 붙이면 오류는 사라지지만 더 나쁘다. Airflow 3은 간격을 거기 적은 날짜가 아니라 가장 최근에 끝난 구간으로 정하므로, 엉뚱한 날을 세고 성공한다. 지난 날을 돌리려면 [clear나 백필](/posts/airflow-scheduling/#실패한-날-다시-돌리기-clear)을 쓴다.

## 위키미디어 페이지뷰 파일의 형식과 이름

지금부터는 위키백과의 Google, Amazon, Apple, Microsoft, Facebook 문서의 하루 조회 수를 PostgreSQL에 저장하는 DAG을 만든다. 위키미디어는 페이지뷰를 한 시간에 파일 하나씩 [공개한다](https://dumps.wikimedia.org/other/pageviews/). 압축을 풀면 이런 줄이 이어진다.

```text
"" Category:Bengali 1 0
"" Category:Dutch 1 0
"" Category:Indexed_pages 2 0
```

한 줄은 공백으로 나뉜 네 칸이다. 프로젝트 코드, 문서 제목, 조회 수, 응답 크기 순서다. 응답 크기는 더는 집계하지 않아 0으로 적힌다. 문서 제목의 공백은 밑줄로 바뀌어 있다.

영어 위키백과의 코드는 `en`이고, 모바일 사이트는 `en.m`으로 따로 적힌다. 이 글에서는 `en`만 세므로 결과는 모바일을 뺀 조회 수다.

### 파일 이름의 시각은 구간의 끝이다

이제 내려받을 파일의 이름을 만든다. 간격의 시작을 그대로 넣으면 될 것 같다.

```python
start = context["data_interval_start"]
name = start.strftime("pageviews-%Y%m%d-%H0000.gz")
# 27일을 맡은 실행: pageviews-20261227-000000.gz
```

```quiz 이 파일에 담긴 것은 언제의 조회 수일까
(x) 27일 하루: 파일 하나에는 한 시간만 들어 있다.
(x) 27일 0시부터 1시까지: 이름의 시각이 시작을 뜻한다면 맞다. 이 파일은 그렇지 않다.
(o) 26일 23시부터 24시까지: 이름의 시각은 한 시간이 끝난 때다.
```

위키미디어의 [설명](https://wikitech.wikimedia.org/wiki/Analytics/Data_Lake/Traffic/Pageviews)에 따르면 이름에 적힌 시각은 집계한 구간의 시작이 아니라 **끝**이다. `20261227-000000`은 26일 23시부터 24시까지를 센 파일이다.

공부하며 만든 DAG이 바로 이렇게 파일 하나를 골랐다. 네 태스크가 모두 성공했고, 테이블에는 그럴듯한 숫자가 쌓였다.

```text
 pagename  | sum
-----------+-----
 Microsoft | 133
 Amazon    |   8
 Facebook  | 746
 Google    | 642
 Apple     | 113
```

다섯 문서가 모두 있고 음수도 없다. 이 숫자가 하루치가 아니라는 것도, 전날의 것이라는 것도 결과만 봐서는 알 수 없다.

이 표에는 틀린 것이 하나 더 있다. 영어 위키백과에서 `Apple`은 과일 문서이고, `Amazon`은 같은 이름의 문서들을 안내하는 문서다. 회사를 세려면 `Apple_Inc.`와 `Amazon_(company)`를 골라야 한다. 아래 코드에서는 이것도 고쳤다.

하루를 온전히 세려면 간격 안에서 **끝나는** 한 시간을 모두 모아야 한다. 시작보다 한 시간 뒤부터 간격의 끝까지, 끝을 포함해 24개다.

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

간격은 시작을 포함하고 끝을 뺀다. 이름이 끝을 가리키는 파일을 고를 때는 반대로 시작을 빼고 끝을 포함한다. 그래야 같은 구간이 된다.

## 간격에 맞는 파일을 모두 내려받아 집계하기

고친 규칙을 함수로 적는다. `CronDataIntervalTimetable`을 `airflow.sdk`에서 가져오는 것은 Airflow 3.2부터다. 그 전 버전에서는 `airflow.timetables.interval`에서 가져온다.

```python
import csv
import gzip
from datetime import timedelta
from pathlib import Path

import pendulum
import requests
from airflow.providers.postgres.hooks.postgres import PostgresHook
from airflow.providers.standard.sensors.time_delta import TimeDeltaSensor
from airflow.sdk import DAG, CronDataIntervalTimetable, get_current_context, task

BASE_URL = "https://dumps.wikimedia.org/other/pageviews"
WORK_DIR = Path("/tmp/wikipedia_pageviews")
PAGES = ("Google", "Amazon_(company)", "Apple_Inc.", "Microsoft", "Facebook")

def dump_hours():
    """맡은 간격 안에서 끝나는 한 시간들. 파일 이름에 적힌 시각과 같다."""
    context = get_current_context()
    hour = context["data_interval_start"].add(hours=1)
    while hour <= context["data_interval_end"]:
        yield hour
        hour = hour.add(hours=1)

def dump_name(hour):
    return hour.strftime("pageviews-%Y%m%d-%H0000.gz")

def csv_path():
    start = get_current_context()["data_interval_start"]
    return WORK_DIR / start.strftime("counts-%Y%m%dT%H%M.csv")
```

받은 양 끝만 썼기 때문에 스케줄을 `@hourly`로 바꿔도 고칠 곳이 없다. 그때는 파일 하나만 나온다.

```python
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
    counts = dict.fromkeys(PAGES, 0)
    for hour in dump_hours():
        with gzip.open(WORK_DIR / dump_name(hour), "rt", encoding="utf-8") as f:
            for line in f:
                fields = line.split(" ")
                if fields[0] == "en" and fields[1] in counts:
                    counts[fields[1]] += int(fields[2])
    with csv_path().open("w", newline="", encoding="utf-8") as f:
        csv.writer(f).writerows(counts.items())
```

`User-Agent`의 메일 주소는 자기 것으로 바꾼다. 위키미디어는 자동으로 접속하는 프로그램에 이름과 연락처를 적으라고 [요구한다](https://phabricator.wikimedia.org/T400119).

내려받은 파일은 지우지 않으므로, 계속 돌릴 DAG이라면 집계한 뒤 지우는 태스크를 더한다.

### 파일이 올라올 때까지 기다리기: TimeDeltaSensor

마지막 파일은 간격이 끝나는 바로 그 시각의 이름을 달고 있다. 실행이 시작될 때는 아직 올라오지 않았을 가능성이 크고, 그러면 내려받기가 404로 실패한다.

얼마나 기다려야 할까. 위키미디어 담당자는 [2022년의 답변](https://www.mail-archive.com/analytics@lists.wikimedia.org/msg05451.html)에서 집계에 50분쯤, 공개 서버로 복사하는 데 적어도 한 시간이 걸린다고 했다. 그러면 몇 분 간격의 재시도로는 모자란다. 그래서 첫 태스크로 `TimeDeltaSensor`를 두고 세 시간을 기다린 뒤, 그래도 없으면 30분마다 다시 시도하게 했다. 지금은 다를 수 있으니 파일 목록에 적힌 시각을 보고 정한다.

## PostgresHook으로 저장하기: DELETE와 INSERT를 한 트랜잭션으로

데이터베이스 같은 바깥 시스템에 접속하고 요청을 보내는 일은 **Hook**이 맡는다. 주소와 비밀번호는 코드가 아니라 Airflow의 **Connection**에 둔다. 화면의 Admin, Connections에서 만들고, 코드에서는 ID만 적는다.

테이블에는 집계한 간격의 시작을 함께 저장한다.

```sql
CREATE TABLE pageview_counts (
    pagename       text,
    pageviewcount  bigint,
    interval_start timestamptz,
    PRIMARY KEY (interval_start, pagename)
);
```

```python
@task
def load_pageviews_to_postgres():
    start = get_current_context()["data_interval_start"]
    with csv_path().open(newline="", encoding="utf-8") as f:
        rows = [(name, int(views), start) for name, views in csv.reader(f)]

    hook = PostgresHook(postgres_conn_id="test_postgres")
    with hook.get_conn() as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM pageview_counts WHERE interval_start = %s", (start,))
        cur.executemany(
            "INSERT INTO pageview_counts (pagename, pageviewcount, interval_start)"
            " VALUES (%s, %s, %s)",
            rows,
        )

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

with DAG(
    dag_id="daily_wikipedia_pageviews",
    start_date=pendulum.datetime(2026, 1, 1),
    schedule=CronDataIntervalTimetable("@daily", timezone="UTC"),
    catchup=False,
):
    (
        TimeDeltaSensor(
            task_id="wait_for_dumps", delta=timedelta(hours=3), deferrable=True
        )
        >> extract_pageviews_dump()
        >> transform_pageviews()
        >> load_pageviews_to_postgres()
        >> validate_pageviews_in_postgres()
    )
```

같은 간격의 행을 지우고 다시 넣으니, 재시도하거나 백필해도 행이 늘지 않는다. 둘은 한 트랜잭션이어야 한다. `with hook.get_conn() as conn`은 블록이 문제없이 끝나면 커밋하고 오류가 나면 되돌린다. psycopg 3에서는 연결도 닫아 준다.

예전 프로바이더가 쓰는 psycopg2에서는 연결이 열린 채 남으니 `contextlib.closing`을 가져와 이렇게 적는다. 가운데 `conn`을 빼면 커밋되지 않는다.

```python
with closing(hook.get_conn()) as conn, conn, conn.cursor() as cur:
```

### 검증 태스크가 잡지 못하는 것

행이 다섯 개이고 음수가 없는지만 보면, 파일 하나만 고른 처음의 DAG도 통과한다. 적재가 끝났는지는 알려 주지만 맞는 구간을 세었는지는 알려 주지 않는다.

구간까지 확인하려면 무엇을 읽었는지를 검사해야 한다. 이 DAG이라면 읽은 파일이 24개인지, 첫 파일의 이름이 1시이고 마지막 파일의 이름이 이튿날 0시인지다.

## 워커가 여럿일 때: 공유 저장소와 XCom

이 DAG은 태스크끼리 `/tmp`의 파일을 주고받는다. 한 대에서 돌리는 실습이라 괜찮다. 태스크가 서로 다른 워커에서 돌면, 내려받은 파일은 다음 태스크가 도는 곳에 없다.

운영에서는 Amazon S3나 Google Cloud Storage 같은 공유 저장소에 두고 경로만 넘긴다. 태스크 사이에 값을 넘기는 XCom은 이런 경로처럼 작은 정보에 맞고, 파일 내용을 통째로 싣는 곳이 아니다.

## 간격으로 바깥 데이터를 고를 때 물어볼 것

1. 이름에 적힌 시각은 구간의 시작인가 끝인가. 바깥 시스템이 정하는 것이니 그쪽 문서에서 확인한다.
2. 그렇게 고른 것들이 맡은 간격을 빈틈없이 덮는가. 하루라면 몇 개여야 하는지 세어 본다.

## 참고 자료

『Apache Airflow 기반의 데이터 파이프라인』 4장을 공부하며 정리했다. 위키백과 페이지뷰 실습도 이 책의 예제를 따랐고, 코드는 Airflow 3에 맞춰 다시 썼다.

동작은 Airflow 공식 문서의 [Templates reference](https://airflow.apache.org/docs/apache-airflow/3.4.1/templates-ref.html)를, 파일의 형식과 이름은 위키미디어의 [Pageviews](https://wikitech.wikimedia.org/wiki/Analytics/Data_Lake/Traffic/Pageviews) 설명을 참고했다.
