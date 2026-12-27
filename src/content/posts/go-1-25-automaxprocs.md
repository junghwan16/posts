---
title: 'Go 1.25부터 automaxprocs가 필요 없어진 이유'
pubDate: 2026-11-08
description: '컨테이너 환경에서 automaxprocs가 필요했던 배경과, Go 1.25의 Container-aware GOMAXPROCS가 무엇을 바꿨는지 정리한다.'
---

예전에 Go에서 `automaxprocs`를 왜 쓰는지 정리해 보려다가, 우선순위에 밀려 그냥 넘긴 적이 있다.

그런데 Go 1.25부터 [Container-aware GOMAXPROCS](https://go.dev/blog/container-aware-gomaxprocs)가 들어왔다. 마침 기존 프로젝트의 의존성도 정리할 겸, `automaxprocs`가 왜 필요했고 Go 1.25에서 무엇이 바뀌었는지 적어 둔다.

## 한눈에 보기: automaxprocs와 Go 1.25

Go 1.25 이상이라면 대부분은 `automaxprocs`를 빼도 된다. 빼기 전에 [확인할 것 세 가지](#automaxprocs를-빼기-전에-확인할-것)는 따로 적었다.

| | `automaxprocs` | Go 1.25 |
| --- | --- | --- |
| CPU quota를 정수로 바꾸는 법 | 내림 | 올림, 최소 2 |
| CPU Limit이 1.5일 때 | 1 | 2 |
| 값을 정하는 때 | 시작할 때 한 번 | 실행 중에 Limit이 바뀌면 다시 |

둘 다 컨테이너인지가 아니라 cgroup CPU quota가 걸려 있는지를 본다. CPU Limit이 없으면 quota를 기준으로 조정하지 않는다.

## GOMAXPROCS란

Go의 Goroutine은 OS 스레드와는 별개로, Go 런타임이 직접 관리하는 가벼운 실행 단위다.

`GOMAXPROCS`는 공식 문서의 표현으로는 Go 런타임이 쓸 수 있는 *available parallelism*이다. 쉽게 말하면 **동시에 Go 코드를 실행할 수 있는 OS 스레드의 최대 개수**다. 예를 들어 `GOMAXPROCS=2`라면, 실행 가능한 Goroutine이 100개여도 동시에 Go 코드를 돌리는 스레드는 최대 2개다.

```bars GOMAXPROCS=2, 실행할 Goroutine은 100개
길이: 12
스레드 1: 0-3 G1, 3-5 G3, 5-9 G5, 9-12 G8
스레드 2: 0-2 G2, 2-6 G4, 6-8 G6, 8-12 G7
대기: 나머지 98개
> Go 스케줄러가 기다리던 Goroutine을 차례로 스레드에 올린다. 어느 순간을 잘라 봐도 돌고 있는 것은 둘뿐이다.
```

조금 더 정확히 말하면, G-M-P 모델에서 P(Processor)의 개수를 정하는 값이다.

Go 1.5부터 1.24까지 `GOMAXPROCS`의 기본값은 시스템의 논리 CPU 개수였다. 하이퍼스레딩을 지원하는 4코어 서버라면 8이 된다. 일반 서버에서는 합리적인 기본값이지만, 컨테이너 안에서는 이게 문제가 된다.

## 컨테이너에서 생기는 문제: CPU Limit과 CPU Throttling

Kubernetes에서 컨테이너에 CPU Limit을 거는 설정을 한번 보자.

```yaml
resources:
  limits:
    cpu: "2"
```

CPU Limit은 쓸 수 있는 CPU 코어 개수를 고정하는 설정이 아니다. **일정 시간 동안 쓸 수 있는 CPU 실행 시간의 총량**을 Linux cgroup으로 묶어 두는 것이다.

Linux CFS 대역폭 제어는 보통 100ms 주기로 돈다. CPU Limit이 2라면 100ms마다 총 200ms만큼 CPU 시간을 쓸 수 있다는 뜻이다. 그래서 CPU 2개를 100ms 동안 써도 되고, CPU 8개를 25ms 동안 몰아서 써도 된다. 둘 다 합치면 200ms다.

```bars 25ms짜리 여덟 칸을 쓰는 두 방법
길이: 100ms
칸: 25
눈금: 0, 25, 50, 75, 100

# 방법 A: CPU 2개를 100ms 동안
CPU 1: 0-100
CPU 2: 0-100
> 2개 × 100ms = 200ms

# 방법 B: CPU 8개를 25ms 동안
CPU 1: 0-25
CPU 2: 0-25
CPU 3: 0-25
CPU 4: 0-25
CPU 5: 0-25
CPU 6: 0-25
CPU 7: 0-25
CPU 8: 0-25
> 8개 × 25ms = 200ms
```

문제는 Go 1.25 이전의 런타임이 cgroup의 CPU quota를 보지 않았다는 데 있다. 호스트의 논리 CPU 개수로 `GOMAXPROCS`를 잡았기 때문에, 32 vCPU 노드에 CPU Limit 2짜리 컨테이너를 띄워도 `GOMAXPROCS`는 32가 된다.

```bars Go 1.24까지는 노드의 CPU를 따라간다
길이: 32
칸: 1
노드의 CPU: 0-32 = 32
CPU Limit: 0-2 = 2
GOMAXPROCS: 0-32 = 32
```

허용된 양보다 훨씬 많은 스레드가 동시에 돌면, 100ms 주기의 quota를 금방 다 써 버린다. 그러면 남은 시간 동안 Linux가 실행을 막아 버리는데, 이것이 **CPU Throttling**이다.

### CPU Throttling이 Tail Latency를 망가뜨리는 이유

CPU Limit이 2이고 `GOMAXPROCS=8`이면, 이론상 앞의 방법 B처럼 25ms 만에 200ms치 quota를 모두 써 버린다. 스레드가 쉬지 않고 바쁘다면, 요청이 언제 도착하느냐에 따라 이렇게 갈린다.

```timeline 요청이 도착하는 순간을 옮겨 보기
길이: 200ms
손잡이: 도착한 순간, 40

# GOMAXPROCS=8
0-25 실행
25-100 멈춤
100-125 실행
125-200 멈춤
> 0-25 실행 중: 스레드 8개가 한꺼번에 돌며 quota를 빠르게 쓴다.
> 25-100 멈춤: quota를 다 썼다. 100ms에 다음 주기가 올 때까지 기다린다.
> 100-125 실행 중: 새 주기가 시작되어 quota가 다시 채워졌다.
> 125-200 멈춤: 또 다 썼다. 200ms까지 기다린다.

# GOMAXPROCS=2
0-100 실행
100-200 실행
> 0-200 실행 중: 스레드 2개는 주기 내내 돌아도 quota를 넘지 않는다. 차례를 기다릴 수는 있어도 전체가 멈추지는 않는다.
```

보통 CPU가 포화되면 OS 스케줄러가 실행 시간을 나눠 준다. 하지만 quota를 다 쓰면 얘기가 다르다. 물리 CPU가 놀고 있어도, 다음 주기가 올 때까지 cgroup 전체가 멈춘다.

HTTP 요청 100개 중 대부분이 10ms 만에 끝난다고 해 보자. 그중 몇 개가 Throttling 구간을 만나 80ms 넘게 걸리면, 평균은 비슷해 보여도 p99와 p99.9는 크게 튄다.

애플리케이션 자체의 병렬성이 낮아도 안심할 수는 없다. GC 같은 런타임 작업 때문에 순간적으로 CPU 사용량이 튀면서 Throttling에 걸릴 수 있다.

## uber-go/automaxprocs는 어떻게 동작하나

이 문제를 풀려고 널리 쓰인 라이브러리가 [uber-go/automaxprocs](https://github.com/uber-go/automaxprocs)다. 코드가 짧아서 한 번쯤 읽어 볼 만하다.

보통 `main.go`에 blank import로 넣어 둔다.

```go
import _ "go.uber.org/automaxprocs"

func main() {
    // Your application logic here.
}
```

그러면 `init()`에서 `maxprocs.Set()`이 실행된다. 먼저 `GOMAXPROCS` 환경변수가 이미 지정되어 있는지 확인하고, 그다음 Linux cgroup v1이나 v2에서 CPU quota를 읽는다. 읽은 quota는 기본적으로 내림(Floor)해서 정수로 바꾸고, 필요하면 `runtime.GOMAXPROCS(n)`을 호출한다.

읽는 파일은 cgroup 버전마다 다르다. v1에서는 `cpu.cfs_quota_us`와 `cpu.cfs_period_us`를, v2에서는 `cpu.max`를 읽는다.

예를 들어 cgroup v2에서 `cat /sys/fs/cgroup/cpu.max`의 결과가 `200000 100000`이라면, 100ms마다 200ms를 쓸 수 있다는 뜻이니 CPU Limit 2다. `max 100000`이라면 제한이 없다는 뜻이다.

Uber가 내부 로드 밸런서에 CPU quota 2를 걸고 측정한 벤치마크를 보면 효과가 분명하다. `GOMAXPROCS`를 2보다 높일수록 P50은 대체로 줄었지만, P99.9는 늘고 처리량은 떨어졌다.

| GOMAXPROCS | 초당 처리 | P50 | P99.9 |
| :-- | --: | --: | --: |
| 1 | 28,893건 | 1.46ms | 19.70ms |
| **2 (quota)** | **44,715건** | **0.84ms** | **26.38ms** |
| 3 | 44,213건 | 0.66ms | 30.07ms |
| 4 | 41,071건 | 0.57ms | 42.94ms |
| 8 | 33,112건 | 0.43ms | 64.32ms |
| 24 (기본값) | 22,191건 | 0.45ms | 76.19ms |

quota에 맞춰 2로 두었을 때는 기본값인 24보다 처리량이 약 2배 높고, P99.9는 약 65% 낮았다. 1로 낮추면 P99.9는 더 줄지만 처리량도 함께 떨어진다.

`GOMAXPROCS`가 CPU quota를 넘었을 때 `cpu.stat`에는 `nr_periods=42227334`, `nr_throttled=131923`, `throttled_time=88613212216618`이 기록됐다. `GOMAXPROCS`를 quota에 맞추자 스로틀링은 사라졌다. 자세한 수치는 [uber-go/automaxprocs 성능 측정](https://github.com/uber-go/automaxprocs#performance)에서 볼 수 있다.

참고로 컨테이너가 아닌 일반 EC2에서는 따로 걸린 CPU quota가 없으니 `automaxprocs`가 `GOMAXPROCS`를 바꾸지 않는다. 반대로 컨테이너가 아니어도 systemd 같은 걸로 cgroup CPU quota를 걸어 두었다면 그 값이 반영된다. 기준은 컨테이너냐 아니냐가 아니라, cgroup CPU quota가 걸려 있느냐다.

## Go 1.25의 Container-aware GOMAXPROCS

Go 1.25부터는 세 값 가운데 가장 작은 값을 `GOMAXPROCS`의 기본값으로 쓴다. 시스템의 논리 CPU 개수, CPU affinity로 허용된 CPU 개수, 그리고 cgroup CPU quota다. quota는 올림 처리하고, 최소값은 2다.

예를 들어 논리 CPU가 32개인 노드에서 CPU Limit이 2라면 `GOMAXPROCS`는 2가 된다. Limit이 2.5라면 올림해서 3이 되고, 0.5라면 최소값인 2가 된다. 논리 CPU가 8개이고 Limit이 없다면 그대로 8이다.

### automaxprocs와 다른 점

`automaxprocs`와는 두 가지가 다르다. 하나는 반올림 방식이다. `automaxprocs`는 내림(Floor)하고, Go 1.25는 올림(Ceiling)하면서 최소 2를 보장한다. 그래서 CPU Limit이 1.5라면 `automaxprocs`는 1을, Go 1.25는 2를 고른다.

다른 하나는 값을 언제 정하느냐다. `automaxprocs`는 프로그램이 시작될 때 한 번만 설정한다. Go 1.25는 실행 중에 CPU Limit이 바뀌면 주기적으로 이를 감지해 `GOMAXPROCS`를 다시 맞춘다.

### 도입까지 오래 걸린 이유

이 문제는 2019년 [Go Issue #33803](https://github.com/golang/go/issues/33803)에서 처음 제기됐다. 그리고 2025년 [Issue #73193](https://github.com/golang/go/issues/73193)을 거쳐 Go 1.25에 들어왔다.

이렇게 오래 걸린 이유 중 하나는 `GOMAXPROCS`와 CPU Limit이 서로 다른 개념이기 때문이다. 앞의 것은 병렬성을 제한하고, 뒤의 것은 처리량을 제한한다.

CPU Limit이 2여도, 아주 잠깐만 CPU를 쓰고 끝나는 워크로드라면 `GOMAXPROCS=8`일 때 오히려 더 빨리 끝날 수 있다. 모든 워크로드에 quota를 그대로 맞추는 게 늘 최선은 아니어서, 호환성과 트레이드오프를 따져 볼 시간이 필요했다.

## automaxprocs를 빼기 전에 확인할 것

Go 1.25 이상이라면 대부분은 `automaxprocs` 의존성을 빼도 된다. 다만 빼기 전에 세 가지는 확인해 두자.

1. `go.mod`에 적힌 Go 버전이 1.25 이상인지 본다. 그보다 낮으면 하위 호환성 때문에 새 동작이 꺼질 수 있다.
2. `GOMAXPROCS` 환경변수나 `runtime.GOMAXPROCS()`로 값을 직접 고정해 두고 있지 않은지 본다.
3. 기존 `automaxprocs`의 내림 방식에 기대고 있던 워크로드는 아닌지 확인한다.

빼고 난 뒤에는 실제 `GOMAXPROCS` 값과 함께 CPU Throttling, 처리량, p99 지표를 같이 지켜보는 편이 안전하다.

이왕 점검하는 김에 CPU Limit 설정 자체도 함께 들여다볼 만하다. CPU Limit이 없는 컨테이너라면 Go 1.25로 올려도 cgroup quota를 기준으로 조정되지 않는다. 그렇다고 무조건 CPU Limit을 거는 게 답도 아니다. 지금의 CPU 사용량과 Throttling, Tail Latency를 보고 판단해야 한다.

## 운영 중인 Go 서비스 점검 프롬프트

코드베이스와 인프라 설정을 에이전트에게 먼저 조사시켜 보고 싶을 때 쓰는 프롬프트다.

```text
현재 프로젝트의 Go 서비스들을 조사하고,
Go 1.25의 Container-aware GOMAXPROCS 도입에 따른 영향과 개선 필요성을 분석해 줘.

확인할 항목:
1. Go 버전: go.mod, Dockerfile, CI/CD의 Go 버전
2. GOMAXPROCS 설정: automaxprocs 의존성, 환경변수 또는 런타임 호출 여부, 1.25 업그레이드 시 동작 변화
3. Kubernetes 리소스 설정: 서비스별 CPU requests/limits, CPU Limit이 없는 서비스, Limit과 GOMAXPROCS 불일치 가능성
4. 운영 영향: CPU Throttling, CPU 사용량, p95/p99 응답 시간, Limit 추가/조정 필요 여부

결과는 아래 열의 표로 정리해 줘:
서비스 | Go 버전 | automaxprocs | CPU Request/Limit | 예상 GOMAXPROCS | 위험 요소 | 권장 조치

주의사항:
- CPU Limit이 없다는 이유만으로 추가를 권장하지 마.
- CPU Limit 추가로 발생할 수 있는 Throttling도 고려해.
- 확인한 설정과 추정한 내용은 구분하고 근거를 제시해.
- 운영 지표에 접근할 수 없다면 확인이 필요하다고 표시해.
- 실제 설정이나 코드는 변경하지 말고 분석만 수행해.
- 조치가 필요한 서비스부터 우선순위를 매겨 줘.
```

## 참고 자료

이 글은 Go 블로그의 [Container-aware GOMAXPROCS](https://go.dev/blog/container-aware-gomaxprocs)와 [uber-go/automaxprocs](https://github.com/uber-go/automaxprocs) 저장소, 그리고 Go 이슈 [#33803 Make GOMAXPROCS CFS-aware](https://github.com/golang/go/issues/33803)와 [#73193 CPU limit-aware GOMAXPROCS default](https://github.com/golang/go/issues/73193)를 참고했다.
