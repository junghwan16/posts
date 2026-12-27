---
title: 'Airflow 스케줄링: 데이터 간격, catchup, 백필, 멱등성'
pubDate: 2026-12-25
description: 'Airflow가 스케줄을 간격으로 나누는 이유와 Airflow 3에서 그 기본값이 바뀐 까닭, 그리고 실패한 날을 다시 돌리고 지난 날을 채워도 숫자가 맞는 태스크를 만드는 방법을 광고 성과 집계를 예로 정리했다.'
---

광고를 싣는 앱이 있다고 해 보자. 광고가 보이거나 눌릴 때마다 `ad_events` 테이블에 이벤트가 한 행씩 쌓인다. 자정이 지나면 전날의 노출과 클릭을 캠페인별로 세어 `campaign_daily`에 저장하고, 광고주는 아침에 이 숫자를 리포트로 본다.

매일 자정에 돌리는 것만이라면 cron으로 충분하다. 어려운 것은 제때 돌지 못한 날이다. 이 글에서는 그런 날에 무엇이 잘못되는지부터 보고, Airflow가 왜 시간을 간격으로 나누는지, 그 간격으로 지난 날을 어떻게 다시 채우는지 정리한다. 동작은 Airflow 2.11.2와 3.4.1에서 확인했다.

## 한눈에 보기

| 찾는 것 | 요점 |
| --- | --- |
| [데이터 간격(data interval)](#데이터-간격data-interval-실행마다-맡은-구간) | 실행마다 맡은 구간이다. `data_interval_start`와 `data_interval_end`로 받는다. |
| [실행이 시작되는 때](#start_date와-schedule-실행은-간격이-끝날-때-시작된다) | 간격이 끝날 때다. 1일 치는 2일 0시에 돈다. |
| [Airflow 3의 `"@daily"`](#airflow-3에서-daily의-간격은-길이가-0이다) | 간격의 길이가 0이다. 간격이 필요하면 `CronDataIntervalTimetable`을 적는다. |
| [늦게 온 데이터](#늦게-도착하는-데이터late-data-기다리거나-다시-세기) | `TimeDeltaSensor`로 기다리고, 그보다 늦으면 다시 센다. |
| [`catchup`](#지난-간격-채우기-catchup과-백필backfill) | 밀린 간격을 모두 돌릴지 정한다. 기본값은 Airflow 2에서 `True`, 3에서 `False`다. |
| [백필(backfill)](#백필backfill-필요한-날짜만-골라-채우기) | 필요한 날짜만 골라 채운다. Airflow 3에서는 이미 실행한 날짜를 건너뛰는 것이 기본이다. |
| [멱등성(idempotency)](#재시도와-멱등성idempotency-원자성atomicity) | 그 날짜의 행을 지우고 다시 넣는다. 둘을 한 트랜잭션으로 묶는다. |

## 오늘을 기준으로 어제를 세면 생기는 문제

집계는 주어진 구간의 이벤트를 세어 저장하는 함수 하나로 끝난다. `connect()`는 블록이 끝날 때 커밋한다고 하자.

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

남은 일은 `start`와 `end`를 정하는 것이다. 자정에 도는 작업이니 어제 0시부터 오늘 0시까지로 적으면 될 것 같다.

```python
def aggregate():
    start = pendulum.yesterday(SEOUL)
    end = pendulum.today(SEOUL)
    count_events(start, end)
```

제때 돌면 맞다. 그런데 1월 4일 일요일 0시, 토요일 치를 세려던 실행이 데이터베이스 장애로 실패했다. 월요일 0시 실행은 문제없이 끝났다. 월요일 오전 10시에 출근해서, 실패한 실행을 다시 돌린다.

```quiz 리포트는 어떻게 될까
(x) 토요일이 채워진다: 이 코드가 세는 날은 오늘의 어제다. 월요일의 어제는 토요일이 아니다.
(o) 일요일이 두 배가 된다: 월요일의 어제인 일요일을 다시 세어 덧붙인다.
(x) 실행이 또 실패한다: 이제 데이터베이스가 살아 있어서 실행은 성공으로 끝난다.
```

이 코드에게 어제는 토요일이 아니라 일요일이다. 실행은 성공으로 끝난다. 하지만 토요일은 여전히 비어 있고, 자정에 이미 센 일요일은 한 번 더 저장된다. 아래는 캠페인 하나의 노출 수다.

| 날짜 | 실제 노출 | 다시 돌린 뒤의 리포트 |
| --- | --- | --- |
| 1월 3일 토요일 | 1,200 | 없음 |
| 1월 4일 일요일 | 900 | 1,800 |

코드는 언제 도는지만 보고 날짜를 정했다. 정작 알아야 했던 것은 **이 실행이 원래 어느 날을 맡았는지**다.

## 데이터 간격(data interval): 실행마다 맡은 구간

Airflow는 시간을 일정한 간격으로 나누고, 실행마다 하나씩 맡긴 뒤 그 양 끝을 기록해 둔다. 이 구간을 **데이터 간격**(data interval)이라고 부른다. 함수의 인자 이름을 `data_interval_start`, `data_interval_end`로 적으면 기록해 둔 값을 그대로 넘겨받는다.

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
    PythonOperator(task_id="aggregate", python_callable=aggregate)
```

바뀐 것은 구간을 정하는 쪽이다. 이제 코드는 오늘이 며칠인지 묻지 않는다. 토요일 치를 맡은 실행은 월요일에 다시 돌려도, 한 달 뒤에 다시 돌려도 3일 0시부터 4일 0시까지를 센다.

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

월요일에 다시 돌려도 토요일 노출은 1,200으로 채워지고 일요일은 900 그대로다. 뒤에서 볼 백필과 재시도도 모두 이 기록 위에서 돌아간다.

연산자를 가져오는 줄은 Airflow 3을 따랐다. Airflow 2에서는 `airflow.operators.python`에서 가져온다.

## start_date와 schedule: 실행은 간격이 끝날 때 시작된다

간격은 두 값으로 만들어진다. `start_date`는 언제부터 나눌지, `schedule`은 얼마마다 나눌지 정한다. 토요일의 노출은 토요일이 다 지나야 셀 수 있으니, 하루짜리 간격을 맡은 실행은 그 하루가 끝나는 순간에 시작된다. `start_date`를 1월 1일로 적은 이 DAG의 첫 실행도 1일이 아니라 2일 0시에 시작해서 1일 치를 맡는다.

```runs 하루짜리 간격과 실행이 시작되는 때
날짜: 1월 1일, 2일, 3일, 4일
시계: 지금, 2일 12시
1일 치: 1일-2일, 실행 2일
2일 치: 2일-3일, 실행 3일
3일 치: 3일-4일, 실행 4일
```

간격은 빈틈도 겹침도 없이 이어진다. 앞 간격이 끝나는 때가 다음 간격이 시작하는 때다. 시작은 포함하고 끝은 포함하지 않으므로, 앞의 SQL처럼 `>=`와 `<`로 비교하면 자정에 걸친 이벤트도 두 번 세거나 빠뜨리지 않는다.

### 주기를 적는 방법: 프리셋, cron 식, timedelta

주기는 세 가지 방법으로 적을 수 있다.

| 방법 | 예 | 뜻 |
| --- | --- | --- |
| 프리셋 | `@daily` | 매일 0시 |
| cron 식 | `0 9 * * 1-5` | 평일 오전 9시 |
| `timedelta` | `timedelta(days=3)` | 3일마다 |

cron 식은 "3일마다"를 정확히 적지 못한다. `0 0 */3 * *`은 매달 1일부터 다시 세기 때문에, 31일에 돈 다음 바로 이튿날인 1일에 또 돈다. 이렇게 앞 실행에서 얼마나 지났는지가 중요할 때 `timedelta`를 쓰고, 간격은 `DeltaDataIntervalTimetable`로 만든다.

## Airflow 3에서 @daily의 간격은 길이가 0이다

앞의 코드에서 `schedule="@daily"`라고만 적지 않은 데는 이유가 있다. Airflow 2에서는 그렇게만 적어도 하루짜리 간격이 생겼다. Airflow 3의 기본값에서는 실행이 시작되는 때는 같지만 간격의 시작과 끝이 같은 시각이다. 길이가 0이니 맡은 구간이 없다.

그래서 광고 집계처럼 간격이 필요한 쪽이 조심해야 한다. `schedule="@daily"`로 바꾸고 Airflow 3에서 돌리면 조건은 4일 0시 이상, 4일 0시 미만이 된다. 여기에 맞는 이벤트는 없으니 한 행도 저장하지 않는데, 오류가 아니라서 실행은 성공으로 끝난다.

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

3.0으로 올린 사용자가 [왜 시작과 끝이 같은지 물은 글](https://github.com/apache/airflow/discussions/51371)에는 1년 반이 지난 지금도 같은 질문이 달린다.

기본값을 그대로 두고 `logical_date`에서 하루를 빼는 방법도 있다. 시점 방식에서 이 값은 실행이 예정된 시각이다. 이것도 기록에 남으므로 월요일에 다시 돌려도 토요일을 제대로 센다. 다만 하루라는 길이를 코드가 따로 알고 있어야 해서, 주기를 바꿀 때 스케줄과 코드를 함께 고쳐야 한다. 구간을 다루는 일이라면 간격으로 적는 편이 안전하다.

이미 Airflow 3의 기본값으로 돌고 있던 DAG은 간격 방식으로 바꾸는 시점에 하루치를 건너뛴다. 빠진 날은 뒤에서 볼 [백필](#백필backfill-필요한-날짜만-골라-채우기)로 채운다.

### 간격을 기본에서 뺀 이유

`"@daily"`만 적어도 간격이 생기던 편리한 방식을 왜 기본에서 뺐을까. 처음의 가정부터 보자. Airflow 개발자 Daniel Standish는 [2024년에 쓴 설계 문서](https://cwiki.apache.org/confluence/spaces/AIRFLOW/pages/334760758/AIP-83+amendment+to+support+classic+Airflow+authoring+style)에서, Airflow는 처음부터 사용자가 날짜별로 나눈 데이터를 처리한다고 가정해 왔다고 설명한다. 하루가 끝나야 실행이 시작되는 것도, 백필이 빈 날짜를 채우는 일인 것도 그 가정에서 나왔다는 것이다. 광고 집계 같은 일에는 잘 맞는 설계다.

그런데 Airflow로 하는 일이 모두 그렇지는 않다. 매일 자정에 외부 API를 불러 캠페인의 남은 예산을 저장한다고 해 보자. 필요한 것은 어제 하루가 아니라 지금 이 순간의 값이다. 이런 일에까지 간격을 씌우면 4일 0시에 받은 값에 3일이라는 날짜가 붙는다. 그 날짜의 이름마저 `execution_date`, 곧 실행 날짜였다.

간격을 정식 개념으로 만든 2021년의 설계 문서 [AIP-39](https://cwiki.apache.org/confluence/display/AIRFLOW/AIP-39+Richer+scheduler_interval)도 같은 문제를 짚는다. 기간이 끝난 뒤에 도는 방식은 전통적인 데이터 처리에는 맞지만, API로 그때그때의 값을 받아 두는 일에는 헷갈린다는 것이다. `execution_date`는 처음 배우는 사람이 가장 헷갈려 하는 개념 가운데 하나로 꼽았다.

이후의 변화는 둘을 갈라놓는 과정이었다.

| 버전 | 바뀐 것 |
| --- | --- |
| 2.2 | 간격에 data interval이라는 이름을 주고, `execution_date`를 `logical_date`로 바꿨다 |
| 2.4 | 간격 없이 시점에만 도는 `CronTriggerTimetable`이 생겼다 |
| 2.9 | 둘 중 무엇을 기본으로 할지 고르는 설정이 생겼다. 기본값은 간격이었다 |
| 3.0 | 그 기본값이 시점으로 바뀌었다 |

2.9의 설정은 [한 사용자의 제안](https://github.com/apache/airflow/issues/34695)에서 시작됐다. 간격이 필요 없는 많은 사용자는 cron처럼 돌기를 기대하는데, 그렇지 않은 동작이 Airflow는 직관적이지 않다는 인상을 준다는 내용이다. 의견이 하나로 모인 것은 아니었다. Standish는 직관적이지 않다는 데는 동의하면서도, 고를 것이 늘면 설명할 것도 는다고 걱정했다. 결국 3.0에서 [기본값을 바꾼 PR](https://github.com/apache/airflow/pull/47070)이 든 이유는 짧다. 시점 방식이 처음 쓰는 사람에게 더 직관적이라는 것이다.

간격이 쓸모없어져서 뺀 것은 아니다. 같은 PR은 예전 방식을 설정이나 타임테이블로 계속 쓸 수 있다고 적었다. 모든 DAG에 간격이 있다고 가정하는 대신, **간격이 필요한 DAG이 직접 말하게** 바뀌었다고 보면 된다.

## Jinja 템플릿으로 명령어와 SQL에 간격 넘기기

파이썬 함수는 간격을 인자로 받지만, 명령어나 SQL처럼 문자열로 적는 곳에는 Jinja 템플릿을 쓴다. 태스크가 실행될 때 `{{ }}` 자리에 그 실행의 값이 채워진다. 집계한 날짜의 리포트를 파일로 뽑는 태스크라면 이렇게 적는다.

```python
DAY = "{{ data_interval_start.in_timezone('Asia/Seoul') | ds }}"

BashOperator(
    task_id="export_report",
    bash_command=f"export-report --day {DAY} --out /reports/{DAY}.csv",
)
```

`| ds`는 시각을 `2026-01-03` 같은 날짜로 바꾸는 필터다. 템플릿이 주는 시각은 UTC라서 서울의 3일 0시는 `2026-01-02 15:00:00+00:00`으로 찍힌다. 가리키는 순간은 같지만 날짜만 떼어 내면 하루가 밀리니, 서울 시간으로 먼저 바꿨다. 자주 쓰는 `{{ ds }}`도 UTC 기준이라 같은 점을 조심해야 한다.

## 늦게 도착하는 데이터(late data): 기다리거나 다시 세기

Airflow가 아는 것은 시간이 지났다는 사실뿐이다. 토요일 밤 11시 50분에 지하철에서 본 광고의 노출은, 휴대폰이 다시 연결된 일요일 아침에야 서버에 도착할 수 있다. 일요일 0시의 집계에는 들어가지 못한다.

늦는 시간이 대체로 정해져 있다면 집계를 그만큼 미룬다. 스케줄을 새벽 3시로 옮기면 간격도 3시부터 3시까지로 밀리므로, 스케줄은 자정에 두고 첫 태스크로 `TimeDeltaSensor`를 넣는다. 간격이 끝난 때부터 정한 시간만큼 기다리는 태스크다. 오래 기다릴수록 놓치는 이벤트는 줄지만, 광고주가 리포트를 받는 때도 그만큼 늦어진다.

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

얼마나 기다릴지는 이벤트가 늦는 정도를 보고 정한다. 토요일 노출 가운데 30건이 늦게 왔고, 도착한 때가 아래와 같다고 해 보자. 처음 두세 시간은 기다린 보람이 크지만, 그 뒤로는 몇 건을 더 세려고 리포트를 오래 붙잡아 두는 셈이 된다.

```chart 오래 기다릴수록 놓치는 노출이 줄어든다
가로: 기다린 시간, 시간
세로: 놓친 노출, 건
# 토요일
0: 30, 1: 19, 2: 13, 3: 10, 4: 8, 5: 7, 6: 6, 7: 5, 8: 4, 9: 2, 10: 1, 11: 1, 12: 0
```

그보다 늦게 온 것은 다시 세는 수밖에 없다. 토요일 실행을 다시 돌리면 같은 간격을 세고, `event_time`은 도착한 때가 아니라 광고가 보인 때이니 늦게 온 이벤트도 토요일로 들어간다. 이벤트가 오래 쌓이면 테이블도 날짜별로 나눠 두는 편이 좋다. 이렇게 기준을 정해 나눈 조각을 파티션이라고 한다. 간격과 파티션의 경계가 같으면 하루를 다시 셀 때 그 하루의 조각만 읽으면 된다.

## 지난 간격 채우기: catchup과 백필(backfill)

`start_date`가 1월 1일인 이 DAG을 1월 5일 오전 10시에 처음 켰다고 해 보자. 이미 끝난 간격이 네 개 있다. 이것을 어떻게 할지는 `catchup`이 정한다.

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

켜 두면 밀린 간격을 모두 실행하고, 꺼 두면 가장 최근 간격 하나만 실행한다. 기본값은 Airflow 2에서 `True`, 3에서 `False`다. `start_date`를 먼 과거로 적고 `catchup`을 켜면 실행 수백 개가 줄줄이 만들어질 수 있으니, 기본값에 맡기지 말고 적어 두는 것이 좋다.

### 백필(backfill): 필요한 날짜만 골라 채우기

`catchup`을 꺼 두었더라도 필요한 날짜만 골라 채울 수 있다. 이것이 백필(backfill)이다. 광고 집계라면 새 지표를 추가하고 지난달부터 다시 계산할 때 쓴다.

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

범위는 간격이 시작하는 날로 고르고, 양 끝을 모두 포함한다. 여기서도 시간대를 조심해야 한다. `2026-01-01`처럼 날짜만 적으면 UTC 0시로 읽어서, 서울 시간으로 도는 이 DAG에서는 1일 치가 빠진다.

Airflow 3에서는 백필을 스케줄러가 맡아 돌리고, 화면의 Trigger 메뉴에서도 만들 수 있다. 이미 실행한 날짜는 건너뛰는 것이 기본이라, 지난 날짜를 다시 계산하려면 `--reprocess-behavior completed`를 붙인다.

날짜 없이 `airflow dags trigger`로 한 번 실행하는 것은 백필과 다르다. Airflow 3에서는 이런 실행에 데이터 간격이 없어서, 간격을 꺼내 쓰는 태스크는 실패한다.

## 재시도와 멱등성(idempotency), 원자성(atomicity)

간격이 맞아도 숫자가 틀릴 수 있다. 백필이든 재시도든 늦게 온 이벤트 때문이든, 같은 날짜의 태스크는 여러 번 돈다. 그런데 `count_events`는 돌 때마다 행을 덧붙인다. 집계를 저장하고 바로 알림까지 보내도록 고쳤다고 해 보자. 재시도는 한 번 하도록 설정했다.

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

문제가 두 가지 겹쳐 있다. 하나는 저장만 되고 알림은 안 된, 반만 끝난 상태가 생긴다는 것이다. 모두 되거나 아무것도 안 되거나 둘 중 하나여야 한다는 성질이 **원자성**이다. 다른 하나는 다시 돌 때마다 행이 늘어난다는 것이다. 같은 입력으로 몇 번을 돌려도 결과가 같은 성질이 **멱등성**이다.

### 원자성: 알림을 다른 태스크로 떼어 내기

반만 끝나는 문제는 알림을 다른 태스크로 떼어 내면 풀린다. 그러면 알림이 실패해도 알림만 다시 돈다.

```flow 실패한 태스크만 다시 돌리기
실패: notify
wait_late_events -> aggregate
aggregate -> export_report, notify
```

### 멱등성: DELETE와 INSERT를 한 트랜잭션으로 묶기

행이 늘어나는 문제는 그 날짜의 결과를 덧붙이지 않고 통째로 바꾸면 풀린다. `count_events`에서 INSERT 앞에 한 줄을 더한다.

```python
    with connect() as conn:  # DELETE와 INSERT를 함께 커밋한다
        conn.execute("DELETE FROM campaign_daily WHERE day = %(day)s", params)
        conn.execute("""
            INSERT INTO campaign_daily (day, campaign_id, impressions, clicks)
            ...
        """, params)
```

```widget report: 토요일 실행을 다시 돌려 리포트 고치기
어제를 세는 코드로는 몇 번을 돌려도 토요일이 채워지지 않는다. 맡은 간격을 세더라도 INSERT만 하면 돌릴 때마다 1,200씩 늘어난다. 맡은 간격을 세고 DELETE와 INSERT를 함께 쓸 때만 몇 번을 돌려도 1,200이다.
```

맡은 간격을 세고 통째로 바꾸면, 몇 번을 돌려도 토요일의 행은 캠페인마다 하나다. 늦게 온 이벤트가 있으면 새 숫자로 바뀐다. DELETE와 INSERT 사이에 죽으면 둘 다 취소되어 예전 값이 남는다. 한 트랜잭션으로 묶어도 INSERT만 하면 행이 늘고, 지우고 넣더라도 따로 커밋하면 지운 채로 멈출 수 있으니 둘 다 필요하다.

알림은 조금 다르다. 메시지는 보내졌는데 성공으로 기록되기 전에 태스크가 죽으면, 재시도할 때 같은 메시지가 또 나간다. 되돌릴 수 없는 일은 따로 떼어 두어야 적어도 집계까지 다시 건드리지 않는다.

## 시뮬레이터: schedule, 간격, catchup 바꿔 보기

지금까지 본 설정을 한자리에 모았다. 하나씩 바꾸면서 어떤 실행이 언제 생기는지 보고, 실행을 누르면 그 실행이 받는 값을 볼 수 있다.

```widget schedule: 설정에 따라 생기는 실행
간격 방식에서는 간격이 끝날 때마다 그 간격을 맡은 실행이 생기고, 시점 방식에서는 시작과 끝이 같은 실행이 생긴다. catchup을 켜면 밀린 실행이 모두, 끄면 가장 최근 것 하나만 바로 시작한다.
```

주기를 평일로 바꾸면 2일 금요일을 맡은 실행이 5일 월요일 0시에야 시작한다. 금요일에 시작한 간격이 다음 평일인 월요일에 끝나기 때문이다. AIP-39도 이 경우를 고쳐야 할 예로 들었다. 금요일 치를 토요일에 받아야 한다면 매일 돌리고 주말은 건너뛰게 하는 편이 낫다.

## 정리

간격은 실행에게 언제 도는지가 아니라 무엇을 맡았는지 알려 준다. 태스크가 맡은 간격만 읽고 쓰면 자정의 집계도, 월요일에 다시 돌리는 토요일 치도, 지난달을 채우는 백필도 모두 같은 코드로 할 수 있다. 반대로 구간이 아니라 지금 이 순간이 필요한 일이라면 간격은 없어도 된다. Airflow 3은 그 선택을 DAG을 쓰는 사람에게 맡겼다.

DAG을 새로 만들 때는 세 가지를 물어보면 된다. **이 일은 구간을 다루는가, 태스크는 맡은 간격만 건드리는가, 같은 간격을 두 번 돌려도 결과가 같은가.**

## 참고 자료

간격이 생기고 기본에서 빠진 과정은 [AIP-39](https://cwiki.apache.org/confluence/display/AIRFLOW/AIP-39+Richer+scheduler_interval), [AIP-83 보완 문서](https://cwiki.apache.org/confluence/spaces/AIRFLOW/pages/334760758/AIP-83+amendment+to+support+classic+Airflow+authoring+style), [이슈 #34695](https://github.com/apache/airflow/issues/34695), [PR #34851](https://github.com/apache/airflow/pull/34851), [PR #47070](https://github.com/apache/airflow/pull/47070)을 읽고 정리했다.

동작은 공식 문서의 [Timetables](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/timetable.html), [Dag Runs](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/dag-run.html), [Backfill](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/backfill.html), [Templates reference](https://airflow.apache.org/docs/apache-airflow/stable/templates-ref.html), [Best Practices](https://airflow.apache.org/docs/apache-airflow/stable/best-practices.html), [Upgrading to Airflow 3](https://airflow.apache.org/docs/apache-airflow/stable/installation/upgrading_to_airflow3.html)를 참고했다.
