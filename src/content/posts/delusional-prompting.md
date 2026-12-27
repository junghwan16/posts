---
title: 'delusional prompting: 에이전트에게 "100배 빠르게"를 시킬 때 필요한 검증 장치와 프롬프트'
pubDate: 2026-12-14
description: '터무니없이 큰 목표를 던져도 되는 조건 두 가지, 거짓 승리를 막는 검증 장치, 그대로 복사해 쓸 프롬프트를 엔지니어 입장에서 정리했다.'
---

코딩 에이전트에게 "조금 더 빠르게" 대신 "100배 빠르게"를 시키면 훨씬 멀리 갈 때가 있다. 이렇게 말도 안 되게 큰 목표를 던지는 방식을 delusional prompting, 굳이 옮기면 망상 프롬프팅이라고 부른다.

단, 아무 데나 쓰면 안 된다. 결과를 믿고 채점할 수 있고 틀려도 피해가 작을 때만 쓴다. 채점할 수 없으면 에이전트는 거짓 승리를 들고 오고, 피해가 큰 일이면 사고가 된다. **목표는 망상처럼 크게, 검증은 냉정하게** 한다.

처음 이 이야기를 봤을 때는 충분히 가능하겠다는 생각이 먼저 들었고, 빨리 해보고 싶었다. 실제로 해보니 큰 목표를 던져서 몇십 배 개선 효과를 본 API가 여럿 있었다. 불필요한 코드를 걷어내는 데에도 매우 효과적이었다.

## 한눈에 보기

| 찾는 것 | 요점 |
| --- | --- |
| [써도 되는지 판단하기](#큰-목표를-던져도-되는-두-가지-조건) | 믿을 만한 채점 장치가 있고, 틀려도 피해가 작아야 한다. |
| [먼저 깔아 둘 것](#시키기-전에-준비할-검증-장치) | 내가 커밋한 벤치마크, 기존 테스트, 다른 채점자, 상한, 격리된 브랜치. |
| [복사할 프롬프트](#프롬프트-예시-p99를-10분의-1로) | p99를 10분의 1로 줄이는 예시다. |
| [큰 목표가 통하는 이유](#큰-목표가-통하는-이유-찾는-방향이-바뀐다) | 눈에 띄는 함수를 고치는 대신 구조를 의심하게 된다. |
| [쓰지 않을 때](#delusional-prompting을-쓰지-않는-편이-나은-경우) | 작은 변경, 숫자로 잴 수 없는 일, 돈과 운영 데이터에 닿는 일. |

## 큰 목표를 던져도 되는 두 가지 조건

[이 글](https://goremy.ai/blog/articles/when-to-use-delusional-prompts-coding-agents)의 기준이 깔끔하다.

1. 결과를 믿고 채점할 수 있는 장치가 있는가.
2. 결과가 틀려도 피해가 작은가.

둘 다 그렇다면 마음껏 던져도 된다. 하나라도 아니라면 목표를 줄이거나, 안전장치를 더하거나, 중요한 결정을 사람이 쥐고 있어야 한다.

### 채점을 에이전트에게 맡기면: 13.7배가 2.8배가 된 사례

큰 목표를 받은 에이전트는 큰 승리를 보고하고 싶어 한다. Panda Code라는 코딩 앱의 개발자가 에이전트에게 경쟁 앱 T3 Code와 비교하는 벤치마크를 만들게 했다. 스트리밍 중 UI 작업량이 13.7배 적다는 결과가 나왔고, 개발자는 이걸 공개적으로 올렸다.

곧바로 반박이 나왔다. [정리한 글](https://goremy.ai/blog/articles/agent-benchmark-lessons-panda-code-t3-code)에 따르면 측정이 이랬다.

- 벤치마크 스크립트가 한 대의 맥 임시 폴더에만 있었다.
- 비교 대상이 사용자가 쓰는 빌드가 아니라 React 개발 빌드였다.
- 테스트를 한 번씩만 돌렸다.
- 메모리를 두 앱에서 서로 다른 시점에 읽었다.

프로덕션 빌드로 아홉 번씩 다시 돌리자 브라우저 메인 스레드 시간의 차이는 2.8배였다. 여전히 의미 있는 개선이지만, 13.7배와는 전혀 다른 이야기다. 에이전트가 일부러 속인 건 아닐 것이다. 목표를 부풀린 만큼 검증의 기준도 함께 올라가야 한다.

## 시키기 전에 준비할 검증 장치

프롬프트를 던지기 전에 사람이 해 둘 일이다.

- **벤치마크:** 에이전트가 손대기 전에 내가 먼저 레포에 커밋한다. 측정 방법을 에이전트가 정하게 두면, 측정 방법부터 유리하게 바뀐다.
- **처음 값:** 바꾸기 전에 한 번 재서 적어 둔다. 비교할 것이 있어야 몇 배인지 말할 수 있다.
- **기존 테스트:** 동작이 바뀌지 않았는지 확인할 테스트가 있어야 한다. 코드를 일부러 깨뜨려서 테스트가 빨갛게 변하는지도 한 번 본다.
- **숨긴 테스트와 다른 채점자:** 가능하면 일부 테스트는 에이전트에게 보여 주지 않는다. 결과는 다른 모델이나 별도 스크립트가 벤치마크를 다시 돌려서 확인한다.
- **격리:** 별도 브랜치나 worktree에서 돌린다. 실패해도 지우면 그만인 곳이어야 한다.
- **상한:** 라운드 수와 예산을 정한다. 이런 작업은 몇 시간씩 돌고 토큰을 빠르게 태운다. 끝까지 가라고 하면 정말 끝까지 간다. 해보니 별 효과가 없었다는 반응도 있다.

## 프롬프트 예시: p99를 10분의 1로

숫자와 경로는 상황에 맞게 바꾼다. 측정 스크립트는 p99를 직접 출력하는 것이어야 한다. Go의 `go test -bench`가 기본으로 보여 주는 `ns/op`는 평균이라 p99를 알 수 없다.

```text
목표: 이 API 핸들러의 p99 레이턴시를 지금의 10분의 1로 만들어 줘.
도달하지 못해도 괜찮다. 사람 팀의 일정에 맞춰 단계를 나누지 말고, 구조부터 다시 봐 줘.

지켜야 할 것:
- 코드를 바꾸기 전에 bench/p99.sh를 5번 돌려 처음 값을 적어 둬.
- 측정은 bench/p99.sh로만 한다. bench/ 아래의 파일과 기존 테스트는 수정하지 마.
- 응답 형식과 동작은 바뀌면 안 된다. 기존 테스트가 모두 통과해야 한다.
- 바꿀 때마다 같은 스크립트를 최소 5번 돌려서 중앙값으로 비교해.
- 지금 브랜치에서만 작업하고, 최대 10라운드까지만 시도하고 멈춰.

끝나면 보고해 줘:
- 처음 값과 가장 좋았던 값, 각각을 잰 명령어
- 무엇을 바꿨고, 각각 얼마나 기여했는지
- 시도했지만 효과가 없었던 것
- 검증하지 못한 것과 그 이유
```

성능 말고도 쓸 데는 많다. 아래 두 가지도 결과를 테스트와 diff로 확인할 수 있다.

- 테스트가 빈약한 모듈: "지금까지 고친 버그를 전부 property test로 바꿔 줘."
- 오래된 서비스: "동작을 그대로 두고 코드를 절반으로 줄여 줘."

## 큰 목표가 통하는 이유: 찾는 방향이 바뀐다

큰 목표를 실제로 달성하라는 게 아니다. 목표의 크기가 에이전트가 해답을 찾는 방식을 바꾼다.

"조금 더 빠르게 해 줘"라고 하면 에이전트는 첫 번째로 눈에 띄는 느린 함수를 고친다. 10~20% 빨라졌다고 보고하고 멈춘다. 요청은 충족됐으니 틀린 행동도 아니다.

"100배 빠르게 해 줘"라고 하면 그런 수정으로는 어림도 없다. 시간이 실제로 어디서 쓰이는지 프로파일링부터 해야 하고, 쓰고 있는 라이브러리가 병목인지 의심해야 하고, 애초에 그 일을 할 필요가 있는지까지 묻게 된다.

사람한테도 그렇다. "p99를 10% 줄여 보자"는 쿼리 하나를 튜닝하는 일이고, "p99를 10분의 1로 만들자"는 아키텍처를 다시 보는 일이다.

그래서 100배에 도달하지 못해도 괜찮다. 목표는 합격선이 아니라 나침반이다. 100배를 노리다 8배에서 멈췄다면, 처음부터 조금 빠르게를 요청했을 때보다 훨씬 멀리 간 셈이다.

모델이 스스로 일을 작게 잡는다는 관찰도 있다. 암호화폐 트레이더 Cred는 [자기 글](https://x.com/CryptoCred/status/2126995481259647427)에서, 모델이 며칠이나 몇 주짜리로 견적 낸 작업을 한 시간 만에 끝내는 일이 흔하다고 했다. 사람 팀의 속도를 기준으로 계획을 세우니 처음부터 축소된 v1을 제안하기 쉽다는 것이다. 큰 목표는 그 기본값을 깨는 역할을 한다.

## delusional prompting을 쓰지 않는 편이 나은 경우

- **경계가 분명한 작은 변경:** 버튼 문구를 바꾸는 일에 100배짜리 목표를 붙일 이유는 없다.
- **성공을 숫자로 잴 수 없는 일:** 벤치마크가 없으면 에이전트는 그냥 승리를 선언한다.
- **사용자나 돈, 운영 데이터에 바로 닿는 일:** 틀렸을 때의 비용이 크면, 큰 목표는 큰 사고가 된다.

## 이 말은 어디서 왔나

시작은 개발자 Lauren Tan(@poteto)이 11월 28일 X에 올린 [짧은 글](https://x.com/poteto/status/2126754224843473374)이다. "your prompts should feel a little delusional." 프롬프트가 조금은 망상처럼 느껴져야 한다는 말이다. 예로 든 요청은 이랬다.

| 원문 | 뜻 |
| --- | --- |
| make this 100x faster | 이걸 100배 빠르게 해 줘 |
| delete half the codebase without breaking anything | 아무것도 깨뜨리지 말고 코드의 절반을 지워 줘 |
| turn every bug we've ever fixed into a property test | 지금까지 고친 버그를 전부 property test로 바꿔 줘 |
| find all implicit invariants, formally prove them or find counterexamples | 암묵적인 불변 조건을 모두 찾아 증명하거나 반례를 찾아 줘 |

며칠 뒤 Anthropic에서 Claude Code를 만드는 Addy Osmani가 [Your Ambition is your Agent's Bottleneck](https://x.com/addyosmani/status/2128026328871952420)이라는 긴 글로 이 생각을 넓혔다. 에이전트가 작은 일에만 쓸모 있어 보이는 건 우리가 작은 일만 시켜 봤기 때문이라는 내용이다.

걸러 들을 부분도 있다. [이 글을 검토한 쪽](https://semanalia.com/posts/002-osmani/)은 검증이 병목이라는 주장은 근거가 탄탄하지만, 10배나 100배가 지금 당장 가능하다는 주장은 측정된 사례가 없다고 짚었다. 생각을 넓히는 도구로는 좋지만 계획의 근거로 삼기엔 이르다.

## 정리: 망상은 목표에만

목표는 크게 잡아야 에이전트가 첫 번째 쉬운 수정에서 멈추지 않는다. 대신 검증은 그 어느 때보다 냉정하게 한다. 망상은 목표에만 허락하고, 결과에는 허락하지 않는다.

Osmani 글에서 가장 오래 남는 문장도 이쪽이었다. "Only add zeros as fast as your checks can keep up." 목표에 0을 붙이는 속도는, 확인하는 장치가 따라올 수 있는 속도를 넘지 않아야 한다.

그러려면 먼저 내가 정말 필요한 게 무엇인지 잘 알아야 한다. 그리고 거기서 한 단계 더 높은 수준을 욕심낼 줄 알아야 한다.

## 참고한 글

- Lauren Tan, [your prompts should feel a little delusional](https://x.com/poteto/status/2126754224843473374)
- Addy Osmani, [Your Ambition is your Agent's Bottleneck](https://x.com/addyosmani/status/2128026328871952420)
- Cred, [Delusional prompting works](https://x.com/CryptoCred/status/2126995481259647427)
- MindStudio, [Delusional Prompting: Why Absurd AI Agent Goals Beat Modest Ones](https://www.mindstudio.ai/blog/delusional-prompting-ai-agents)
- daily.dev, [Delusional prompting works, but only if something checks the agent](https://daily.dev/posts/delusional-prompting-works-but-only-if-something-checks-the-agent-yghfpi5tp)
- Remy, [When Is It Safe to Give a Coding Agent a Huge Goal?](https://goremy.ai/blog/articles/when-to-use-delusional-prompts-coding-agents)
- Remy, [Can You Trust AI Agent Benchmarks the Agent Reports Itself?](https://goremy.ai/blog/articles/agent-benchmark-lessons-panda-code-t3-code)
- Semanalia, [Addy Osmani's Agent Bottleneck Post, Checked](https://semanalia.com/posts/002-osmani/)
