---
title: 'Airflow 날짜별 집계 다시 돌리기: 데이터 간격, clear, 백필, 멱등성'
pubDate: 2026-12-25
description: '어제 집계가 실패했을 때, @daily의 간격이 0으로 나올 때, 지난달을 다시 계산할 때 무엇을 해야 하는지 정리했다. 간격, clear, 백필, 멱등성을 광고 성과 집계 하나로 설명한다.'
---

날짜별로 데이터를 집계하는 DAG은 제때 돌 때보다 다시 돌릴 때 틀린다. 실패한 토요일 치를 월요일에 다시 돌리면 일요일이 두 배가 될 수 있고, Airflow 3으로 올린 뒤에는 실행이 성공해도 저장된 행이 없을 수 있다.

이 글은 그럴 때 무엇을 해야 하는지 정리한 것이다. 규칙은 세 가지다. 태스크는 자기가 맡은 구간만 세고, 실패한 날은 새로 실행하지 않고 원래 실행을 되살리고, 저장할 때는 그 날짜를 통째로 바꾼다. 동작은 Airflow 3.4.1에서 확인했고, 2.11.2와 다른 곳은 따로 적었다.

## 한눈에 보기

| 지금 하려는 일 | 방법 |
| --- | --- |
| [태스크가 맡은 날짜 알아내기](#데이터-간격data-interval-실행마다-맡은-구간) | 오늘 날짜로 계산하지 않고 `data_interval_start`와 `data_interval_end`를 받는다. |
| [Airflow 3에서 간격이 0일 때](#airflow-3에서-daily의-간격이-0으로-나올-때) | `schedule`에 `CronDataIntervalTimetable`을 적는다. |
| [실패한 날 다시 돌리기](#실패한-날-다시-돌리기-clear) | 그 실행을 clear한다. 날짜를 적어 Trigger하지 않는다. |
| [실행한 적 없는 지난 날 채우기](#지난-날-채우기-백필backfill과-catchup) | 백필한다. Airflow 3의 백필은 실패한 날도 건너뛰는 것이 기본이다. 이미 돈 날까지 다시 세려면 `--reprocess-behavior completed`를 붙인다. |
| [다시 돌려도 숫자가 늘지 않게 하기](#다시-돌려도-같은-결과-멱등성idempotency과-원자성atomicity) | 그 날짜의 행을 지우고 다시 넣는다. 둘을 한 트랜잭션으로 묶는다. |
| [늦게 온 데이터까지 세기](#늦게-도착하는-데이터late-data-기다리거나-다시-세기) | `TimeDeltaSensor`로 기다리고, 그보다 늦으면 다시 센다. |

## 오늘을 기준으로 어제를 세면 생기는 문제

광고를 싣는 앱이 있다고 해 보자. 광고가 보이거나 눌릴 때마다 `ad_events` 테이블에 이벤트가 한 행씩 쌓인다. 자정이 지나면 전날의 노출과 클릭을 캠페인별로 세어 `campaign_daily`에 저장하고, 광고주는 아침에 이 숫자를 본다.

집계는 주어진 구간의 이벤트를 세어 저장하는 함수 하나다. `connect()`는 데이터베이스 연결을 열고, 블록이 문제없이 끝나면 커밋한다.

```python
def count_events(start, end):
    day = start.in_timezone(SEOUL).date()
    params = {"day": day, "start": start, "end": end}
    with connect() as conn:
        conn.execute("""
            INSERT INTO campaign_daily (day, campaign_id, impressions, clicks)
            SELECT %(day)s, campaign_id,
                   COUNT(*) FILTER (WHERE type = 'impression'),
                   COUNT(*) FILTER (WHERE type = 'click')
            FROM ad_events
            WHERE event_time >= %(start)s AND event_time < %(end)s
            GROUP BY campaign_id
        """, params)
```

자정에 도는 작업이니 어제 0시부터 오늘 0시까지로 적으면 될 것 같다.

```python
def aggregate():
    start = pendulum.yesterday(SEOUL)
    end = pendulum.today(SEOUL)
    count_events(start, end)
```

제때 돌면 맞다. 그런데 1월 4일 일요일 0시, 토요일 치를 세려던 실행이 데이터베이스 장애로 실패했다. 월요일 0시 실행은 문제없이 끝났다. 월요일 오전 10시에 출근해서 실패한 실행을 다시 돌린다.

```quiz 리포트는 어떻게 될까
(x) 토요일이 채워진다: 이 코드가 세는 날은 오늘의 어제다. 월요일의 어제는 토요일이 아니다.
(o) 일요일이 두 배가 된다: 월요일의 어제인 일요일을 다시 세어 덧붙인다.
(x) 실행이 또 실패한다: 이제 데이터베이스가 살아 있어서 실행은 성공으로 끝난다.
```

실행은 성공으로 끝난다. 하지만 토요일은 여전히 비어 있고, 이미 센 일요일이 한 번 더 저장된다. 아래는 캠페인 하나의 노출 수다.

| 날짜 | 실제 노출 | 다시 돌린 뒤의 리포트 |
| --- | --- | --- |
| 1월 3일 토요일 | 1,200 | 없음 |
| 1월 4일 일요일 | 900 | 1,800 |

이 코드는 지금이 며칠인지만 본다. 정작 알아야 했던 것은 **이 실행이 원래 어느 날을 맡았는지**다.

## 데이터 간격(data interval): 실행마다 맡은 구간

Airflow는 시간을 일정한 간격으로 나누고, 실행마다 하나씩 맡긴 뒤 그 양 끝을 기록해 둔다. 이 구간이 **데이터 간격**(data interval)이다. 함수의 인자 이름을 `data_interval_start`, `data_interval_end`로 적으면 기록해 둔 값을 받는다.

```python
import pendulum
from airflow import DAG
from airflow.providers.standard.operators.python import PythonOperator
from airflow.timetables.interval import CronDataIntervalTimetable

SEOUL = pendulum.timezone("Asia/Seoul")

def aggregate(data_interval_start, data_interval_end):
    count_events(data_interval_start, data_interval_end)

with DAG(
    dag_id="campaign_daily",
    start_date=pendulum.datetime(2026, 1, 1, tz=SEOUL),
    schedule=CronDataIntervalTimetable("@daily", timezone=SEOUL),
    catchup=False,
):
    aggregate_task = PythonOperator(task_id="aggregate", python_callable=aggregate)
```

연산자를 가져오는 줄은 Airflow 3을 따랐다. Airflow 2에서는 `airflow.operators.python`에서 가져온다.

토요일 치를 맡은 실행은 월요일에 다시 돌려도, 한 달 뒤에 다시 돌려도 3일 0시부터 4일 0시까지를 센다.

```runs 실패한 토요일 치를 다시 돌리면
날짜: 1월 3일, 4일, 5일, 6일
손잡이: 다시 돌리는 때
= 일요일 오전 10시
# 오늘을 기준으로 어제를 세는 코드
센 구간: 3일-4일, 실행 4일 10시
# 맡은 간격을 세는 코드
센 구간: 3일-4일, 실행 4일 10시
> 그날 바로 돌리면 둘 다 토요일을 센다.
= 월요일 오전 10시
# 오늘을 기준으로 어제를 세는 코드
센 구간: 4일-5일, 실행 5일 10시
# 맡은 간격을 세는 코드
센 구간: 3일-4일, 실행 5일 10시
> 어제를 세는 코드는 이미 센 일요일을 또 센다. 토요일은 비어 있다.
= 화요일 오전 10시
# 오늘을 기준으로 어제를 세는 코드
센 구간: 5일-6일, 실행 6일 10시
# 맡은 간격을 세는 코드
센 구간: 3일-4일, 실행 6일 10시
> 하루가 더 지나면 월요일을 또 센다. 맡은 간격은 여전히 토요일이다.
```

### 실행은 간격이 끝날 때 시작된다

`start_date`는 언제부터 나눌지, `schedule`은 얼마마다 나눌지 정한다. 토요일의 노출은 토요일이 다 지나야 셀 수 있다. 그래서 하루짜리 간격을 맡은 실행은 그 하루가 끝나는 순간에 시작된다. `start_date`를 1월 1일로 적은 이 DAG의 첫 실행도 1일이 아니라 2일 0시에 시작해서 1일 치를 맡는다.

```runs 하루짜리 간격과 실행이 시작되는 때
날짜: 1월 1일, 2일, 3일, 4일
시계: 지금, 2일 12시
1일 치: 1일-2일, 실행 2일
2일 치: 2일-3일, 실행 3일
3일 치: 3일-4일, 실행 4일
```

앞 간격이 끝나는 때가 다음 간격이 시작하는 때다. 간격은 시작을 포함하고 끝을 포함하지 않으므로 SQL에서도 `event_time >= start AND event_time < end`로 비교한다. 그래야 자정에 걸친 이벤트를 두 번 세거나 빠뜨리지 않는다.

### 주기를 적는 방법: 프리셋, cron 식, timedelta

| 방법 | 예 | 뜻 |
| --- | --- | --- |
| 프리셋 | `@daily` | 매일 0시 |
| cron 식 | `0 9 * * 1-5` | 평일 오전 9시 |
| `timedelta` | `timedelta(days=3)` | 3일마다 |

cron 식은 "3일마다"를 정확히 적지 못한다. `0 0 */3 * *`은 매달 1일부터 다시 세기 때문에, 31일에 돈 다음 바로 이튿날인 1일에 또 돈다. 앞 실행에서 얼마나 지났는지가 중요하면 `timedelta`를 쓴다.

평일만 도는 `0 0 * * 1-5`에도 함정이 있다. 간격 방식이라면 2일 금요일을 맡은 실행은 5일 월요일 0시에야 시작한다. 금요일에 시작한 간격이 다음 평일인 월요일에 끝나기 때문이다. 금요일 치를 토요일에 받아야 한다면 매일 돌리고 주말은 건너뛰게 하는 편이 낫다.

## Airflow 3에서 @daily의 간격이 0으로 나올 때

Airflow 3에서 `schedule="@daily"`라고만 적으면 `data_interval_start`와 `data_interval_end`가 같은 시각이다. Airflow 2에서는 하루짜리 간격이 생기던 코드다. 구간이 필요한 DAG이라면 스케줄에 직접 적는다.

```python
schedule=CronDataIntervalTimetable("@daily", timezone="Asia/Seoul")
```

`timedelta`로 적은 스케줄도 마찬가지다. 간격이 필요하면 `DeltaDataIntervalTimetable(timedelta(days=3))`으로 적는다. 둘 다 `airflow.timetables.interval`에서 가져온다. Airflow 3.2부터는 `airflow.sdk`에서도 가져올 수 있다.

이 문제가 까다로운 것은 오류가 나지 않아서다. 조건이 4일 0시 이상, 4일 0시 미만이 되니 맞는 이벤트가 없고, 한 행도 저장하지 않은 채 성공으로 끝난다.

```runs 토요일 치를 세려고 일요일 0시에 시작한 실행
날짜: 1월 3일, 4일
고르기: 스케줄을 적는 방법
= Airflow 2에서 `"@daily"`
받은 간격: 3일-4일, 실행 4일
센 노출: 1,200
실행 결과: 성공
= Airflow 3에서 `"@daily"`
받은 간격: 4일-4일, 실행 4일
센 노출: 0 !
실행 결과: 성공
= `CronDataIntervalTimetable`
받은 간격: 3일-4일, 실행 4일
센 노출: 1,200
실행 결과: 성공
```

### DAG이 많다면: create_cron_data_intervals 설정

예전 DAG이 수십 개라면 하나씩 고치는 대신 설정으로 Airflow 2의 동작을 되돌릴 수 있다. 공식 문서는 Airflow 3으로 올리기 **전에** 정해 두라고 권한다.

```ini
[scheduler]
create_cron_data_intervals = True
```

이름과 달리 3.4.1에서는 이 설정 하나가 cron 식, 프리셋, `timedelta`를 모두 정한다. `create_delta_data_intervals`라는 설정도 있지만 그것만 켜면 바뀌는 것이 없다. 모든 DAG에 한꺼번에 적용되므로, 간격이 필요한 DAG이 몇 개뿐이라면 스케줄에 직접 적는 쪽이 읽는 사람에게도 분명하다.

기본값을 그대로 두고 `logical_date`에서 하루를 빼는 방법도 있다. 이 값도 실행마다 기록되므로 나중에 다시 돌려도 같은 날을 센다. 다만 하루라는 길이를 코드가 따로 알고 있어야 해서, 주기를 바꿀 때 스케줄과 코드를 함께 고쳐야 한다.

### 이미 돌던 DAG을 간격 방식으로 바꾸면 하루가 빠진다

`schedule="@daily"`로 돌던 DAG을 `CronDataIntervalTimetable`로 바꾸면, 바꾸기 전 마지막으로 돈 날짜의 간격이 비게 된다. 5일 0시에 마지막으로 돌고 나서 바꿨다면 다음 실행은 6일 치를 맡고, 5일 치를 맡는 실행은 생기지 않는다. 5일이라는 날짜의 실행이 이미 있기 때문이다.

이 날은 백필만으로 채워지지 않는다. 기본 백필은 실행이 있는 날짜라 건너뛰고, `completed`를 붙이면 예전 실행이 길이 0인 간격 그대로 다시 돈다. 화면에서 5일 날짜의 예전 실행을 지운 다음 5일을 백필하면 하루짜리 간격으로 돈다.

## 실패한 날 다시 돌리기: clear

실패한 날을 다시 돌릴 때는 새로 실행하지 않고 **원래 실행을 초기화(clear)한다.** 화면에서 그 날짜의 실행이나 태스크를 골라 Clear를 누르면 된다. 같은 실행이 다시 도는 것이라 맡은 간격도 그대로다. 명령어로는 이렇게 한다.

```bash
airflow tasks clear campaign_daily \
  --start-date 2026-01-03T00:00:00+09:00 \
  --end-date 2026-01-03T00:00:00+09:00 \
  --only-failed
```

날짜는 실행이 시작된 4일이 아니라 간격이 시작하는 3일이다. Airflow 3에서 `"@daily"`라고만 적은 DAG이라면 실행된 4일을 적는다. 성공한 실행을 다시 돌릴 때는 `--only-failed`를 뺀다.

다시 돌리는 방법이 여럿이라 헷갈리기 쉽다. 고르는 기준은 그 날짜의 실행이 이미 있는지다.

| 상황 | 쓸 것 |
| --- | --- |
| 실행이 있고 실패했다 | clear |
| 실행이 있고 성공했지만 다시 계산하고 싶다 | clear. 여러 날이면 `--reprocess-behavior completed`를 붙인 백필 |
| 실행한 적이 없는 날이다 | 백필 |

Airflow 3에서는 `airflow dags trigger`로 지난 날을 채울 수 없다. `--logical-date`에 날짜를 적어도 간격은 그 날짜로 정해지지 않는다. 27일에 20일 날짜를 적어 실행하면, 받는 간격은 가장 최근에 끝난 26일부터 27일까지다. 날짜 없이 실행하면 간격이 아예 없어서, 간격을 꺼내 쓰는 태스크가 실패한다. Airflow 2에서는 `--exec-date`에 적은 날짜를 기준으로 그 직전에 끝난 간격을 받는다.

## 지난 날 채우기: 백필(backfill)과 catchup

실행한 적이 없는 지난 날짜는 백필(backfill)로 채운다. 새 지표를 추가해 이미 돈 날짜까지 다시 계산하려면 아래 명령에 `--reprocess-behavior completed`를 붙인다.

```bash
# Airflow 2
airflow dags backfill campaign_daily \
  --start-date 2026-01-01T00:00:00+09:00 \
  --end-date 2026-01-03T00:00:00+09:00

# Airflow 3
airflow backfill create \
  --dag-id campaign_daily \
  --from-date 2026-01-01T00:00:00+09:00 \
  --to-date 2026-01-03T00:00:00+09:00
```

범위는 간격이 시작하는 날로 고르고, 양 끝을 모두 포함한다. 시간대까지 적는 이유가 있다. `2026-01-01`처럼 날짜만 적으면 기본 시간대인 UTC의 0시로 읽어서, 서울 시간으로 도는 이 DAG에서는 1일 치가 빠진다.

Airflow 3의 백필은 이미 실행이 있는 날짜를 건너뛴다. **실패한 실행이 있어도 건너뛴다.** 명령은 문제없이 끝나는데 아무 일도 일어나지 않았다면 이 옵션부터 본다.

| `--reprocess-behavior` | 돌리는 날짜 |
| --- | --- |
| `none` (기본값) | 실행이 없는 날짜만 |
| `failed` | 없는 날짜와 실패한 날짜 |
| `completed` | 없는 날짜와 끝난 날짜 모두. 지금 도는 것은 뺀다 |

Airflow 3에서는 화면의 Trigger 메뉴에서도 백필을 만들 수 있다.

### catchup: DAG을 켤 때 밀린 간격을 돌릴지

`start_date`가 1월 1일인 이 DAG을 1월 5일 오전 10시에 처음 켰다면, 이미 끝난 간격이 네 개 있다. 이것을 모두 돌릴지, 가장 최근 하나만 돌릴지는 `catchup`이 정한다.

```runs 1월 5일 오전 10시에 DAG을 켜면
날짜: 1월 1일, 2일, 3일, 4일, 5일
고르기: 밀린 간격을 다루는 방법
= `catchup=True`
1일 치: 1일-2일, 실행 5일 10시
2일 치: 2일-3일, 실행 5일 10시
3일 치: 3일-4일, 실행 5일 10시
4일 치: 4일-5일, 실행 5일 10시
= `catchup=False`
1일 치: 1일-2일, 건너뜀
2일 치: 2일-3일, 건너뜀
3일 치: 3일-4일, 건너뜀
4일 치: 4일-5일, 실행 5일 10시
= `catchup=False`로 켠 뒤 오후 3시에 백필
1일 치: 1일-2일, 실행 5일 15시
2일 치: 2일-3일, 실행 5일 15시
3일 치: 3일-4일, 실행 5일 15시
4일 치: 4일-5일, 실행 5일 10시
```

기본값은 Airflow 2에서 `True`, 3에서 `False`다. `start_date`를 먼 과거로 적고 `catchup`을 켜면 실행 수백 개가 한꺼번에 만들어질 수 있으니, 기본값에 맡기지 말고 적어 둔다.

## 다시 돌려도 같은 결과: 멱등성(idempotency)과 원자성(atomicity)

맡은 간격만 세도 숫자가 틀릴 수 있다. 같은 날짜의 태스크는 재시도, clear, 백필로 여러 번 도는데, 처음의 `count_events`는 돌 때마다 행을 덧붙인다. 집계를 저장하고 바로 알림까지 보내는 태스크를 예로 보자. 재시도는 한 번 하도록 설정했다.

```python
def aggregate(data_interval_start, data_interval_end):
    count_events(data_interval_start, data_interval_end)
    notify("리포트가 준비됐습니다")
```

```steps 알림이 실패했을 뿐인데 노출이 두 배가 되면
# 첫 번째 시도가 집계를 저장한다
태스크: 실행 중
저장된 행: 1개
토요일 노출: 1,200
여기까지는 문제가 없다. INSERT는 바로 커밋된다.

# 알림을 보내다가 실패한다
태스크: 실패
저장된 행: 1개
토요일 노출: 1,200
태스크는 실패로 기록되지만, 이미 커밋한 행은 그대로 남는다.

# 재시도가 처음부터 다시 돈다
태스크: 실행 중
저장된 행: 2개
토요일 노출: 2,400 !
실패한 줄부터 이어서 하지 않는다. 같은 INSERT가 한 번 더 실행된다.

# 이번에는 알림까지 보낸다
태스크: 성공
저장된 행: 2개
토요일 노출: 2,400 !
화면에는 성공만 남는다. 노출이 두 배로 적힌 것은 아무도 알려 주지 않는다.
```

여기에는 문제가 두 가지 겹쳐 있고, 고치는 방법도 다르다.

### 멱등성: DELETE와 INSERT를 한 트랜잭션으로 묶기

같은 입력으로 몇 번을 돌려도 결과가 같은 성질이 **멱등성**이다. 덧붙이지 않고 그 날짜를 통째로 바꾸면 된다. 고친 함수는 이렇다.

```python
def count_events(start, end):
    day = start.in_timezone(SEOUL).date()
    params = {"day": day, "start": start, "end": end}
    with connect() as conn:  # DELETE와 INSERT를 함께 커밋한다
        conn.execute("DELETE FROM campaign_daily WHERE day = %(day)s", params)
        conn.execute("""
            INSERT INTO campaign_daily (day, campaign_id, impressions, clicks)
            SELECT %(day)s, campaign_id,
                   COUNT(*) FILTER (WHERE type = 'impression'),
                   COUNT(*) FILTER (WHERE type = 'click')
            FROM ad_events
            WHERE event_time >= %(start)s AND event_time < %(end)s
            GROUP BY campaign_id
        """, params)
```

DELETE를 넣는 것과 한 트랜잭션으로 묶는 것, 둘 다 필요하다. INSERT만 하면 돌릴 때마다 행이 늘고, 둘을 따로 커밋하면 지운 채로 멈출 수 있다. 함께 커밋하면 중간에 죽어도 예전 값이 남는다.

```widget report: 토요일 실행을 다시 돌려 리포트 고치기
어제를 세는 코드로는 몇 번을 돌려도 토요일이 채워지지 않는다. 맡은 간격을 세더라도 INSERT만 하면 돌릴 때마다 1,200씩 늘어난다. 맡은 간격을 세고 DELETE와 INSERT를 함께 쓸 때만 몇 번을 돌려도 1,200이다.
```

같은 날짜가 동시에 두 번 돌면 이것만으로는 중복을 막지 못한다. 테이블에 `PRIMARY KEY (day, campaign_id)`를 걸어 두면 나중 것이 오류로 멈춘다.

### 원자성: 알림을 다른 태스크로 떼어 내기

모두 되거나 아무것도 안 되거나 둘 중 하나여야 한다는 성질이 **원자성**이다. 집계는 저장됐는데 알림만 실패한 태스크는 반만 끝난 상태로 남고, 재시도하면 집계부터 다시 돈다. 알림을 다른 태스크로 떼어 내면 알림만 다시 돈다.

```flow 실패한 태스크만 다시 돌리기
실패: notify
wait_late_events -> aggregate
aggregate -> export_report, notify
```

`wait_late_events`와 `export_report`는 아래 두 절에서 만든다.

알림 자체는 두 번 나갈 수 있다. 메시지는 보내졌는데 성공으로 기록되기 전에 태스크가 죽으면, 재시도할 때 또 보낸다. 되돌릴 수 없는 일을 떼어 두면 적어도 집계까지 다시 건드리지는 않는다.

## 늦게 도착하는 데이터(late data): 기다리거나 다시 세기

토요일 밤 11시 50분에 지하철에서 본 광고의 노출은, 휴대폰이 다시 연결된 일요일 아침에야 서버에 도착할 수 있다. 일요일 0시의 집계에는 들어가지 못한다.

늦는 시간이 대체로 정해져 있다면 집계를 그만큼 미룬다. 스케줄을 새벽 3시로 옮기면 간격도 3시부터 3시까지로 밀리므로, 스케줄은 자정에 두고 첫 태스크로 `TimeDeltaSensor`를 넣는다. 간격이 끝난 때부터 정한 시간만큼 기다리는 태스크다.

```python
from datetime import timedelta
from airflow.providers.standard.sensors.time_delta import TimeDeltaSensor

wait = TimeDeltaSensor(
    task_id="wait_late_events",
    delta=timedelta(hours=3),
    deferrable=True,  # 기다리는 동안 워커를 차지하지 않는다
)
wait >> aggregate_task
```

Airflow 2의 센서에는 `deferrable`이 없다. 대신 `airflow.sensors.time_delta`의 `TimeDeltaSensorAsync`를 쓴다.

오래 기다릴수록 놓치는 이벤트는 줄지만, 광고주가 리포트를 받는 때도 늦어진다. 이벤트가 보통 얼마나 늦게 오는지 세어 보고, 더 기다려도 몇 건밖에 늘지 않는 지점에서 끊는다.

```timeline 기다리는 만큼 늦게 온 노출이 들어간다
길이: 12시간
손잡이: 일요일 0시부터 기다리는 시간, 0
# 토요일 22시 30분의 노출
0-1.5 오는 중
1.5 도착
> 0-1.5 놓침: 집계할 때 아직 도착하지 않았다.
> 1.5-12 셈: 토요일 노출에 들어간다.
# 토요일 23시 50분의 노출
0-9 오는 중
9 도착
> 0-9 놓침: 집계할 때 아직 도착하지 않았다.
> 9-12 셈: 토요일 노출에 들어간다.
```

그보다 늦게 온 것은 그 날짜를 다시 센다. `event_time`은 도착한 때가 아니라 광고가 보인 때이니, 토요일 실행을 clear하면 늦게 온 이벤트도 토요일로 들어간다.

## Jinja 템플릿으로 명령어와 SQL에 간격 넘기기

명령어나 SQL처럼 문자열로 적는 곳에는 Jinja 템플릿을 쓴다. 태스크가 실행될 때 `{{ }}` 자리에 그 실행의 값이 채워진다. 집계한 날짜의 리포트를 파일로 뽑는 태스크라면 이렇게 적는다.

```python
from airflow.providers.standard.operators.bash import BashOperator

DAY = "{{ data_interval_start.in_timezone('Asia/Seoul') | ds }}"

BashOperator(
    task_id="export_report",
    bash_command=f"export-report --day {DAY} --out /reports/{DAY}.csv",
)
```

`| ds`는 시각을 `2026-01-03` 같은 날짜로 바꾸는 필터다. 템플릿이 주는 시각은 UTC라서 서울의 3일 0시는 `2026-01-02 15:00:00+00:00`이다. 날짜만 떼어 내면 하루가 밀리니, 서울 시간으로 먼저 바꿨다. 자주 쓰는 `{{ ds }}`도 UTC 기준이라 같은 점을 조심해야 한다.

## 시뮬레이터: schedule, 간격, catchup 바꿔 보기

설정을 하나씩 바꾸면서 어떤 실행이 언제 생기는지 볼 수 있다. 실행을 누르면 그 실행이 받는 값이 나온다.

```widget schedule: 설정에 따라 생기는 실행
간격 방식에서는 간격이 끝날 때마다 그 간격을 맡은 실행이 생기고, 시점 방식에서는 시작과 끝이 같은 실행이 생긴다. catchup을 켜면 밀린 실행이 모두, 끄면 가장 최근 것 하나만 바로 시작한다.
```

## Airflow 3이 간격을 기본에서 뺀 이유

모든 DAG이 구간을 다루지는 않기 때문이다. 매일 자정에 외부 API를 불러 캠페인의 남은 예산을 저장한다면, 필요한 것은 어제 하루가 아니라 지금 이 순간의 값이다. 이런 일에까지 간격을 씌우면 4일 0시에 받은 값에 3일이라는 날짜가 붙는다.

| 버전 | 바뀐 것 |
| --- | --- |
| 2.2 | 간격에 data interval이라는 이름을 주고, `execution_date`를 `logical_date`로 바꿨다 |
| 2.4 | 간격 없이 시점에만 도는 `CronTriggerTimetable`이 생겼다 |
| 2.9 | 둘 중 무엇을 기본으로 할지 고르는 `create_cron_data_intervals`가 생겼다. 기본값은 간격이었다 |
| 3.0 | 그 기본값이 시점으로 바뀌었다 |

간격이 쓸모없어진 것은 아니다. 모든 DAG에 간격이 있다고 가정하는 대신, **간격이 필요한 DAG이 직접 말하게** 바뀌었다.

## 새 DAG을 만들 때 물어볼 것

1. 이 일은 구간을 다루는가, 지금 이 순간의 값이 필요한가. 구간이라면 `CronDataIntervalTimetable`을 적는다.
2. 태스크는 맡은 간격만 읽고 쓰는가. `today()`나 `now()`로 날짜를 정하는 곳이 없어야 한다.
3. 같은 간격을 두 번 돌려도 결과가 같은가. 직접 clear해서 확인해 본다.

## 참고 자료

동작은 공식 문서의 [Timetables](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/timetable.html), [Dag Runs](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/dag-run.html), [Backfill](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/backfill.html), [Templates reference](https://airflow.apache.org/docs/apache-airflow/stable/templates-ref.html), [Best Practices](https://airflow.apache.org/docs/apache-airflow/stable/best-practices.html), [Upgrading to Airflow 3](https://airflow.apache.org/docs/apache-airflow/stable/installation/upgrading_to_airflow3.html)를 참고했다.

간격이 생기고 기본에서 빠진 과정은 [AIP-39](https://cwiki.apache.org/confluence/display/AIRFLOW/AIP-39+Richer+scheduler_interval), [AIP-83 보완 문서](https://cwiki.apache.org/confluence/spaces/AIRFLOW/pages/334760758/AIP-83+amendment+to+support+classic+Airflow+authoring+style), [이슈 #34695](https://github.com/apache/airflow/issues/34695), [PR #34851](https://github.com/apache/airflow/pull/34851), [PR #47070](https://github.com/apache/airflow/pull/47070)에 있다. Airflow 3으로 올린 사용자가 [왜 시작과 끝이 같은지 물은 글](https://github.com/apache/airflow/discussions/51371)도 있다.
