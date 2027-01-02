---
title: 'Airflow ExternalTaskSensor 밑바닥부터: 다른 DAG 기다리기, logical_date, Asset'
pubDate: 2027-01-02
description: '다른 DAG을 기다리는 ExternalTaskSensor가 왜 필요해졌는지부터, logical_date로 실행을 찾는 방법, 파이프라인에서 쓰는 모습, Asset과 파티션으로 옮겨 가는 길까지 직접 눌러 보며 정리했다.'
---

`ExternalTaskSensor`는 다른 DAG의 실행이 끝났는지 확인하면서 기다리는 태스크다. 붙이는 데는 몇 줄이면 되는데, 붙이고 나면 두 가지로 틀린다. 오지 않을 실행을 일주일 동안 기다리거나, 엉뚱한 날을 보고 통과한다. 센서가 찾는 것이 가장 최근 실행이 아니라 **자기와 `logical_date`가 똑같은 실행**이기 때문이다. `logical_date`는 실행마다 하나씩 붙는 기준 시각이다.

이 글은 밑바닥부터 네 단계로 올라간다. 왜 필요해졌는지, 어떻게 움직이는지, 어디에 쓰는지, 그리고 더 알아 두면 좋은 것이다. 급하면 [증상으로 찾아보기](#증상으로-찾아보기)로 건너뛰어도 된다.

공유 자전거 서비스를 예로 든다. `load_rides`가 어제의 대여 기록을 적재하고, `daily_report`가 그 기록으로 일일 보고서를 만든다. 동작은 Airflow 3.4.1과 standard 프로바이더 1.22.1에서 실행해 확인했다.

## 1. 왜 ExternalTaskSensor가 필요해졌나

### 시작 시각만 늦추면 늦은 날 조용히 틀린다

적재는 자정에 시작해 보통 40분이면 끝난다. 그래서 보고서는 넉넉히 1시에 시작하게 했다. 대부분의 날은 이것으로 충분하다. 문제는 적재가 늦어진 날이다.

```widget night: 적재가 늦어진 밤, 보고서 두 개
적재가 1시 40분에 끝난 날이다. 1시에 시작한 보고서는 그때까지 적재된 14시간치만 세고 성공으로 끝난다. 실제 대여는 4,326건인데 1,812건이라고 적는다. 센서로 기다린 보고서는 1시 40분에 시작해 하루치를 모두 센다.
```

적재도 성공이고 보고서도 성공이다. 숫자만 작다. 바라는 것은 보고서가 1시에 시작하는 것이 아니라 **적재가 끝난 뒤에** 시작하는 것인데, 시각만 적는 스케줄에는 그 뜻을 적을 곳이 없다.

### DAG을 나누면 >>로 이을 수 없다

Airflow에서 순서는 `load >> report`로 적는다. 그러니 두 태스크를 한 DAG에 넣으면 풀린다. 하지만 작업이 늘면 DAG을 나누고 싶어지고, 나누는 순간 `>>`가 사라진다.

```widget split: 작업 네 개를 잇는 네 가지 방법
시계만 보면 앞 작업이 늦어도 뒤 작업이 그냥 시작한다. 한 DAG으로 묶으면 순서는 지켜지지만 스케줄이 하나뿐이라 주기가 다른 작업을 함께 넣기 어렵다. DAG을 나누면 주기는 자유로워지지만 DAG 사이에는 >>를 그을 수 없어 처음 문제로 돌아간다. 읽는 DAG의 첫 태스크로 센서를 두면 나눈 채로 순서를 지킬 수 있다.
```

ExternalTaskSensor가 풀려는 문제는 이것이다. **DAG은 나눈 채로 두고, 앞이 끝난 뒤에 시작한다는 순서만 되찾는다.**

## 2. 기본 개념과 예제

### 센서는 조건이 맞을 때까지 되묻는 태스크다

센서도 태스크다. 다른 태스크와 다른 점은 하는 일이 질문 하나뿐이라는 것이다. 정해진 간격(`poke_interval`)마다 묻고, 맞으면 성공으로 끝나 뒤의 태스크를 시작시킨다. 끝내 아니면 `timeout`에서 실패한다.

ExternalTaskSensor가 묻는 것은 이렇다. 저 DAG의, 저 태스크의, **이 `logical_date`의** 실행이 성공했는가.

보고서 DAG의 첫 태스크로 둔다.

```python
from datetime import timedelta

import pendulum
from airflow.providers.standard.sensors.external_task import ExternalTaskSensor
from airflow.sdk import DAG, CronDataIntervalTimetable, task

SEOUL = pendulum.timezone("Asia/Seoul")

with DAG(
    dag_id="daily_report",
    start_date=pendulum.datetime(2026, 1, 1, tz=SEOUL),
    schedule=CronDataIntervalTimetable("@daily", timezone=SEOUL),
    catchup=False,
):
    wait_for_rides = ExternalTaskSensor(
        task_id="wait_for_rides",
        external_dag_id="load_rides",
        external_task_id="load",
        failed_states=["failed", "skipped", "upstream_failed"],
        timeout=timedelta(hours=2),
        deferrable=True,
    )

    @task
    def report(): ...

    wait_for_rides >> report()
```

`load_rides`는 고칠 것이 없다. 보고서 쪽이 적재 쪽의 상태를 들여다볼 뿐이고, 적재를 시작시키지도 않는다. Airflow 2에는 `airflow.sdk`가 없어서 import하는 곳이 모두 다르다. 센서는 `airflow.sensors.external_task`에 있다.

| 인자 | 뜻 | 적지 않으면 |
| --- | --- | --- |
| `external_task_id` | 기다릴 태스크. 여럿이면 `external_task_ids` | DAG 실행 전체의 상태를 본다 |
| `allowed_states` | 통과시킬 상태 | `success` |
| `failed_states` | 보자마자 센서를 실패시킬 상태. `upstream_failed`는 앞 태스크가 실패해 돌지도 못했다는 뜻이다 | 없음. 앞이 실패해도 계속 기다린다 |
| `execution_delta`, `execution_date_fn` | 어느 시각의 실행을 볼지. 둘 중 하나만 적는다 | 나와 `logical_date`가 같은 실행 |
| `timeout` | 기다릴 수 있는 시간 | 7일 |
| `poke_interval` | 확인하는 간격 | 60초 |

`timeout`은 꼭 적는다. 기본값대로면 일주일을 기다린다. 예전 코드의 `poll_interval`은 더는 쓰지 않는 이름이라 `poke_interval`로 바꾼다.

### logical_date가 똑같은 실행만 본다

`load_rides`는 DAG 하나지만 실행은 날마다 생긴다. 3일 보고서가 기다려야 할 것은 3일 치를 적재한 실행이다. 4일 치가 먼저 성공했다고 통과하면 안 된다. 그래서 센서는 최근 실행을 고르지 않고 자기와 `logical_date`가 같은 실행만 본다. 지난달을 백필(지난 날짜를 다시 돌리는 일)할 때도 지난달의 실행을 찾아가는 것은 이 덕분이다.

대신 1초라도 어긋나면 다른 실행이다. 시작 시각이 달라도 어긋나고, 스케줄을 적는 방법이 달라도 어긋난다. 아래는 1월 4일에 시작하는 실행이 받는 값이다.

| 스케줄 | 맡은 구간 | `logical_date` |
| --- | --- | --- |
| `CronDataIntervalTimetable("@daily")` | 3일 0시부터 4일 0시 | 3일 0시 |
| `CronDataIntervalTimetable("0 6 * * *")` | 3일 6시부터 4일 6시 | 3일 6시 |
| `"@daily"` (Airflow 3의 기본값) | 길이가 0 | 4일 0시 |

`CronDataIntervalTimetable`은 맡은 구간의 시작을 적는 간격 방식이고, `"@daily"`라고만 적으면 도는 시각을 그대로 적는 시점 방식이다. 왜 이렇게 나뉘었는지는 [실행마다 맡은 구간](/posts/airflow-scheduling/#데이터-간격data-interval-실행마다-맡은-구간)과 [Airflow 3에서 @daily의 간격이 0으로 나올 때](/posts/airflow-scheduling/#airflow-3에서-daily의-간격이-0으로-나올-때)에 적었다.

```quiz 적재는 매일 0시, 보고서는 매일 6시에 시작한다. 센서에 날짜를 따로 맞추지 않으면
(x) 6시에는 적재가 끝나 있으니 바로 통과한다: 끝났는지가 아니라 어느 실행을 보는지가 문제다. 0시 실행은 찾는 대상이 아니다.
(x) 대상을 찾을 수 없다는 오류로 바로 실패한다: 없는 것과 아직 생기지 않은 것을 구별하지 못한다. 오류는 나지 않는다.
(o) timeout이 될 때까지 기다리다 실패한다: 6시에 해당하는 적재 실행은 없고, 앞으로도 생기지 않는다.
```

### execution_delta와 execution_date_fn으로 날짜 맞추기

어긋난 만큼은 직접 맞춰 준다. 방법은 둘이다.

- **`execution_delta`:** 내 `logical_date`에서 뺄 시간이다. 그만큼 기다리라는 뜻이 아니다. 얼마나 기다릴지는 `timeout`이 정한다.
- **`execution_date_fn`:** 찾을 시각을 돌려주는 함수다. 목록을 돌려주면 모두 통과해야 센서도 통과한다.

아래 보고서는 간격 방식이다. 적재 쪽을 바꿔 가며 3일 보고서가 3일 치를 보게 맞춰 보자. 동그라미가 그 실행의 `logical_date`다.

```widget match: 3일 보고서의 센서는 어느 실행을 볼까
적재는 매일 0시, 보고서는 매일 6시에 돈다면 execution_delta=timedelta(hours=6)를 적어야 3일 0시의 적재 실행을 찾는다. 적지 않으면 3일 6시의 실행을 찾는데, 그런 실행은 없어서 timeout까지 기다린다. 적재 DAG이 시점 방식이면 3일 치를 적재한 실행의 logical_date는 4일 0시다. 이때 3일 0시를 찾으면 2일 치를 적재한 실행을 보고 통과한다. 적재가 매시간 돌면 execution_date_fn으로 24개를 찾는다.
```

가장 조심할 것은 적재만 시점 방식일 때다. 두 DAG이 똑같이 자정에 도는데도 센서는 전날 적재를 보고 통과한다. 기다리다 실패하면 알아채기라도 하지만 이 경우는 성공으로 끝난다. 그래서 센서로 이은 DAG들은 스케줄을 적는 방법부터 같게 맞추는 편이 낫다.

날짜 없이 직접 실행했거나, Asset이 갱신되어 시작됐거나, 뒤에 나올 파티션 스케줄로 돈 실행에는 `logical_date`가 아예 없다. 이런 실행만 생기는 DAG은 센서로 기다릴 수 없다.

센서가 있는 DAG을 시험 삼아 날짜 없이 실행해도 통과하지 않는다. 찾을 날짜가 없으니 실행한 그 순간을 대신 찾기 때문이다. 시험할 때는 `logical_date`를 적어 실행한다.

### 무엇이 성공해야 통과하나: external_task_id와 failed_states

실행을 찾았으면 상태를 센다. 먼저 `failed_states`에 적은 상태가 하나라도 있는지 보고, 없으면 `allowed_states`인 것이 찾는 개수만큼 있는지 본다.

시간별 적재 24개를 기다리는 센서로 보자. 이 적재 DAG은 가져올 파일이 없으면 `load` 태스크를 건너뛴다(skip). 그 뒤에는 앞이 어떻게 끝났든 도는 정리 태스크(`trigger_rule="all_done"`)가 있다.

```widget poke: 센서가 한 번 확인할 때 세는 것
14시 적재를 건너뛴 날이다. 정리 태스크가 성공해서 DAG 실행은 성공이다. DAG 실행 전체를 보면 24개 모두 성공이라 센서가 통과하고 보고서에서 14시가 빠진다. load 태스크를 보면 23개만 성공이라 통과하지 않는다. failed_states를 적지 않으면 timeout까지 기다리다 실패하고, skipped를 적으면 보자마자 실패한다.
```

- **데이터를 만드는 태스크를 본다.** DAG 실행의 성패는 맨 끝 태스크가 정한다. 정리 태스크가 성공하면 `load`를 건너뛰었어도, 심지어 실패했어도 DAG 실행은 성공이다. 또 DAG 실행에는 건너뜀이라는 상태가 없어서, DAG 전체를 보는 센서의 `failed_states`에 `skipped`를 적으면 DAG을 읽을 때 오류가 난다.
- **`failed_states`는 얼마나 빨리 알고 싶은지로 정한다.** 적지 않으면 앞 DAG을 고쳐 다시 돌리는 동안 센서가 기다려 준다. 대신 그동안 아무 알림도 없다. 적으면 바로 실패해서 알 수 있지만, 앞을 고친 뒤 센서부터 그 아래 태스크까지 clear(기록을 지워 다시 돌리는 일)해야 한다.
- **바로 알고 싶다면 센서의 `retries`도 0으로 둔다.** `failed_states` 때문에 실패한 센서는 `retries`만큼 다시 시도하고, 다 쓴 뒤에야 실패로 끝난다. 그 사이에 앞이 고쳐지면 clear하지 않아도 통과한다. 반대로 `timeout`으로 실패한 센서는 `retries`가 있어도 다시 시도하지 않는다.

어느 쪽이든 실패가 곧 알림은 아니다. `on_failure_callback` 같은 알림은 따로 단다.

### 기다리는 동안 워커를 차지하지 않기: reschedule과 deferrable

센서도 태스크라서, 기본값인 `poke`로 기다리면 그 시간 내내 워커 한 자리를 쓴다. `mode="reschedule"`은 확인할 때만 자리를 쓰고 돌려준다. `deferrable=True`는 기다림을 triggerer에 맡긴다. triggerer는 수많은 기다림을 한꺼번에 지켜보는 별도의 프로세스다. 자리가 모두 센서로 차면 어떻게 되는지 보자.

```widget slots: 센서가 많아지면 워커에서 벌어지는 일
워커가 두 자리이고 센서 셋이 40분짜리 적재를 기다린다. poke로 기다리면 센서 둘이 자리를 모두 차지해 적재가 시작하지 못하고, 90분 timeout이 지나서야 풀린다. reschedule은 확인할 때만 자리를 쓰고 돌려준다. deferrable은 기다림을 triggerer라는 다른 프로세스에 맡긴다.
```

triggerer가 떠 있다면 `deferrable=True`를 쓴다. 없으면 `mode="reschedule"`이 차선이다. `poke`는 몇 분 안에 끝날 것을 기다릴 때만 쓴다.

## 3. 파이프라인에서 활용하는 모습

센서를 붙이는 자리는 대체로 다섯 가지 모양으로 모인다.

```widget cases: 센서가 들어가는 다섯 자리
여러 원천: 대여와 날씨처럼 원천이 여럿이면 센서를 하나씩 두고 모두 통과한 뒤 합친다. 다른 팀: 적재가 아니라 상대 팀의 검증 태스크를 기다린다. 시간별에서 하루로: 센서 하나가 실행 24개를 본다. 모델 학습: 앞에서는 다른 DAG을, 뒤에서는 Airflow 밖에서 도는 학습 작업을 기다린다. 감시: 중요한 DAG들이 정해진 시각까지 끝났는지 확인하고, 늦으면 알린다.
```

이 가운데 둘은 조금 더 들여다본다.

### 시간별 DAG을 하루에 한 번 기다리기

마지막 23시만 보면 안 된다. 23시가 성공했어도 14시는 실패했을 수 있다. `execution_date_fn`이 시각 24개를 돌려주게 한다.

```python
def hours_of_day(logical_date, **_):
    midnight = pendulum.instance(logical_date).in_timezone(SEOUL).start_of("day")
    return [midnight.add(hours=hour) for hour in range(24)]

wait_for_rides = ExternalTaskSensor(
    task_id="wait_for_rides",
    external_dag_id="load_rides",
    external_task_id="load",
    execution_date_fn=hours_of_day,
    failed_states=["failed", "skipped", "upstream_failed"],
    timeout=timedelta(hours=2),
    deferrable=True,
)
```

넘어오는 `logical_date`는 UTC라서 서울 시간으로 바꾼 뒤에 자정을 구했다. `pendulum.instance`는 날짜 없이 실행했을 때를 위한 것이다. 그때는 `in_timezone`이 없는 평범한 `datetime`이 넘어와 센서가 오류로 실패한다.

보고서와 적재가 모두 간격 방식일 때 맞는 코드다. 보고서가 0시에 돌든 6시에 돌든 그날의 24개를 찾는다. 시점 방식이 섞이면 이렇게 고친다.

- **적재가 `"0 * * * *"`이면:** 0시부터 1시까지의 기록을 적재한 실행의 `logical_date`가 1시다. 1시부터 이튿날 0시까지 24개를 돌려준다.
- **보고서가 `"@daily"`이면:** 3일 보고서의 `logical_date`가 4일 0시다. 자정을 구한 뒤 하루를 뺀다. 빼지 않으면 아직 돌지도 않은 4일의 24개를 기다린다.

### 적재가 아니라 검증을 기다리기

센서가 보는 것은 상태이지 데이터가 아니다. 적재가 0건을 넣고 성공해도, 절반만 넣고 성공해도 센서는 통과한다. 숫자가 중요하다면 앞 DAG에 검증 태스크를 두고 `external_task_id`에 그 이름을 적는다. 건수가 너무 적으면 검증이 실패하고, 센서도 통과하지 않는다.

다른 팀의 데이터를 읽을 때 특히 쓸모 있다. 적재 방법이 바뀌어도 검증 태스크의 이름만 그대로면 읽는 쪽은 고칠 것이 없다.

## 4. 더 알아 두면 좋은 것

### DAG 이름이 틀려도 오류가 나지 않는다

`external_dag_id`나 `external_task_id`에 없는 이름을 적어도 센서는 똑같이 기다리기만 한다. 앞 DAG의 태스크 이름을 바꿀 때 이렇게 되기 쉽다.

이것을 잡으라고 있는 `check_existence=True`는 **Airflow 3에서 아무 일도 하지 않는다.** 없는 DAG과 없는 태스크를 적고 켜 봤는데, 둘 다 `timeout`이 될 때까지 기다렸다. 프로바이더 코드에서도 확인하는 부분은 Airflow 2일 때만 부른다. 이름이 맞는지는 배포 전 테스트에서 DAG들을 읽어 확인하는 편이 확실하다.

### 앞 DAG을 clear해도 뒤 DAG은 다시 돌지 않는다

센서는 자기가 도는 동안만 확인하고, 한번 통과한 뒤의 일은 모른다. 앞 DAG을 고쳐 다시 돌렸다면 뒤 DAG도 직접 clear해야 한다.

```widget clear: 고친 값은 어디까지 갈까
원본을 고치고 적재를 clear하면 적재와 검증만 다시 돈다. 이미 통과한 센서와 보고서는 그대로다. 보고서까지 clear해야 고친 값이 들어가고, 그 뒤에 있는 메일 보내기도 다시 돌아 메일이 한 통 더 나간다.
```

이것을 자동으로 이어 주던 것이 `ExternalTaskMarker`다. 앞 DAG에 두고 Recursive를 골라 clear하면 뒤 DAG의 태스크까지 함께 지워진다. 그런데 **Airflow 3.4.1에서는 이어지지 않는다.** 마커를 아래쪽 태스크까지 포함해 clear해 봤지만 뒤 DAG은 그대로였다. 프로바이더 1.22.0의 변경 기록에는 이 기능을 Airflow 3.5부터 되살린다고 적혀 있다.

### 프로바이더 버전에 따라 다른 것

- **1.12.2보다 낮으면** `deferrable`일 때 `timeout`을 따르지 않는다. `execution_timeout`도 함께 적는다.
- **1.22.1에서는** `external_task_ids`에 태스크를 여럿 적고 `deferrable`로 기다리면, 그중 하나가 실패해도 `timeout`까지 기다렸다.
- **역시 1.22.1에서는** `.expand()`로 여러 개로 늘린 태스크를 기다리면, 모두 성공해도 통과하지 못하고 `timeout`까지 기다렸다.

뒤의 둘은 1.23.0으로 올리니 풀렸다. Airflow 2의 예전 버전에서는 `deferrable` 센서가 `timeout` 뒤에 다시 시도하기도 했다.

### DAG을 나눌지는 백필해 보고 정한다

센서를 붙이기 전에 물어볼 것이 있다. 두 DAG은 왜 나뉘어 있을까. 공식 문서도 의존하는 DAG이 둘이라면 먼저 하나로 합칠 수 있는지 보라고 권한다.

나는 **백필할 때 고통스러운가**를 기준으로 삼는다. 지난달을 다시 계산한다고 치고, 어떤 DAG을 어떤 순서로 돌려야 하는지 적어 본다.

- **합친다:** 늘 같은 날짜로, 늘 같은 순서로 모두 돌려야 한다. 나눠 두면 그 순서를 사람이 지켜야 한다.
- **나눈다:** 한쪽만 여러 날 치를 백필할 일이 자주 있다. 하루 치라면 한 DAG에서도 그 태스크만 clear하면 된다. 그 밖에 주기가 다르거나, 맡은 팀이 다르거나, 한 데이터를 여러 DAG이 읽을 때도 나눈다.

### Asset: DAG 이름 대신 데이터 이름에 기대기

센서를 쓰려면 앞 DAG의 이름, 태스크 이름, 스케줄을 알아야 한다. 정작 알고 싶은 것은 대여 기록이 준비됐는지다. Asset은 그 데이터에 이름을 붙이고, 갱신되면 읽는 DAG을 시작시킨다. 기다리는 태스크도, 맞출 시각도 없다.

```python
rides = Asset("rides")
weather = Asset("weather")

# 적재하는 쪽: 이 태스크가 성공하면 rides가 갱신된 것으로 기록된다
@task(outlets=[rides])
def load(): ...

# 읽는 쪽: 둘 다 갱신되면 시작한다
with DAG(dag_id="weather_report", schedule=[rides, weather]):
    ...
```

대부분은 이쪽이 편하다. 다만 이 코드에는 날짜가 없다. 둘이 갱신됐는지만 볼 뿐, **같은 날의 것인지는 보지 않는다.** 그사이 한쪽이 여러 번 갱신됐어도 한 번에 묶어 실행 하나로 처리한다.

같은 날끼리 맞추려면 갱신에 날짜를 붙여야 한다. 이렇게 데이터를 나누는 단위가 파티션이다.

```widget events: 갱신이 뒤섞여 올 때, Asset과 파티션
대여 기록 4일 치가 갱신되고, 이어서 고친 날씨 3일 치가 올라온다. Asset만 보면 둘 다 갱신됐으니 4일 대여 기록과 3일 날씨로 실행이 시작된다. 파티션까지 보면 같은 날짜가 모일 때까지 시작하지 않는다.
```

### 파티션: 시간별 24개를 하루로 모으기

Airflow 3.2부터는 갱신에 파티션 키를 붙일 수 있고, 3.3부터는 `RollupMapper`로 여러 조각이 모일 때까지 기다릴 수 있다. 기본값은 모두 모일 때까지다. 앞에서 `execution_date_fn`으로 하던 일이 스케줄로 옮겨 간다.

```python
from airflow.sdk import (
    DAG, Asset, CronPartitionTimetable, DayWindow,
    PartitionedAssetTimetable, RollupMapper, StartOfDayMapper, task,
)

rides = Asset("rides")

with DAG(
    dag_id="load_rides",
    # 1시에 도는 실행은 0시부터 1시까지를 맡으므로, 키를 한 칸 앞으로 당긴다
    schedule=CronPartitionTimetable("0 * * * *", timezone="Asia/Seoul", run_offset=-1),
):
    @task(outlets=[rides])
    def load(): ...

    load()

with DAG(
    dag_id="daily_report",
    schedule=PartitionedAssetTimetable(
        assets=rides,
        default_partition_mapper=RollupMapper(
            upstream_mapper=StartOfDayMapper(timezone="Asia/Seoul"),
            window=DayWindow(),
        ),
    ),
    catchup=False,
):
    @task
    def report(dag_run=None):
        print(dag_run.partition_key)  # 2026-01-03

    report()
```

24개 가운데 하나를 빼고 보냈더니 보고서는 시작하지 않았다. 이미 보낸 시각을 한 번 더 보내 개수를 24로 맞춰도 마찬가지였고, 빠진 시각이 오자 시작했다.

옮기기 전에 알아 둘 것이 셋 있다.

- **적재 DAG의 스케줄을 바꾸면 그것을 기다리던 쪽이 멈춘다.** 파티션 스케줄로 돈 실행에는 `logical_date`가 없어서 기존 센서는 `timeout`까지 기다린다. 키가 붙은 갱신은 앞 절의 `schedule=[rides, weather]` 같은 보통 DAG을 시작시키지도 않는다. 둘 다 실행해 확인했다. 읽는 DAG까지 함께 옮겨야 한다.
- **실패를 알려 주지 않는다.** 14시가 끝내 오지 않으면 보고서 실행은 생기지도 않는다. 실패한 태스크가 없으니 알림도 없다. 3.4.1에 생긴 `pending_partitioned_dag_run_timeout`을 켜면 오래 기다리는 실행을 화면에 경고로 띄우지만, 알림을 보내지는 않는다.
- **한 시간만 다시 적재하면 하루는 다시 돌지 않는다.** 보고서가 나온 뒤 한 시각을 다시 보내 봤지만 실행이 새로 생기지 않았다. 24개를 모두 다시 보내야 새로 생긴다. 하나만 고쳤다면 센서와 마찬가지로 직접 clear한다.

서머타임이 있는 시간대라면 하루가 23시간인 날에 24개가 모이지 않을 수 있으니 따로 확인한다.

### Dagster에서는: 기다리는 대신 파티션끼리 잇기

같은 일을 Dagster로 적으면 이렇게 된다. 1.13에서 확인했다.

```python
import dagster as dg

hourly = dg.HourlyPartitionsDefinition("2026-01-01-00:00", timezone="Asia/Seoul")
daily = dg.DailyPartitionsDefinition("2026-01-01", timezone="Asia/Seoul")

@dg.asset(partitions_def=hourly)
def rides(): ...

@dg.asset(
    partitions_def=daily,
    deps=[rides],
    automation_condition=dg.AutomationCondition.eager(),
)
def daily_report(): ...
```

시각을 맞추는 함수가 없다. 시간대가 같은 파티션끼리는 겹치는 구간으로 저절로 이어져서, 하루짜리 `daily_report`는 그날의 `rides` 24개에 기댄다. 하나라도 없으면 시작하지 않고, 마저 채워지면 시작한다.

저절로 도는 것은 아니다. 조건을 확인하는 자동화 센서(`default_automation_condition_sensor`)가 꺼진 채로 만들어지므로 Dagster 화면에서 켜야 한다. `rides`를 매시간 채우는 스케줄도 따로 있어야 한다.

Airflow와 달랐던 것은 그다음이다. 보고서를 만든 뒤 한 시각을 다시 채우니 Dagster는 그날 보고서를 **다시 만들려고 했다.** 다만 `eager()`는 가장 최근 날짜만 챙긴다. 빠진 한 시각이 하루 넘게 늦게 오면 24개가 모두 모여도 그날 보고서는 만들어지지 않는다. 지난 날짜는 직접 백필하거나 조건에서 그 제한을 뺀다.

도구를 바꿔도 남는 일이 있다. 데이터가 맞는지 검증하는 일, 그리고 이미 내보낸 보고서를 다시 만들어도 되는지 정하는 일이다. 센서가 번거롭다는 이유라면, 옮기기 전에 지금 쓰는 Airflow의 파티션으로 풀리는지부터 본다. 그때 앞에서 적은 세 가지도 함께 따진다.

### 센서 말고 다른 방법 고르기

| 상황 | 쓸 것 |
| --- | --- |
| DAG을 나눌 이유가 없다 | 한 DAG에서 `>>` |
| 정해진 시각에 돌면서, 앞 DAG의 특정 날짜 실행을 확인한다 | `ExternalTaskSensor` |
| 앞 DAG이 뒤 DAG을 골라 시작시킨다 | `TriggerDagRunOperator` |
| 데이터가 갱신되면 돌고, 날짜는 상관없다 | Asset |
| 데이터가 갱신되면 돌되, 같은 날짜끼리 맞아야 한다 | 파티션을 붙인 Asset |
| 누가 만들었든 데이터가 있기만 하면 된다 | `SqlSensor`, `S3KeySensor` |

`TriggerDagRunOperator`는 방향이 반대다. 앞 DAG이 뒤 DAG의 이름을 안다. 읽는 DAG이 스무 개면 앞 DAG에 스무 개를 적어야 하므로, 한 데이터를 여럿이 읽는다면 센서나 Asset이 낫다.

## 증상으로 찾아보기

| 지금 겪는 일 | 볼 것 |
| --- | --- |
| [센서가 끝나지 않는다](#execution_delta와-execution_date_fn으로-날짜-맞추기) | 찾는 `logical_date`에 실행이 있는지 본다. 없어도 오류는 나지 않는다. |
| [이름은 맞게 적은 것 같은데 기다리기만 한다](#dag-이름이-틀려도-오류가-나지-않는다) | `external_dag_id`와 `external_task_id`를 다시 본다. 틀려도 알려 주지 않는다. |
| [통과했는데 하루 전 데이터다](#execution_delta와-execution_date_fn으로-날짜-맞추기) | 두 DAG의 스케줄을 적는 방법이 같은지 본다. |
| [통과했는데 앞 태스크는 건너뛰었거나 실패했다](#무엇이-성공해야-통과하나-external_task_id와-failed_states) | DAG 전체가 아니라 데이터를 만드는 태스크를 본다. |
| [앞이 성공했는데 데이터가 비어 있다](#적재가-아니라-검증을-기다리기) | 건수를 확인하는 검증 태스크를 기다린다. |
| [앞이 실패했는데 알림이 없다](#무엇이-성공해야-통과하나-external_task_id와-failed_states) | `failed_states`와 `timeout`을 적고, 실패했을 때의 알림을 단다. |
| [센서가 늘자 다른 태스크가 시작하지 않는다](#기다리는-동안-워커를-차지하지-않기-reschedule과-deferrable) | `deferrable=True`를 적는다. |
| [앞 DAG을 고쳤는데 보고서는 그대로다](#앞-dag을-clear해도-뒤-dag은-다시-돌지-않는다) | 뒤 DAG도 직접 clear한다. |

## 참고 자료

Airflow의 동작은 standard 프로바이더의 [Cross-Dag Dependencies](https://airflow.apache.org/docs/apache-airflow-providers-standard/stable/sensors/external_task_sensor.html)와 [변경 기록](https://airflow.apache.org/docs/apache-airflow-providers-standard/stable/changelog.html), 공식 문서의 [Sensors](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/sensors.html), [Asset Definitions](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/assets.html)를 참고했다.

Dagster는 [파티션끼리 잇는 규칙](https://docs.dagster.io/guides/build/partitions-and-backfills/defining-dependencies-between-partitioned-assets)과 [자동 실행 조건](https://docs.dagster.io/guides/automate/declarative-automation/automation-condition-reference)을 참고했다.
