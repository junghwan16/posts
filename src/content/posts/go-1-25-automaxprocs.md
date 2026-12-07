---
title: 'Go 1.25부터 automaxprocs가 필요 없어진 이유'
pubDate: 2026-11-08
mediumUrl: 'https://medium.com/@chotnt741/go-1-25%EB%B6%80%ED%84%B0-automaxprocs%EA%B0%80-%ED%95%84%EC%9A%94-%EC%97%86%EC%96%B4%EC%A7%84-%EC%9D%B4%EC%9C%A0-efa1db0b7578'
---

이전에 Go에서 automaxprocs 패키지를 사용하는 이유를 정리하려다가 우선순위가 높은 일은 아닌 것 같아서 넘겼던 기억이 있었다.

그런데 최근에 알고 보니 Go 1.25부터 [Container-aware GOMAXPROCS](https://go.dev/blog/container-aware-gomaxprocs) 기능이 도입되었다. 기존 프로젝트의 의존성을 정리할 겸, automaxprocs가 왜 필요했으며 Go 1.25에서는 무엇이 달라졌는지 정리해 보려고 한다.

목차는 아래와 같다:

1. GOMAXPROCS 설정은 무엇인가?
2. 컨테이너 환경에서 어떤 문제가 발생하는가?
3. automaxprocs는 이를 어떻게 해결하는가?
4. Go 1.25에서는 무엇이 달라졌는가?

## 1. GOMAXPROCS 설정은 무엇인가?

Go에서 Goroutine은 OS 스레드와 별개로 Go 런타임에서 관리하는 경량 실행 단위임을 알고 있을 것이다.

그렇다면 Goroutine 100개가 실행 가능한 상태라면 몇 개의 OS 스레드가 필요할까?

Go에서는 동시에 Go 코드를 실행할 수 있는 병렬성을 설정할 수 있는데, 그 개념이 바로 GOMAXPROCS이다.

공식 문서에 의하면 GOMAXPROCS는 Go 런타임이 사용할 수 있는 *available parallelism*을 나타낸다. 즉, **동시에 Go 코드를 실행할 수 있는 OS 스레드의 최대 개수**라고 생각하면 이해하기 쉽다.

예를 들어 GOMAXPROCS=2라면 실행 가능한 Goroutine이 100개 존재하더라도 동시에 Go 코드를 실행하는 것은 최대 2개이다.

```
Goroutine (100개)
       │
       ▼
  Go Scheduler
       │
       ├── OS Thread 1 ── CPU 1
       └── OS Thread 2 ── CPU 2

       GOMAXPROCS = 2
```

정확히는 Go의 G-M-P 모델에서 P(Processor)의 개수를 결정하는 값이다. 전체 OS 스레드의 개수를 제한하는 것은 아니지만, 여기서는 이 정도만 이해해도 충분하다.

Go 1.5부터 Go 1.24까지 GOMAXPROCS의 기본값은 사용 가능한 논리 CPU(Logical CPU) 개수를 기준으로 결정되었다.

참고로 논리 CPU는 물리적 CPU 코어와 다르다. 예를 들어 하이퍼스레딩을 지원하는 4개의 물리 코어가 있는 시스템은 8개의 논리 CPU를 가질 수 있다.

일반적인 서버에서는 합리적인 기본값이다. 하지만 컨테이너 환경에서는 문제가 될 수 있다.

## 2. 쿠버네티스와 같은 컨테이너 환경에서 어떤 문제가 발생하는가?

쿠버네티스에서는 CPU, Memory 등의 리소스를 관리할 수 있다.

예를 들어 다음과 같이 CPU Limit을 설정할 수 있다.

```
resources:
  limits:
    cpu: "2"
```

CPU Limit을 설정하면 Linux의 cgroup(Control Group)에 CPU 대역폭 제한이 적용된다.

여기서 중요한 것은 **CPU Limit이 사용할 수 있는 CPU 코어의 개수를 고정하는 것이 아니라, 일정 시간 동안 사용할 CPU 실행 시간의 총량을 제한한다**는 점이다.

일반적으로 Linux의 CFS 대역폭 제어는 100ms 주기를 사용한다.

CPU Limit이 2라면 100ms마다 총 200ms의 CPU 실행 시간을 사용할 수 있다는 의미다.

따라서 다음 두 가지 실행 방식 모두 가능하다.

```
방법 A: CPU 2개를 100ms 동안 사용

CPU 1: ████████████████████ 100ms
CPU 2: ████████████████████ 100ms
총 CPU 실행 시간 = 200ms
```

```
방법 B: CPU 8개를 25ms 동안 사용

CPU 1: █████ 25ms
CPU 2: █████ 25ms
CPU 3: █████ 25ms
CPU 4: █████ 25ms
CPU 5: █████ 25ms
CPU 6: █████ 25ms
CPU 7: █████ 25ms
CPU 8: █████ 25ms
총 CPU 실행 시간 = 200ms
```

문제는 Go 1.25 이전에는 Go 런타임이 이러한 CPU quota를 고려하지 않고 기본 GOMAXPROCS를 결정했다는 것이다.

예를 들어 32개의 논리 CPU가 있는 Kubernetes 노드에 CPU Limit이 2인 Go 애플리케이션을 배포했다고 가정하자.

```
Kubernetes Node (32 vCPU)
└── Container (CPU Limit = 2)
    └── Go Application
        └── GOMAXPROCS = 32
```

Go는 최대 32개의 Goroutine을 병렬로 실행할 수 있다고 판단하지만, 실제 컨테이너에 허용된 CPU 시간은 2 CPU에 해당하는 양이다.

이 상태에서 여러 Goroutine이 동시에 실행되면 CPU quota를 빠르게 소진할 수 있다.

그리고 Linux는 CPU Limit을 초과하지 못하도록 CPU Throttling을 적용한다.

## 심화: CPU Throttling이 왜 Tail Latency를 악화시킬까?

CPU Throttling은 CPU quota를 모두 소진한 cgroup의 실행을 다음 주기까지 제한하는 메커니즘이다.

예를 들어 CPU Limit이 2이고 GOMAXPROCS=8인 상황을 생각해 보자.

8개의 CPU에서 동시에 실행된다면 이론적으로 25ms 만에 CPU quota를 모두 소진할 수 있다.

```
CPU Limit = 2
GOMAXPROCS = 8

시간(ms)
0         25         50         75        100
|---------|----------|----------|----------|
CPU 실행:   ██████████
Throttling:          ███████████████████████
          CPU quota 소진
          → 다음 주기까지 실행 제한
```

CPU quota를 소진하면 물리 CPU에 여유가 있더라도 다음 주기가 시작될 때까지 실행이 제한된다.

이것이 일반적인 CPU 포화와의 차이점이다. CPU가 포화된 상황에서는 OS 스케줄러가 실행 시간을 나누어 주지만, CPU quota를 소진하면 cgroup 자체가 실행 기회를 잃는다.

그렇다면 왜 특별히 Tail Latency가 악화될까?

HTTP 요청 100개 중 대부분은 10ms에 응답하지만, 일부 요청이 Throttling에 걸려 80ms 이상 소요된다고 가정해 보자.

이 경우 평균 응답 시간에는 큰 변화가 없더라도 p99, p99.9와 같은 꼬리 지연 시간은 크게 증가할 수 있다.

물론 지속적으로 CPU quota가 부족하다면 p50까지 악화될 수 있다. 하지만 간헐적인 CPU 사용량 급증으로 일부 요청이 긴 시간 대기하는 상황에서 Tail Latency 문제가 특히 두드러진다.

또한 애플리케이션의 병렬성이 높지 않더라도 GC처럼 Go 런타임이 수행하는 작업으로 인해 순간적인 CPU 사용량 급증이 발생할 수 있다.

이 문제를 해결하기 위해 사용되어 온 대표적인 라이브러리가 Uber의 automaxprocs이다.

## 3. go-uber의 automaxprocs는 이를 어떻게 해결하는가?

automaxprocs의 핵심 코드는 비교적 짧고, cgroup 정도만 이해하면(사실 잘 몰라도 대략적으로만 이해하면 된다) 쉽게 읽을 수 있는 Go 오픈소스이기 때문에 한 번쯤 구경해 봐도 좋을 것 같다.

- [uber-go/automaxprocs](https://github.com/uber-go/automaxprocs)

보통 cmd/httpserver/main.go와 같은 곳에 다음과 같이 추가한다.

```
import _ "go.uber.org/automaxprocs"

func main() {
    // Your application logic here.
}
```

Go를 조금 열심히 공부했다면 init() 함수를 알고 있을 것이다.

Blank Import로 automaxprocs의 init() 함수가 실행되고, 애플리케이션의 main()이 실행되기 전에 GOMAXPROCS를 조정한다.

내부적으로 중요한 함수는 maxprocs.Set()인데, 대략 다음과 같이 동작한다.

1. GOMAXPROCS 환경변수가 명시되어 있는지 확인한다.
2. cgroup v1 또는 v2에서 CPU quota를 조회한다.
3. CPU quota를 정수로 변환한다. 기본적으로 내림(Floor)을 사용한다.
4. 필요한 경우 runtime.GOMAXPROCS(n)을 호출한다.

그렇다면 CPU quota는 어디에서 확인할 수 있을까?

Linux cgroup에는 v1과 v2가 있으며, 버전에 따라 설정 파일이 다르다.

| cgroup 버전 | CPU quota 설정 |
| --- | --- |
| v1 | `cpu.cfs_quota_us`, `cpu.cfs_period_us` |
| v2 | `cpu.max` |

예를 들어 cgroup v2에서는 다음과 같이 확인할 수 있다.

```
$ cat /sys/fs/cgroup/cpu.max
200000 100000
```

100ms마다 200ms의 CPU 실행 시간을 사용할 수 있다는 의미이므로 CPU Limit은 2이다.

```
CPU Limit = Quota / Period
          = 200000 / 100000
          = 2
```

반대로 다음과 같다면 CPU quota가 제한되지 않았다는 의미다.

```
$ cat /sys/fs/cgroup/cpu.max
max 100000
```

실제로는 프로세스가 속한 cgroup 경로와 상위 cgroup의 제한도 확인해야 하지만, 여기서는 동작 원리만 이해해 보자.

결국 automaxprocs는 **Go 런타임이 기본값을 결정할 때 고려하지 않았던 cgroup CPU quota를 직접 읽어서 GOMAXPROCS에 반영하는 라이브러리**이다.

## 실제 성능은 얼마나 차이가 날까?

재미있게도 Uber에서 CPU quota가 2인 환경에서 GOMAXPROCS에 따른 성능을 측정한 결과가 있다.

<figure>
  <img src="/posts/images/go-automaxprocs-1.png" alt="" />
  <figcaption>출처: <a href="https://github.com/uber-go/automaxprocs#performance">uber-go/automaxprocs — Performance</a></figcaption>
</figure>

GOMAXPROCS가 증가할수록 P50은 대체로 개선되지만 P99.9는 악화되는 모습을 볼 수 있다.

특히 CPU quota에 맞춘 GOMAXPROCS=2는 기본값인 24와 비교했을 때 처리량이 약 2배 증가하고 P99.9는 약 65% 감소했다.

물론 특정 워크로드에 대한 측정이므로 모든 서비스에서 동일한 결과가 나타난다는 의미는 아니다.

하지만 무조건 병렬성을 높이는 것보다 실행 환경에 맞게 설정하는 것이 중요하다는 점을 잘 보여준다.

## 컨테이너가 아닌 EC2에서는 어떻게 동작할까?

여기까지 읽었다면 이런 질문도 해볼 수 있을 것 같다.

> *컨테이너가 아닌 일반적인 EC2에서 automaxprocs를 사용하면 어떻게 될까?*

일반적인 EC2 Linux 환경에도 cgroup은 존재할 수 있지만, 별도로 CPU quota를 설정하지 않았다면 CPU 사용 시간에 제한이 없다.

이 경우 automaxprocs는 기존 GOMAXPROCS를 변경하지 않는다.

반대로 컨테이너가 아니더라도 systemd 등을 통해 CPU quota를 설정했다면 이를 반영할 수 있다.

즉, automaxprocs가 동작하는 조건은 컨테이너 여부가 아니라 **cgroup CPU quota가 설정되어 있는지 여부**라고 이해하면 된다.

## 4. Go 1.25에서는 무엇이 달라졌는가?

여기까지 열심히 읽었다면 이렇게 생각하는 것이 당연할 것 같다.

> *Go 런타임이 수많은 컨테이너 환경에서 돌아가는 것이 당연한데, CPU quota를 고려하는 기능이 기본으로 제공되어야 하는 것 아닐까? 왜 Go 1.25까지 적용되지 않았던 걸까?*

사실 이 문제는 오래전부터 논의되고 있었다.

2019년 8월에 등록된 [Go Issue #33803](https://github.com/golang/go/issues/33803)에서는 이미 CPU quota와 GOMAXPROCS의 불일치가 지연 시간 문제를 일으킬 수 있다고 지적하고 있었다.

이후 2025년 4월 [Issue #73193](https://github.com/golang/go/issues/73193)에서 구체적인 변경이 제안되었고 Go 1.25에 반영되었다.

그런데 왜 이렇게 오래 걸렸을까?

설계 논의를 읽어보면 생각보다 단순한 문제가 아니라는 것을 알 수 있다.

## CPU quota에 맞추는 것이 항상 정답은 아니다

앞서 살펴봤듯이 GOMAXPROCS와 CPU Limit은 서로 다른 개념이다.

- GOMAXPROCS: 병렬성 제한(Parallelism Limit)
- CPU Limit: 처리량 제한(Throughput Limit)

예를 들어 CPU Limit이 2인 환경에서 아주 짧은 시간 동안만 CPU를 많이 사용하는 애플리케이션을 생각해 보자.

이 애플리케이션은 GOMAXPROCS=2보다 GOMAXPROCS=8일 때 작업을 더 빨리 끝낼 수도 있다.

CPU quota는 일정 시간 동안 사용할 수 있는 CPU 실행 시간의 총량을 제한할 뿐, 동시에 사용할 수 있는 CPU 코어의 개수를 제한하지 않기 때문이다.

따라서 GOMAXPROCS를 CPU quota에 맞춰 낮추는 것이 모든 워크로드에서 최적인 것은 아니다.

하지만 일반적인 서버 워크로드에서는 지나치게 높은 병렬성으로 인한 CPU Throttling을 줄이는 것이 더 합리적일 수 있다.

이러한 트레이드오프와 기존 애플리케이션에 대한 호환성을 고려해야 했기 때문에, 단순히 CPU quota를 읽는 기능을 추가하는 것 이상의 설계가 필요했던 것이다.

다만 이것이 2019년부터 2025년까지 도입되지 않았던 이유를 모두 설명하는 것은 아니다.

## Go 1.25의 새로운 기본값

Go 1.25부터는 GOMAXPROCS의 기본값을 결정할 때 다음 정보를 고려한다.

1. 시스템의 논리 CPU 개수
2. CPU affinity로 허용된 CPU 개수
3. cgroup CPU quota

기본적으로 이 값들 중 가장 작은 값을 사용한다. 다만 CPU quota는 올림(Ceiling)하여 정수로 변환하며, quota 기준 값에는 일반적으로 최소 2를 적용한다.

예를 들어 다른 제한이 없는 환경에서는 다음과 같이 설정된다.

![](/posts/images/go-automaxprocs-2.png)

여기서 automaxprocs와 흥미로운 차이가 있다.

automaxprocs는 CPU quota를 기본적으로 내림 처리하지만, Go 1.25는 올림을 사용한다.

예를 들어 CPU Limit이 1.5라면 다음과 같다.

```
automaxprocs → GOMAXPROCS=1
Go 1.25     → GOMAXPROCS=2
```

또한 Go 1.25는 CPU Limit이 실행 중 변경되면 주기적으로 이를 확인하여 GOMAXPROCS를 조정한다.

반면 automaxprocs는 일반적으로 애플리케이션 초기화 시점에 한 번만 설정한다.

따라서 기존 automaxprocs를 사용하는 애플리케이션을 Go 1.25로 업그레이드한다면 이러한 정책 차이를 고려할 필요가 있다.

## 그렇다면 automaxprocs를 제거해도 될까?

Go 1.25부터는 대부분의 일반적인 서버 애플리케이션에서 automaxprocs 의존성을 제거할 수 있다.

다만 몇 가지 확인할 사항이 있다.

- go.mod에 선언된 Go 버전이 1.25 이상인지
- GOMAXPROCS 환경변수나 runtime.GOMAXPROCS() 호출로 값을 명시하고 있지는 않은지
- 기존 automaxprocs의 내림 정책이나 별도 설정에 의존하고 있지는 않은지

Go 1.25에서는 go.mod에 선언된 Go 버전이 이전 버전이면 하위 호환성을 위해 새로운 기본 동작이 비활성화될 수 있다.

또한 GOMAXPROCS를 명시적으로 설정한 경우에는 자동 설정 및 갱신이 적용되지 않는다.

따라서 의존성 제거 후에는 실제 GOMAXPROCS 값을 확인하고 CPU Throttling, 처리량, p99 응답 시간 등을 함께 살펴보면 좋을 것 같다.

## 마치며

처음에는 단순히 automaxprocs 의존성을 제거할 수 있을지 확인하려고 시작했지만, 정리하면서 Go 런타임과 Linux CPU 스케줄링에 대해 조금 더 이해할 수 있었다.

특히 흥미로웠던 점은 GOMAXPROCS와 CPU Limit이 모두 CPU 자원을 제한하는 것처럼 보이지만, 실제로는 서로 다른 개념이라는 것이다.

이 차이 때문에 컨테이너 환경에서 예상하지 못한 CPU Throttling이 발생할 수 있었고, 이를 해결하기 위해 automaxprocs 같은 라이브러리가 사용되어 왔다.

Go 1.25에서는 런타임이 이러한 제약을 직접 인식하도록 변경되었다. 덕분에 별도의 라이브러리 없이도 더 합리적인 기본값을 사용할 수 있게 되었다.

**그리고 이번에 automaxprocs를 제거하기 위해 Go 버전을 올리는 김에, CPU Limit을 설정할 필요가 있는 서버는 없는지도 함께 점검해 보면 좋을 것 같다.**

CPU Limit이 없는 컨테이너에서는 Go 1.25로 업그레이드하더라도 cgroup CPU quota를 기준으로 GOMAXPROCS를 조정할 수 없기 때문이다.

물론 GOMAXPROCS를 적절히 설정하기 위해 무조건 CPU Limit을 추가하는 것은 좋은 선택이 아닐 수 있다. CPU Limit 자체가 Throttling을 유발할 수 있고, 유휴 CPU 자원을 활용하는 데 제약이 생길 수도 있다.

따라서 CPU Limit이 없는 이유가 의도된 것인지, CPU 사용량과 Tail Latency는 어떤지, 필요하다면 GOMAXPROCS를 명시적으로 설정하는 편이 나을지 등을 함께 살펴보면 좋겠다.

## 추가: 우리 서비스도 점검해 보자

여기까지 읽었다면 실제로 운영 중인 Go 서비스는 어떤 상태인지 궁금해질 수 있다.

마침 요즘은 코드베이스나 인프라 설정을 에이전트에게 조사시키는 것이 어렵지 않으니, 다음 프롬프트로 간단히 점검해 봐도 좋을 것 같다 .

여담이지만 이것도 chatgpt 웹에서 이 글을 바탕으로 만들어 달라한 프롬프트이다.

```
현재 프로젝트의 Go 서비스들을 조사하고,
Go 1.25의 Container-aware GOMAXPROCS 도입에 따른 영향과 개선 필요성을 분석해 줘.

다음 항목을 확인해 줘.
1. Go 버전
   - go.mod의 Go 버전
   - Dockerfile 및 CI/CD에서 사용하는 Go 버전
2. GOMAXPROCS 설정
   - automaxprocs 의존성 및 사용 여부
   - GOMAXPROCS 환경변수 또는 런타임 설정 여부
   - Go 1.25 업그레이드 시 동작 변화
3. Kubernetes 리소스 설정
   - 서비스별 CPU requests 및 limits
   - CPU Limit이 없는 서비스 식별
   - CPU Limit과 GOMAXPROCS의 불일치 가능성
4. 운영 영향
   - CPU Throttling 발생 여부
   - CPU 사용량 및 p95/p99 응답 시간
   - CPU Limit 추가 또는 조정이 필요한 서비스
결과는 서비스별로 아래 항목을 포함한 표로 정리해 줘.
서비스 | Go 버전 | automaxprocs | CPU Request/Limit |
예상 GOMAXPROCS | 위험 요소 | 권장 조치
주의사항:
- CPU Limit이 없다는 이유만으로 추가를 권장하지 마.
- CPU Limit 추가로 발생할 수 있는 Throttling도 고려해.
- 확인한 설정과 추정한 내용은 구분하고 근거를 제시해.
- 운영 지표에 접근할 수 없다면 확인이 필요하다고 표시해.
- 실제 설정이나 코드는 변경하지 말고 분석만 수행해.
- 최종적으로 조치가 필요한 서비스부터 우선순위를 매겨 줘.
```

개인적으로는 이런 식으로 에이전트에게 먼저 현황을 조사시키고, 실제 개선이 필요한 서비스가 발견되면 별도 작업으로 진행하는 것이 좋을 것 같다.

단순히 automaxprocs 의존성을 제거하는 데서 끝내지 않고, **우리 서비스의 CPU 리소스 설정이 실제 워크로드에 적절한지도 함께 확인해 보는 것**이다.

## 참고 자료

- [Container-aware GOMAXPROCS — The Go Blog](https://go.dev/blog/container-aware-gomaxprocs)
- [uber-go/automaxprocs](https://github.com/uber-go/automaxprocs)
- [Go Issue #33803 — Make GOMAXPROCS CFS-aware](https://github.com/golang/go/issues/33803)
- [Go Issue #73193 — CPU limit-aware GOMAXPROCS default](https://github.com/golang/go/issues/73193)
