---
title: 'Airflow Context: 태스크에서 데이터 간격 꺼내 쓰기'
pubDate: 2026-12-28
description: 'Context와 템플릿으로 실행이 맡은 간격을 꺼내는 방법, 그리고 그 시각을 위키백과 페이지뷰 파일과 PostgreSQL로 옮길 때 어디서 어긋나는지를 실습 DAG으로 정리했다.'
---

[지난 글](/posts/airflow-scheduling/)에서는 Airflow가 실행마다 시간의 한 구간, 곧 데이터 간격(data interval)을 맡긴다는 것을 정리했다. 이번에는 태스크가 그 간격을 꺼내 바깥 시스템에 쓰는 쪽을 본다.

예로 드는 DAG은 하루에 한 번 돈다. 위키백과의 페이지뷰 파일을 내려받아 Google, Amazon, Apple, Microsoft, Facebook 문서의 조회 수를 세고 PostgreSQL에 저장한다. 간격을 꺼내는 데는 한 줄이면 된다. 어려운 것은 그다음이다. 꺼낸 시각을 파일 이름으로 옮기다가 엉뚱한 시간을 세고도 실행은 성공으로 끝날 수 있다. 시각은 모두 UTC로 적었고, 동작은 Airflow 3.4.1에서 확인했다.

## 한눈에 보기

| 하려는 일 | 방법 |
| --- | --- |
| [태스크 안에서 간격 꺼내기](#context란-get_current_context로-실행-정보-꺼내기) | `get_current_context()`에서 `data_interval_start`를 꺼낸다. |
| [실행을 구별하기](#logical_date-data_interval_start-run_id의-차이) | `logical_date`가 아니라 `run_id`를 쓴다. |
| [명령어나 SQL에 간격 넣기](#jinja-템플릿-명령어와-sql에-간격-넣기) | `{{ data_interval_start }}`. `template_fields`에 있는 인자에서만 바뀐다. |
| [시각이 적힌 파일 고르기](#파일-이름의-시각은-구간의-끝이다) | 이름의 시각이 구간의 시작인지 끝인지 먼저 확인한다. 위키미디어는 끝이다. |
| [다시 돌려도 안전하게 저장하기](#postgreshook으로-저장하기-delete와-insert를-한-트랜잭션으로) | 같은 간격의 행을 지우고 다시 넣는다. 둘을 한 트랜잭션으로 묶는다. |
| [태스크끼리 파일 넘기기](#워커가-여럿일-때-공유-저장소와-xcom) | 공유 저장소에 두고 XCom으로는 경로만 넘긴다. |

## Context란: get_current_context()로 실행 정보 꺼내기

태스크는 혼자 도는 함수가 아니라 어떤 DAG의 어떤 실행에 속해 돈다. 그 실행이 어느 구간을 맡았는지, 식별자는 무엇인지 같은 정보를 모아 둔 것이 **Context**다. 태스크 안에서 `get_current_context()`를 부르면 사전처럼 꺼내 쓸 수 있다.

```python
from airflow.sdk import get_current_context, task

@task
def show_interval():
    context = get_current_context()
    print(context["data_interval_start"], context["data_interval_end"])
```

지난 글처럼 함수의 인자 이름을 `data_interval_start`로 적어도 같은 값을 받는다. `get_current_context()`는 태스크가 부르는 다른 함수 안에서도 쓸 수 있어서, 인자를 줄줄이 넘기지 않아도 될 때 편하다. 대신 태스크가 도는 동안에만 부를 수 있다. DAG 파일을 읽는 시점에는 실행이 없으니 오류가 난다.

자주 쓰는 값은 이 정도다.

| 이름 | 담긴 것 |
| --- | --- |
| `data_interval_start`, `data_interval_end` | 맡은 간격의 시작과 끝 |
| `logical_date` | 스케줄에서 이 실행이 놓인 시각 |
| `run_id` | 실행의 식별자 |
| `ti` | 지금 도는 태스크 인스턴스 |
| `params` | DAG이나 실행에 넘긴 파라미터 |

### logical_date, data_interval_start, run_id의 차이

`logical_date`는 태스크가 실제로 시작한 시각이 아니다. 간격의 시작과 늘 같지도 않다. 28일 0시에 시작한 실행이 받는 값은 스케줄을 어떻게 적었는지에 따라 이렇게 달라진다.

| 실행 | `logical_date` | 간격 |
| --- | --- | --- |
| `CronDataIntervalTimetable("@daily")` | 27일 0시 | 27일 0시부터 28일 0시까지 |
| `"@daily"` (Airflow 3의 기본값) | 28일 0시 | 28일 0시부터 28일 0시까지 |
| 날짜 없이 직접 실행 | 없음 | 없음 |

구간의 데이터를 처리하는 태스크라면 `logical_date`가 아니라 간격의 시작과 끝을 쓰는 편이 뜻이 분명하다. 간격이 없는 실행에서는 값이 비어 있는 것이 아니라 이름 자체가 Context에 없어서, `context["data_interval_start"]`가 `KeyError`로 실패한다. 엉뚱한 구간을 세는 것보다는 낫다.

실행을 구별할 때는 `run_id`를 쓴다. 날짜가 없는 실행에도 늘 있기 때문이다. 끝난 실행을 초기화(clear)해서 다시 돌리면 새 실행이 생기는 것이 아니라 같은 `run_id`에서 시도 횟수만 늘어난다. 날짜가 있는 실행은 한 DAG 안에서 `logical_date`가 겹칠 수도 없다.

## Jinja 템플릿: 명령어와 SQL에 간격 넣기

파이썬 함수가 아니라 명령어나 SQL을 적는 연산자에서는 같은 값을 Jinja 템플릿으로 꺼낸다.

```python
BashOperator(
    task_id="print_interval",
    bash_command="echo {{ data_interval_start }}",
)
```

모든 인자에서 되는 것은 아니다. 연산자가 `template_fields`에 적어 둔 인자만 바뀐다. `BashOperator`라면 `bash_command`, `env`, `cwd`다. 그 밖의 인자에 적은 `{{ }}`는 글자 그대로 남는다. `@task` 함수의 본문도 템플릿이 아니니 Context에서 꺼낸다.

꺼낸 값은 시각이므로 필요한 모양으로 바꿔 쓸 수 있다. 템플릿이든 파이썬이든 방법은 같다.

```text
{{ data_interval_start.strftime('%Y/%m/%d') }}   ->   2026/12/27
```

## 위키미디어 페이지뷰 파일의 형식과 이름

위키미디어는 페이지뷰를 한 시간에 파일 하나씩 [공개한다](https://dumps.wikimedia.org/other/pageviews/). 2026년 7월 1일의 파일 하나를 받아 풀어 보면 이런 줄이 이어진다.

```text
"" Category:Bengali 1 0
"" Category:Dutch 1 0
"" Category:Indexed_pages 2 0
```

한 줄은 공백으로 나뉜 네 칸이다. 프로젝트 코드, 문서 제목, 조회 수, 응답 크기 순서인데, 응답 크기는 정확하지 않다는 이유로 더는 집계하지 않아 0으로 적힌다. 어떤 프로젝트가 많은지는 명령어로 바로 볼 수 있다.

```bash
awk '{print $1}' pageviews-20260701-010000 | sort | uniq -c | sort -nr | head
```

첫 번째 칸을 세었으니 나오는 숫자는 조회 수가 아니라 프로젝트마다 몇 줄이 있는지다. 영어 위키백과의 코드는 `en`이고, 모바일 사이트는 `en.m`으로 따로 적힌다. 이 글에서는 `en`만 센다.

### 파일 이름의 시각은 구간의 끝이다

이제 이름을 만들 차례다. 간격의 시작을 그대로 넣으면 될 것 같다.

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

위키미디어의 [설명](https://wikitech.wikimedia.org/wiki/Analytics/Data_Lake/Traffic/Pageviews)에 따르면 이름에 적힌 시각은 집계한 구간의 시작이 아니라 **끝**이다. `20261227-000000`은 26일 23시부터 24시까지를 센 파일이다. 맡은 간격이 시작되기 직전의 한 시간을 세게 된다.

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

지난 글에서 본 간격은 시작을 포함하고 끝을 포함하지 않았다. 이름이 끝을 가리키는 파일에서는 반대로 시작을 빼고 끝을 넣는다. 세는 구간은 그대로이고, 구간을 부르는 이름이 다를 뿐이다.

## 간격에 맞는 파일을 모두 내려받아 집계하기

고친 규칙을 함수로 적는다.

```python
import csv
import gzip
from datetime import timedelta
from pathlib import Path

import pendulum
import requests
from airflow.providers.postgres.hooks.postgres import PostgresHook
from airflow.sdk import DAG, CronDataIntervalTimetable, get_current_context, task

BASE_URL = "https://dumps.wikimedia.org/other/pageviews"
WORK_DIR = Path("/tmp/wikipedia_pageviews")
PAGES = ("Google", "Amazon", "Apple", "Microsoft", "Facebook")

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

간격을 직접 계산하지 않고 받은 양 끝만 썼기 때문에, 스케줄을 `@hourly`로 바꿔도 고칠 곳이 없다. 그때는 파일 하나만 나온다.

내려받기와 집계는 이 함수에 기대어 쓴다.

```python
@task(retries=2, retry_delay=timedelta(minutes=5))
def extract_pageviews_dump():
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    for hour in dump_hours():
        url = f"{BASE_URL}/{hour:%Y/%Y-%m}/{dump_name(hour)}"
        headers = {"User-Agent": "airflow-wikipedia-pageviews/1.0"}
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

압축 파일은 한 줄씩 읽으므로 전체를 메모리에 올리지 않는다.

내려받기에는 재시도가 필요하다. 마지막 파일은 간격이 끝나는 바로 그 시각의 이름을 달고 있어서, 실행이 시작될 때는 아직 올라오지 않았을 수 있다. 그러면 `raise_for_status()`가 404를 오류로 바꾸고 태스크는 나중에 다시 돈다. 파일이 재시도보다 늦게 올라온다면 [지난 글의 `TimeDeltaSensor`](/posts/airflow-scheduling/#늦게-도착하는-데이터late-data-기다리거나-다시-세기)처럼 먼저 기다리는 태스크를 앞에 둔다.

## PostgresHook으로 저장하기: DELETE와 INSERT를 한 트랜잭션으로

바깥 시스템과 이야기하는 일은 **Hook**이 맡는다. 연산자가 무슨 일을 할지 정한다면, Hook은 접속하고 요청을 보내고 결과를 받아 오는 부분이다. 주소와 비밀번호는 코드가 아니라 Airflow의 **Connection**에 둔다. 화면의 Admin, Connections에서 만들고, 코드에서는 ID만 적는다.

테이블에는 집계한 간격의 시작을 함께 저장한다.

```sql
CREATE TABLE pageview_counts (
    pagename       text,
    pageviewcount  bigint,
    interval_start timestamptz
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
        extract_pageviews_dump()
        >> transform_pageviews()
        >> load_pageviews_to_postgres()
        >> validate_pageviews_in_postgres()
    )
```

같은 간격의 행을 지우고 다시 넣으니, 재시도하거나 백필해도 행이 늘지 않는다. 둘은 한 트랜잭션이어야 한다. `with hook.get_conn() as conn`은 블록이 문제없이 끝나면 커밋하고 오류가 나면 되돌린다. 연결을 닫는지는 드라이버에 따라 다르다. 지금의 Postgres 프로바이더가 쓰는 psycopg 3은 닫아 주지만, psycopg2는 트랜잭션만 끝내고 연결은 열어 둔다. 조회 한 번이면 연결을 직접 다루지 않아도 된다. `get_first()`가 열고 닫는 일까지 맡는다.

마지막 태스크의 검증은 앞의 잘못된 DAG도 통과시킨다. 행이 다섯 개이고 음수가 없는 것은 어느 시간을 세었든 마찬가지다. 적재가 끝났는지는 알려 주지만, 맞는 구간을 세었는지는 알려 주지 않는다.

## 워커가 여럿일 때: 공유 저장소와 XCom

이 DAG은 태스크끼리 `/tmp`의 파일을 주고받는다. 한 대에서 돌리는 실습이라 괜찮다. 태스크가 서로 다른 워커에서 돌면, 내려받은 파일은 다음 태스크가 도는 곳에 없다.

운영에서는 Amazon S3나 Google Cloud Storage 같은 공유 저장소에 두고 경로만 넘긴다. 태스크 사이에 값을 넘기는 XCom은 이런 경로처럼 작은 정보에 맞고, 파일 내용을 통째로 싣는 곳이 아니다.

## 정리

Context는 실행이 맡은 간격을 정확하게 알려 준다. 틀리는 곳은 그 시각을 바깥의 이름으로 옮기는 자리다. 이름에 적힌 시각이 구간의 시작인지 끝인지는 바깥 시스템이 정한다.

그래서 간격을 바깥으로 넘길 때는 두 가지를 물어보면 된다. **이름에 적힌 시각은 구간의 시작인가 끝인가, 그렇게 고른 것들이 맡은 간격을 빈틈없이 덮는가.**

## 참고 자료

『Apache Airflow 기반의 데이터 파이프라인』 4장을 공부하며 정리했다. 위키백과 페이지뷰 실습도 이 책의 예제를 따랐고, 코드는 Airflow 3에 맞춰 다시 썼다.

동작은 Airflow 공식 문서의 [Templates reference](https://airflow.apache.org/docs/apache-airflow/3.4.1/templates-ref.html)를, 파일의 형식과 이름은 위키미디어의 [Pageviews](https://wikitech.wikimedia.org/wiki/Analytics/Data_Lake/Traffic/Pageviews) 설명을 참고했다.
