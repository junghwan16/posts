---
title: 'Go 1.25부터 automaxprocs가 필요 없어진 이유'
pubDate: 2026-11-08
description: '컨테이너 환경에서 automaxprocs가 필요했던 배경과, Go 1.25의 Container-aware GOMAXPROCS가 무엇을 바꿨는지 정리한다.'
mediumUrl: 'https://medium.com/@chotnt741/go-1-25%EB%B6%80%ED%84%B0-automaxprocs%EA%B0%80-%ED%95%84%EC%9A%94-%EC%97%86%EC%96%B4%EC%A7%84-%EC%9D%B4%EC%9C%A0-efa1db0b7578'
---

예전에 Go에서 `automaxprocs`를 쓰는 이유를 정리하려다 우선순위가 낮아 넘긴 적이 있다. 그런데 Go 1.25부터 [Container-aware GOMAXPROCS](https://go.dev/blog/container-aware-gomaxprocs)가 도입되었다. 기존 프로젝트 의존성을 정리할 겸, `automaxprocs`가 왜 필요했고 Go 1.25에서 무엇이 바뀌었는지 정리해 둔다.

## 1. GOMAXPROCS란

Go에서 Goroutine은 OS 스레드와 별개로 Go 런타임이 관리하는 경량 실행 단위다. `GOMAXPROCS`는 공식 문서상 Go 런타임이 사용할 수 있는 *available parallelism*, 쉽게 말해 **동시에 Go 코드를 실행할 수 있는 OS 스레드의 최대 개수**를 뜻한다.

예를 들어 `GOMAXPROCS=2`라면 실행 가능한 Goroutine이 100개여도 동시에 Go 코드를 실행하는 스레드는 최대 2개다.

```text
Goroutine (100개)
       │
       ▼
  Go Scheduler
       │
       ├── OS Thread 1 ── CPU 1
       └── OS Thread 2 ── CPU 2

       GOMAXPROCS = 2
```

정확히는 G-M-P 모델에서 P(Processor)의 개수를 정하는 값이다.

Go 1.5부터 1.24까지 `GOMAXPROCS`의 기본값은 시스템의 논리 CPU 개수였다. 하이퍼스레딩을 지원하는 4코어 서버라면 8이 된다. 일반 서버에서는 합리적인 기본값이지만, 컨테이너 환경에서는 문제가 생긴다.

## 2. 컨테이너 환경에서 생기는 문제

Kubernetes에서 컨테이너에 CPU Limit을 거는 설정을 보자.

```yaml
resources:
  limits:
    cpu: "2"
```

CPU Limit은 사용할 CPU 코어 개수를 고정하는 게 아니라, **일정 시간 동안 쓸 수 있는 CPU 실행 시간의 총량**을 Linux cgroup으로 제한한다. Linux CFS 대역폭 제어는 보통 100ms 주기를 쓴다. CPU Limit이 2라면 100ms마다 총 200ms의 CPU 시간을 쓸 수 있다.

따라서 아래 두 가지 실행 방식이 모두 가능하다.

```text
방법 A: CPU 2개를 100ms 동안 사용
CPU 1: ████████████████████ 100ms
CPU 2: ████████████████████ 100ms
총 CPU 실행 시간 = 200ms

방법 B: CPU 8개를 25ms 동안 사용
CPU 1~8: █████ 각 25ms
총 CPU 실행 시간 = 200ms
```

문제는 Go 1.25 이전 런타임이 cgroup CPU quota를 보지 않고 호스트의 논리 CPU 개수로 `GOMAXPROCS`를 잡았다는 점이다. 32 vCPU 노드에 CPU Limit 2짜리 컨테이너를 띄워도 `GOMAXPROCS`가 32로 설정된다.

```text
Kubernetes Node (32 vCPU)
└── Container (CPU Limit = 2)
    └── Go Application
        └── GOMAXPROCS = 32
```

허용된 양보다 훨씬 많은 스레드가 동시에 돌면 100ms 주기의 quota를 금방 다 써버리고, 남은 시간 동안 Linux가 실행을 막는 **CPU Throttling**이 걸린다.

### CPU Throttling이 Tail Latency를 악화시키는 이유

CPU Limit이 2이고 `GOMAXPROCS=8`이면 이론상 25ms 만에 200ms치 quota를 소진한다.

```text
CPU Limit = 2, GOMAXPROCS = 8

시간(ms)
0         25         50         75        100
|---------|----------|----------|----------|
CPU 실행:   ██████████
Throttling:          ███████████████████████
          CPU quota 소진 → 다음 주기까지 실행 제한
```

일반적인 CPU 포화 상황에서는 OS 스케줄러가 실행 시간을 나눠 주지만, quota를 소진하면 물리 CPU에 여유가 있어도 다음 주기가 올 때까지 cgroup 전체가 멈춘다.

HTTP 요청 100개 중 대부분은 10ms에 끝나더라도, Throttling 구간에 걸린 일부 요청이 80ms 이상 대기하면 평균은 비슷해도 p99, p99.9가 크게 튄다. 애플리케이션 병렬성이 낮아도 GC 같은 런타임 작업으로 순간 CPU 사용량이 튀면서 Throttling에 걸릴 수 있다.

## 3. `uber-go/automaxprocs`의 동작 방식

이 문제를 해결하려고 널리 쓰인 라이브러리가 [uber-go/automaxprocs](https://github.com/uber-go/automaxprocs)다. 코드가 짧아 한 번쯤 읽어 볼 만하다.

보통 `main.go`에 blank import로 추가한다.

```go
import _ "go.uber.org/automaxprocs"

func main() {
    // Your application logic here.
}
```

`init()`에서 `maxprocs.Set()`이 실행되며 대략 다음 순서로 동작한다.

1. `GOMAXPROCS` 환경변수가 이미 지정되어 있는지 확인한다.
2. Linux cgroup v1 또는 v2에서 CPU quota를 읽는다.
3. quota를 정수로 변환한다(기본 내림, Floor).
4. 필요하면 `runtime.GOMAXPROCS(n)`을 호출한다.

cgroup 버전에 따라 읽는 파일이 다르다.

| cgroup 버전 | CPU quota 설정 |
| --- | --- |
| v1 | `cpu.cfs_quota_us`, `cpu.cfs_period_us` |
| v2 | `cpu.max` |

cgroup v2에서 `cat /sys/fs/cgroup/cpu.max` 결과가 `200000 100000`이면 100ms당 200ms, 즉 CPU Limit 2다. `max 100000`이면 제한이 없다는 뜻이다.

Uber가 내부 로드 밸런서에 CPU quota 2를 적용해 측정한 벤치마크다. `GOMAXPROCS`를 2보다 높이면 P50은 대체로 줄고, P99.9는 늘며, 처리량은 떨어졌다. quota에 맞춘 `GOMAXPROCS=2`는 기본값 24 대비 처리량이 약 2배였고 P99.9는 약 65% 낮았다.

| GOMAXPROCS | RPS | P50 (ms) | P99.9 (ms) |
| --- | ---: | ---: | ---: |
| 1 | 28,893.18 | 1.46 | 19.70 |
| 2 (quota와 동일) | 44,715.07 | 0.84 | 26.38 |
| 3 | 44,212.93 | 0.66 | 30.07 |
| 4 | 41,071.15 | 0.57 | 42.94 |
| 8 | 33,111.69 | 0.43 | 64.32 |
| 기본값 (24) | 22,191.40 | 0.45 | 76.19 |

`GOMAXPROCS`가 CPU quota를 넘겼을 때는 `cpu.stat`에 `nr_periods=42227334`, `nr_throttled=131923`, `throttled_time=88613212216618`이 기록됐다. `GOMAXPROCS`를 quota에 맞추자 스로틀링이 사라졌다. [uber-go/automaxprocs 성능 측정](https://github.com/uber-go/automaxprocs#performance)

참고로 컨테이너가 아닌 일반 EC2에서는 별도 CPU quota가 없으므로 `automaxprocs`가 `GOMAXPROCS`를 바꾸지 않는다. 반대로 컨테이너가 아니어도 systemd 등으로 cgroup CPU quota를 걸어 두었다면 반영된다. 기준은 컨테이너 여부가 아니라 cgroup CPU quota 설정 여부다.

## 4. Go 1.25에서 달라진 점

이 문제는 2019년 [Go Issue #33803](https://github.com/golang/go/issues/33803)에서 처음 제기되었고, 2025년 [Issue #73193](https://github.com/golang/go/issues/73193)을 거쳐 Go 1.25에 반영되었다.

도입까지 오래 걸린 이유 중 하나는 `GOMAXPROCS`(병렬성 제한)와 CPU Limit(처리량 제한)이 다른 개념이기 때문이다. CPU Limit이 2라도 아주 짧은 순간만 CPU를 쓰고 끝나는 워크로드는 `GOMAXPROCS=8`일 때 오히려 더 빨리 끝날 수 있다. 모든 워크로드에 quota를 그대로 맞추는 게 항상 최선은 아니어서 호환성과 트레이드오프 검토가 필요했다.

Go 1.25부터는 다음 세 값 중 가장 작은 값을 `GOMAXPROCS` 기본값으로 쓴다.

1. 시스템의 논리 CPU 개수
2. CPU affinity로 허용된 CPU 개수
3. cgroup CPU quota (올림 처리, 최소값은 2)

| 논리 CPU | CPU Limit | GOMAXPROCS |
| --- | --- | --- |
| 32 | 2 | 2 |
| 32 | 2.5 | 3 |
| 32 | 0.5 | 2 |
| 8 | 제한 없음 | 8 |

`automaxprocs`와 두 가지 차이가 있다.

- **반올림 정책**: `automaxprocs`는 내림(Floor), Go 1.25는 올림(Ceiling, 최소 2)이다. CPU Limit이 1.5라면 `automaxprocs`는 1, Go 1.25는 2가 된다.
- **동적 갱신**: `automaxprocs`는 시작 시점에 한 번만 설정하지만, Go 1.25는 실행 중 CPU Limit이 바뀌면 주기적으로 감지해 `GOMAXPROCS`를 조정한다.

### `automaxprocs`를 제거하기 전에 확인할 것

Go 1.25 이상이라면 대부분 `automaxprocs` 의존성을 빼도 된다. 제거 전에 세 가지만 확인하면 된다.

- `go.mod`의 Go 버전이 1.25 이상인가 (이전 버전이면 하위 호환성 때문에 새 동작이 꺼질 수 있다)
- `GOMAXPROCS` 환경변수나 `runtime.GOMAXPROCS()`로 값을 직접 고정해 두고 있지는 않은가
- 기존 `automaxprocs`의 내림 정책에 의존하는 워크로드는 아닌가

제거 후에는 실제 `GOMAXPROCS` 값과 CPU Throttling, 처리량, p99 지표를 같이 확인하는 편이 안전하다.

김에 CPU Limit 설정 자체도 함께 점검해 볼 만하다. CPU Limit이 없는 컨테이너에서는 Go 1.25로 올려도 cgroup quota 기준으로 조정되지 않는다. 그렇다고 무조건 CPU Limit을 거는 게 답은 아니므로, 현재 CPU 사용량과 Throttling, Tail Latency를 보고 판단해야 한다.

## 운영 중인 Go 서비스 점검 프롬프트

코드베이스와 인프라 설정을 에이전트에게 먼저 조사시키고 싶을 때 쓸 수 있는 프롬프트다.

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

- [Container-aware GOMAXPROCS - The Go Blog](https://go.dev/blog/container-aware-gomaxprocs)
- [uber-go/automaxprocs](https://github.com/uber-go/automaxprocs)
- [Go Issue #33803 - Make GOMAXPROCS CFS-aware](https://github.com/golang/go/issues/33803)
- [Go Issue #73193 - CPU limit-aware GOMAXPROCS default](https://github.com/golang/go/issues/73193)
