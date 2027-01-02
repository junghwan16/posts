---
title: 'Go 1.25에서 automaxprocs를 빼도 될까: 컨테이너의 GOMAXPROCS와 CPU Limit'
pubDate: 2026-11-08
description: 'Go 1.25부터 GOMAXPROCS가 컨테이너의 CPU Limit을 따른다. automaxprocs와 값이 달라지는 경우, 빼기 전에 확인할 것, 애초에 이 라이브러리가 왜 필요했는지 정리했다.'
---

Go 1.25 이상이라면 `automaxprocs`는 대개 빼도 된다. 런타임이 컨테이너의 CPU Limit을 직접 읽어 `GOMAXPROCS`를 정하기 때문이다. Limit이 2 이상의 정수라면 빼도 값이 그대로다.

**CPU Limit이 1 이하이거나 정수가 아니면 조심해야 한다.** `automaxprocs`는 내림하고 Go 1.25는 올림해서 값이 커진다. Limit이 1이면 1에서 2로, 2.5면 2에서 3으로 는다. 그만큼 CPU Throttling이 늘 수 있다.

## 한눈에 보기: CPU Limit마다 정해지는 GOMAXPROCS

노드의 논리 CPU가 충분히 많을 때의 값이다.

| CPU Limit | `automaxprocs` | Go 1.25 |
| --- | --: | --: |
| 0.5 | 1 | **2** |
| 1 | 1 | **2** |
| 1.5 | 1 | **2** |
| 2 | 2 | 2 |
| 2.5 | 2 | **3** |
| 없음 | 바꾸지 않음 | 노드의 논리 CPU 개수 |

`automaxprocs`는 내림하고 최소 1이다. Go 1.25는 올림하고 최소 2다. CPU request는 둘 다 보지 않는다. request만 있고 Limit이 없는 서비스는 노드의 CPU 개수를 따른다.

### 내 CPU Limit으로 계산해 보기

값이 하나 느는 것이 얼마나 큰일인지는 Limit에 따라 다르다. Limit이 1이면 주기의 절반까지 멈출 수 있지만, 7.5면 길어야 6ms쯤이다.

```try automaxprocs를 빼면 GOMAXPROCS와 멈추는 시간이 얼마나 바뀔까
넣기: limit = CPU Limit, 0.1-8, 0.5, 1
고르기: node = 노드의 논리 CPU, 8 16 32 64, 32
셈: lib = max(1, floor(limit))
셈: go = max(2, ceil(limit))

# GOMAXPROCS: 노드의 CPU 가운데 한꺼번에 쓰려는 개수
전체: node
Go 1.24: node = {node}
automaxprocs: lib = {lib}
Go 1.25: go = {go}

# 스레드가 모두 바쁠 때 100ms 가운데 도는 시간
전체: 100
Go 1.24: limit * 100 / node = {max(0, 100 - limit * 100 / node)}ms 멈춤
automaxprocs: limit * 100 / lib = {max(0, 100 - limit * 100 / lib)}ms 멈춤
Go 1.25: limit * 100 / go = {max(0, 100 - limit * 100 / go)}ms 멈춤
> lib == go: 빼도 {go} 그대로다. 스레드 {go}개가 내내 돌아도 한 주기에 쓸 수 있는 {limit * 100}ms를 넘지 않는다.
> limit < 1: 빼면 하나 늘어 {go}가 된다. 1개일 때도 한도가 모자라 멈추지만, 모두 바쁠 때 멈추는 시간은 {100 - limit * 100}ms에서 {100 - limit * 100 / go}ms로 는다.
> limit == 1: 빼면 하나 늘어 {go}가 된다. 1개일 때는 멈추지 않는다. 2개가 함께 바쁘면 50ms 만에 한도를 다 쓰고 50ms를 멈춘다.
> 빼면 하나 늘어 {go}개가 된다. {lib}개로는 한도 {limit * 100}ms 가운데 {lib * 100}ms까지만 쓸 수 있었다. {go}개면 다 쓸 수 있는 대신, 모두 바쁘면 {100 - limit * 100 / go}ms를 멈춘다.
```

멈추는 시간은 스레드가 쉬지 않고 돈다고 보고 어림한 가장 나쁜 경우다. 한가한 서비스라면 이만큼 멈추지 않는다. 왜 멈추는지는 [아래](#gomaxprocs가-cpu-limit보다-크면-cpu-throttling이-생긴다)에 있다.

### 상황별로 볼 곳

| 더 볼 것 | |
| --- | --- |
| 지금 빼려고 한다 | [빼기 전에 확인할 것](#automaxprocs를-빼기-전에-확인할-것) |
| 규칙을 정확히 알고 싶다 | [Go 1.25의 기본값 규칙](#go-125의-gomaxprocs-기본값-규칙) |
| 왜 맞춰야 하는지 궁금하다 | [CPU Limit과 CPU Throttling](#gomaxprocs가-cpu-limit보다-크면-cpu-throttling이-생긴다) |
| 여러 서비스를 한꺼번에 조사한다 | [점검 프롬프트](#운영-중인-go-서비스-점검-프롬프트) |

## automaxprocs를 빼기 전에 확인할 것

1. **`go.mod`의 Go 버전이 1.25 이상인가.** 툴체인만 1.25로 올리고 `go.mod`를 1.24 이하로 두면 새 동작은 꺼져 있다. `GODEBUG`도 본다. `containermaxprocs=0`은 Limit 반영을, `updatemaxprocs=0`은 실행 중 갱신을 끈다.
2. **`GOMAXPROCS`를 직접 정하는 곳이 있는가.** 환경변수로 정하거나 코드에서 `runtime.GOMAXPROCS(n)`을 부르면 런타임은 그 값을 그대로 둔다.
3. **CPU Limit이 정수가 아니거나 1 이하인가.** 값이 하나 느는 서비스다. 얼마나 멈출 수 있는지는 [위에서 계산해](#내-cpu-limit으로-계산해-보기) 본다. 1을 유지해야 한다면 환경변수로 `GOMAXPROCS=1`을 적는다.

그냥 두는 것도 공짜는 아니다. `automaxprocs`가 `runtime.GOMAXPROCS`를 부르는 순간, 실행 중에 Limit이 바뀌면 따라가는 Go 1.25의 기능이 꺼진다. 값도 시작할 때 정한 것으로 고정된다.

빼고 난 뒤에는 실제 `GOMAXPROCS` 값과 함께 CPU Throttling, 처리량, p99를 지켜본다. 실제 값은 `runtime.GOMAXPROCS(0)`으로, Throttling은 cgroup `cpu.stat`의 `nr_throttled`가 느는지로 확인한다.

`automaxprocs` 없이 쓰다가 1.25로 올린 서비스는 반대로 값이 Limit에 맞춰 줄어든다. CPU를 아주 잠깐씩만 몰아 쓴다면 오히려 느려질 수도 있다.

CPU Limit이 없다고 무조건 걸 필요는 없다. 노드가 크고 컨테이너가 작다면 `GOMAXPROCS`를 직접 정하는 방법도 있다. 지금의 CPU 사용량과 Throttling, 느린 요청의 지연 시간을 보고 판단한다.

## Go 1.25의 GOMAXPROCS 기본값 규칙

Go 1.25는 다음 세 값 가운데 가장 작은 값을 기본값으로 쓴다.

- 시스템의 논리 CPU 개수
- CPU affinity로 허용된 CPU 개수
- cgroup의 CPU quota. 소수는 올림하고, 2보다 작으면 2로 본다

이 가운데 1.25에서 새로 들어온 것은 quota다. 논리 CPU가 하나뿐인 기계라면 결과는 1이 될 수 있다. 실행 중에 Limit이나 affinity가 바뀌면 다시 계산하는 것도 1.25부터다. 많아야 1초에 한 번 확인한다.

기준은 컨테이너인지 아닌지가 아니라 **cgroup CPU quota가 걸려 있는지**다. 컨테이너가 아니어도 systemd로 quota를 걸어 두었다면 그 값이 반영된다. quota가 없는 EC2에서는 1.24까지와 같다. 이 점은 `automaxprocs`도 마찬가지다.

## GOMAXPROCS가 CPU Limit보다 크면 CPU Throttling이 생긴다

`GOMAXPROCS`는 **동시에 Go 코드를 실행할 수 있는 OS 스레드의 최대 개수**다. 2라면 실행할 Goroutine이 100개여도 한순간에 도는 것은 둘뿐이다.

```bars GOMAXPROCS=2, 실행할 Goroutine은 100개
길이: 12
스레드 1: 0-3 G1, 3-5 G3, 5-9 G5, 9-12 G8
스레드 2: 0-2 G2, 2-6 G4, 6-8 G6, 8-12 G7
대기: 나머지 98개
> Go 스케줄러가 기다리던 Goroutine을 차례로 스레드에 올린다. 어느 순간을 잘라 봐도 돌고 있는 것은 둘뿐이다.
```

Go 1.24까지는 이 값이 노드를 따라갔다. 32 vCPU 노드에 CPU Limit 2짜리 컨테이너를 띄워도 `GOMAXPROCS`는 32였다.

### CPU Limit은 CPU 개수가 아니라 실행 시간의 총량이다

CPU Limit 2는 CPU 두 개를 준다는 뜻이 아니다. Linux는 보통 100ms를 한 주기로 보고, 그동안 쓸 수 있는 CPU 시간을 합쳐서 200ms로 묶는다. CPU 2개를 100ms 동안 써도 되고, 8개를 25ms 동안 몰아서 써도 된다. 이 한도가 cgroup의 CPU quota다.

```bars 25ms짜리 여덟 칸을 쓰는 두 방법
길이: 100ms
칸: 25
눈금: 0, 25, 50, 75, 100
배치: 나란히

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

### quota를 다 쓰면 다음 주기까지 모두 멈춘다

스레드가 많으면 quota를 빨리 써 버린다. 다 쓰고 나면 다음 주기가 올 때까지 Linux가 컨테이너 전체를 멈춘다. 물리 CPU가 놀고 있어도 그렇다. 이것이 **CPU Throttling**이다.

CPU Limit이 2이고 `GOMAXPROCS=8`이면 위의 방법 B처럼 25ms 만에 다 쓰고 75ms를 멈춘다. 요청이 언제 도착하느냐에 따라 이렇게 갈린다.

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

평균만 보면 놓치기 쉽다. 요청 100개 중 대부분이 10ms 만에 끝나도, 멈춘 구간을 만난 몇 개는 80ms를 넘긴다. 평균은 비슷한데 p99와 p99.9가 크게 튄다. 애플리케이션이 한가해도 GC가 순간적으로 CPU를 몰아 쓰면서 걸릴 수 있다.

### Uber의 측정: quota보다 높이면 P99.9가 늘고 처리량이 준다

Uber가 내부 로드 밸런서에 CPU quota 2를 걸고 [측정한 결과](https://github.com/uber-go/automaxprocs#performance)다.

| GOMAXPROCS | 초당 처리 | P50 | P99.9 |
| :-- | --: | --: | --: |
| 1 | 28,893건 | 1.46ms | 19.70ms |
| **2 (quota)** | **44,715건** | **0.84ms** | **26.38ms** |
| 3 | 44,213건 | 0.66ms | 30.07ms |
| 4 | 41,071건 | 0.57ms | 42.94ms |
| 8 | 33,112건 | 0.43ms | 64.32ms |
| 24 (기본값) | 22,191건 | 0.45ms | 76.19ms |

quota에 맞춰 2로 두었을 때는 기본값인 24보다 처리량이 약 2배 높고, P99.9는 약 65% 낮았다. P50은 스레드가 많을 때 오히려 낮다. 1로 낮추면 P99.9는 더 줄지만 처리량도 함께 떨어진다.

## uber-go/automaxprocs는 어떻게 동작하나

Go 1.24 이하를 쓴다면 아직 필요하다. `main.go`에 blank import로 넣는다.

```go
import _ "go.uber.org/automaxprocs"

func main() {
    // Your application logic here.
}
```

그러면 `init()`에서 다음 일을 한다.

1. `GOMAXPROCS` 환경변수가 있으면 아무것도 하지 않는다.
2. cgroup에서 CPU quota를 읽는다. v1은 `cpu.cfs_quota_us`와 `cpu.cfs_period_us`, v2는 `cpu.max` 파일이다.
3. quota를 내림해서 `runtime.GOMAXPROCS(n)`을 부른다.

quota는 직접 확인할 수도 있다. cgroup v2에서 `cat /sys/fs/cgroup/cpu.max`의 결과가 `200000 100000`이면 100ms마다 200ms, 곧 CPU Limit 2다. `max 100000`이면 제한이 없다.

## 운영 중인 Go 서비스 점검 프롬프트

여러 서비스를 에이전트에게 먼저 조사시킬 때 쓴다.

```text
현재 프로젝트의 Go 서비스들을 조사하고,
Go 1.25의 Container-aware GOMAXPROCS 도입에 따른 영향과 개선 필요성을 분석해 줘.

확인할 항목:
1. Go 버전: go.mod, Dockerfile, CI/CD의 Go 버전
2. GOMAXPROCS 설정: automaxprocs 의존성, 환경변수, 런타임 호출, GODEBUG 설정 여부, 1.25 업그레이드 시 동작 변화
3. Kubernetes 리소스 설정: 서비스별 CPU requests/limits, CPU Limit이 없는 서비스, CPU Limit이 1 이하이거나 정수가 아닌 서비스, Limit과 GOMAXPROCS 불일치 가능성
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

Go 블로그의 [Container-aware GOMAXPROCS](https://go.dev/blog/container-aware-gomaxprocs)와 [Go 1.25 릴리스 노트](https://go.dev/doc/go1.25), [uber-go/automaxprocs](https://github.com/uber-go/automaxprocs) 저장소를 참고했다. 이 기능을 두고 오간 이야기는 Go 이슈 [#33803](https://github.com/golang/go/issues/33803)과 [#73193](https://github.com/golang/go/issues/73193)에 있다.
