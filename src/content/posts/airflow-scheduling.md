---
title: 'Airflow 스케줄링은 시간을 간격으로 나눈다'
pubDate: 2026-12-25
description: 'Airflow가 스케줄을 간격으로 나누고 실행을 시작하는 방식, 그 간격을 태스크에서 쓰는 방법, 지난 간격을 채우는 백필, 그리고 여러 번 돌아도 괜찮은 태스크를 만드는 원칙을 정리했다.'
---

가게의 하루 매출을 매일 집계한다고 해 보자. 스케줄러에게 바라는 것은 두 가지다. 제때 돌려 줄 것, 그리고 **어느 날의 매출을 세야 하는지** 알려 줄 것.

앞의 것은 cron으로도 된다. Airflow의 스케줄링은 뒤의 것까지 다룬다. 시간을 일정한 간격으로 나누고, 실행마다 간격을 하나씩 맡긴다. 이 글에서는 간격이 어떻게 만들어지고 실행은 언제 시작되는지, 그 간격을 태스크에서 어떻게 쓰는지, 지난 간격은 어떻게 채우는지 차례로 정리한다. 동작은 Airflow 2.11.2와 3.4.1을 기준으로 적었다.

## 스케줄은 시작 날짜와 주기로 정한다

DAG의 스케줄은 두 값으로 정해진다. `start_date`는 언제부터 간격을 나눌지, `schedule`은 얼마마다 나눌지 정한다. 주기는 세 가지 방법으로 적을 수 있다.

| 방법 | 예 | 뜻 |
| --- | --- | --- |
| 프리셋 | `@daily` | 매일 0시 |
| cron 식 | `0 9 * * 1-5` | 평일 오전 9시 |
| `timedelta` | `timedelta(days=3)` | 3일마다 |

자주 쓰는 주기는 프리셋이면 충분하고, 요일이나 시각을 고르려면 cron 식을 쓴다. 다만 cron 식은 "3일마다"를 정확히 적지 못한다. `0 0 */3 * *`은 매달 1일부터 다시 세기 때문에, 31일에 돈 다음 바로 이튿날인 1일에 또 돈다. 이렇게 앞 실행에서 얼마나 지났는지가 중요할 때 `timedelta`를 쓴다.

## 실행은 간격이 끝날 때 시작된다

1월 3일 매출은 3일이 다 지나야 셀 수 있다. 그래서 하루짜리 간격을 맡은 실행은 그 하루가 끝나는 순간, 곧 다음 날 0시에 시작된다. `start_date`를 1월 1일로 적은 DAG의 첫 실행은 1일이 아니라 2일 0시에 시작해서 1일 치를 맡는다.

```runs 하루짜리 간격과 실행이 시작되는 때
날짜: 1월 1일, 2일, 3일, 4일
1일 치: 1일-2일, 실행 2일
2일 치: 2일-3일, 실행 3일
3일 치: 3일-4일, 실행 4일
```

간격은 빈틈도 겹침도 없이 이어진다. 앞 간격이 끝나는 때가 다음 간격이 시작하는 때다. 이 구간을 Airflow에서는 **데이터 간격**(data interval)이라고 부른다.

여기서 버전을 하나 짚어야 한다. Airflow 2에서는 `@daily`라고만 적어도 이렇게 돌지만, Airflow 3의 기본값은 다르다. 정해진 때에 시작하는 것은 같은데 간격의 길이가 0이다. cron처럼 시점만 남는 셈이라, 하루치 데이터를 다루려면 간격이 필요하다고 직접 적어야 한다.

```python
import pendulum
from airflow import DAG
from airflow.timetables.interval import CronDataIntervalTimetable

SEOUL = pendulum.timezone("Asia/Seoul")

with DAG(
    dag_id="daily_sales",
    start_date=pendulum.datetime(2026, 1, 1, tz=SEOUL),
    schedule=CronDataIntervalTimetable("@daily", timezone=SEOUL),
    catchup=False,
):
    ...
```

이렇게 적으면 두 버전에서 똑같이 하루짜리 간격으로 돈다. `timedelta`로 정한 주기에는 `DeltaDataIntervalTimetable`을 쓴다. 시간대를 서울로 정했으니 하루의 경계도 서울의 0시다. 아래 내용은 모두 이 DAG을 두고 이야기한다.

이미 Airflow 3의 기본값으로 돌고 있던 DAG이라면, 바꾸는 시점에 하루치를 건너뛴다. 빠진 날은 뒤에서 볼 백필로 채워야 한다.

## 간격을 알면 바뀐 만큼만 처리할 수 있다

매일 지금까지의 주문을 전부 다시 세면 코드는 단순하지만, 주문이 쌓일수록 느려진다. 새로 생긴 하루치만 처리해서 더해 가는 편이 가볍다. 이런 방식을 증분 처리라고 한다. 증분 처리에는 조건이 하나 있다. 이번에 처리할 구간이 어디부터 어디까지인지 정확히 알아야 한다.

cron은 시점만 안다. 4일 0시에 스크립트를 깨워 줄 뿐, 처리할 구간은 스크립트가 알아내야 한다. 그래서 흔히 오늘 날짜에서 하루를 뺀다. 제때 돌면 문제가 없다. 하지만 3일 치 집계가 실패해서 6일에 다시 돌리면, 같은 스크립트가 5일 매출을 센다.

```runs 실패한 3일 치를 1월 6일에 다시 돌리면
날짜: 1월 3일, 4일, 5일, 6일
# 오늘에서 하루를 빼는 cron 스크립트
5일 치: 5일-6일, 실행 6일 10시
# 간격을 기억하는 Airflow
3일 치: 3일-4일, 실행 6일 10시
```

Airflow는 실행마다 맡은 간격을 기록해 둔다. 3일 치를 맡은 실행은 언제 다시 돌려도 3일 0시부터 4일 0시까지를 가리킨다. 뒤에서 볼 백필과 재시도도 모두 이 기록 위에서 돌아간다.

## 태스크는 템플릿으로 간격을 받는다

맡은 간격은 Jinja 템플릿으로 꺼낸다. 태스크가 실행될 때 `{{ }}` 자리에 그 실행의 값이 채워진다.

| 변수 | 3일 치를 맡은 실행에서의 값 |
| --- | --- |
| `data_interval_start` | 3일 0시, 간격의 시작 |
| `data_interval_end` | 4일 0시, 간격의 끝 |
| `logical_date` | 3일 0시, 간격의 시작과 같다 |

`logical_date`의 예전 이름은 `execution_date`, 곧 실행 날짜였다. 이름과 달리 실행한 날이 아니라 맡은 간격이 시작하는 날이다. 4일에 계산한 매출이라도 장부에는 3일 매출로 적는 것과 같다. 헷갈리기 쉬운 이름이라 Airflow 2.2부터 논리적 날짜라는 뜻의 지금 이름으로 바뀌었고, 3에서는 옛 이름이 아예 사라졌다.

주문을 가져오는 태스크라면 간격의 양 끝을 그대로 넘기면 된다.

```python
DAY = "{{ data_interval_start.in_timezone('Asia/Seoul') | ds }}"

BashOperator(
    task_id="fetch_orders",
    bash_command=(
        "fetch-orders"
        " --from '{{ data_interval_start }}'"
        " --to '{{ data_interval_end }}'"
        f" > /data/orders/{DAY}.csv"
    ),
)
```

시작은 포함하고 끝은 포함하지 않는 것으로 정해 두면, 4일 0시 정각의 주문이 두 번 세어지거나 빠지지 않는다.

`| ds`는 시각을 `2026-01-03` 같은 날짜로 바꾸는 필터다. 템플릿이 주는 시각은 UTC로 적혀 있어서, 서울의 3일 0시는 `2026-01-02 15:00:00+00:00`으로 찍힌다. 가리키는 순간은 같지만 날짜만 떼어 내면 하루가 밀리니, 파일 이름에 쓸 날짜는 서울 시간으로 먼저 바꿨다. 논리적 날짜를 날짜로 적어 주는 `{{ ds }}` 변수도 UTC 기준이라 같은 점을 조심해야 한다.

## 데이터도 간격대로 나눈다

실행이 하루씩 맡는다면 데이터도 하루씩 나눠 두는 것이 자연스럽다. 이렇게 기준을 정해 데이터를 나눈 조각을 파티션이라고 한다. 방금 주문을 날짜별 파일로 저장한 것도 파티션이다. 다음 태스크는 그중 자기 몫만 읽는다.

```python
def save_sales(day: str):
    total = sum_orders(f"/data/orders/{day}.csv")
    ...

PythonOperator(
    task_id="save_sales",
    python_callable=save_sales,
    op_kwargs={"day": DAY},
)
```

3일 치를 맡은 실행은 3일의 주문만 읽고 3일의 합계만 쓴다. 전체를 훑지 않아도 되고, 다른 날짜와 겹치지 않으니 여러 날을 한꺼번에 돌려도 된다. 반대로 태스크 안에서 `datetime.now()`로 날짜를 정하면 앞에서 본 cron 스크립트와 같은 문제가 되살아난다.

간격이 끝났다고 데이터가 다 모였다는 뜻은 아니다. Airflow가 아는 것은 시간이 지났다는 사실뿐이고, 3일 밤의 주문이 4일 새벽에 도착할 수도 있다. 그런 데이터가 있다면 도착을 기다리는 태스크를 앞에 두거나, 나중에 그 간격을 다시 돌려야 한다.

## 지난 간격은 따라잡거나 골라서 채운다

`start_date`가 1월 1일인 이 DAG을 1월 5일 오전 10시에 처음 켰다고 해 보자. 이미 끝난 간격이 네 개 있다. 이것을 어떻게 할지는 `catchup`이 정한다.

```runs 1월 5일 오전 10시에 DAG을 켜면
날짜: 1월 1일, 2일, 3일, 4일, 5일
# `catchup=True`
1일 치: 1일-2일, 실행 5일 10시
2일 치: 2일-3일, 실행 5일 10시
3일 치: 3일-4일, 실행 5일 10시
4일 치: 4일-5일, 실행 5일 10시
# `catchup=False`
4일 치: 4일-5일, 실행 5일 10시
```

켜 두면 밀린 간격을 모두 실행하고, 꺼 두면 가장 최근 간격 하나만 실행한다. 기본값은 Airflow 2에서 `True`, 3에서 `False`다. `start_date`를 먼 과거로 적고 `catchup`을 켜면 실행 수백 개가 줄줄이 만들어질 수 있으니, 기본값에 맡기지 말고 적어 두는 것이 좋다.

꺼 두었더라도 필요한 날짜만 골라 채울 수 있다. 이것이 백필(backfill)이다.

```bash
# Airflow 2
airflow dags backfill daily_sales \
  --start-date 2026-01-01T00:00:00+09:00 \
  --end-date 2026-01-03T00:00:00+09:00

# Airflow 3
airflow backfill create \
  --dag-id daily_sales \
  --from-date 2026-01-01T00:00:00+09:00 \
  --to-date 2026-01-03T00:00:00+09:00
```

범위는 논리적 날짜로 고르고, 양 끝을 모두 포함한다. 여기서도 시간대를 조심해야 한다. `2026-01-01`처럼 날짜만 적으면 UTC 0시로 읽어서, 서울 시간으로 도는 이 DAG에서는 1일 치가 빠진다.

Airflow 3에서는 백필을 스케줄러가 맡아 돌리고, 화면의 Trigger 메뉴에서도 만들 수 있다. 이미 실행한 날짜는 건너뛰는 것이 기본이다. 집계 방식을 고쳐서 지난 날짜를 다시 계산하려면 `--reprocess-behavior completed`를 붙인다.

날짜 없이 `airflow dags trigger`로 한 번 실행하는 것은 백필과 다르다. Airflow 3에서는 이런 실행에 데이터 간격이 없어서, 간격을 꺼내 쓰는 태스크는 실패한다.

## 두 번 돌아도 결과가 같아야 한다

백필로 다시 돌리든, 실패해서 재시도하든, 같은 날짜의 태스크는 언제든 여러 번 돌 수 있다. 3일 매출 30만 원을 저장하고 알림을 보내는 태스크를 보자. 재시도는 한 번 하도록 설정했다.

```python
def save_sales(day: str):
    total = sum_orders(f"/data/orders/{day}.csv")

    with connect() as conn:  # 블록이 끝나면 커밋한다
        conn.execute("INSERT INTO daily_sales VALUES (?, ?)", (day, total))

    notify(day, total)
```

```steps 알림이 실패했을 뿐인데 매출이 두 배가 되면
# 첫 번째 시도가 매출을 저장한다
태스크: 실행 중
저장된 행: 1개
3일 매출: 30만 원
여기까지는 문제가 없다. INSERT는 바로 커밋된다.

# 알림을 보내다가 실패한다
태스크: 실패
저장된 행: 1개
3일 매출: 30만 원
태스크는 실패로 기록되지만, 이미 커밋한 행은 그대로 남는다.

# 재시도가 처음부터 다시 돈다
태스크: 실행 중
저장된 행: 2개
3일 매출: 60만 원 !
실패한 줄부터 이어서 하지 않는다. 같은 INSERT가 한 번 더 실행된다.

# 이번에는 알림까지 보낸다
태스크: 성공
저장된 행: 2개
3일 매출: 60만 원 !
화면에는 성공만 남는다. 매출이 두 배로 적힌 것은 아무도 알려 주지 않는다.
```

문제가 두 가지 겹쳐 있다. 하나는 저장만 되고 알림은 안 된, 반만 끝난 상태가 생긴다는 것이다. 모두 되거나 아무것도 안 되거나 둘 중 하나여야 한다는 성질이 **원자성**이다. 다른 하나는 다시 돌 때마다 행이 하나씩 늘어난다는 것이다. 같은 입력으로 몇 번을 돌려도 결과가 같은 성질이 **멱등성**이다.

반만 끝나는 문제는 알림을 다른 태스크로 떼어 내면 풀린다. 그러면 알림이 실패해도 알림만 다시 돈다. 행이 늘어나는 문제는 그 날짜의 결과를 덧붙이지 않고 통째로 바꾸면 풀린다.

```python
def save_sales(day: str):
    total = sum_orders(f"/data/orders/{day}.csv")

    with connect() as conn:  # DELETE와 INSERT를 함께 커밋한다
        conn.execute("DELETE FROM daily_sales WHERE day = ?", (day,))
        conn.execute("INSERT INTO daily_sales VALUES (?, ?)", (day, total))
```

이제 몇 번을 돌려도 3일의 행은 하나다. DELETE와 INSERT 사이에 죽으면 둘 다 취소되어 예전 값이 남는다. 주문을 날짜별 파일에 통째로 덮어쓴 것도 같은 방법이다. 원자성과 멱등성은 둘 중 하나만으로는 부족하다. 한 트랜잭션으로 묶어도 INSERT만 하면 행이 늘고, 지우고 넣더라도 따로 커밋하면 지운 채로 멈출 수 있다.

알림은 조금 다르다. 메일은 보내졌는데 성공으로 기록되기 전에 태스크가 죽으면, 재시도할 때 같은 메일이 또 나간다. 되돌릴 수 없는 일은 따로 떼어 두어야 적어도 매출까지 다시 건드리지 않는다.

## 정리

Airflow 스케줄링의 중심에는 간격이 있다. 시간을 간격으로 나누고, 간격이 끝나면 실행을 시작하고, 그 실행에 간격의 양 끝을 알려 준다. 태스크가 그 간격의 데이터만 읽고 쓰면 하루치 처리도, 밀린 날짜를 채우는 일도, 실패한 날을 다시 돌리는 일도 모두 같은 코드로 할 수 있다.

DAG을 새로 만들 때는 세 가지를 물어보면 된다. **어떤 간격으로 나눌 것인가, 태스크는 맡은 간격만 건드리는가, 같은 간격을 두 번 돌려도 결과가 같은가.**

## 참고 자료

Airflow 공식 문서의 [Timetables](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/timetable.html), [Dag Runs](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/dag-run.html), [Backfill](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/backfill.html), [Templates reference](https://airflow.apache.org/docs/apache-airflow/stable/templates-ref.html), [Best Practices](https://airflow.apache.org/docs/apache-airflow/stable/best-practices.html), [Upgrading to Airflow 3](https://airflow.apache.org/docs/apache-airflow/stable/installation/upgrading_to_airflow3.html)를 참고했다.
