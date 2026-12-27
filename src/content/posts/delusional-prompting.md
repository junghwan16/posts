---
title: '프롬프트는 조금 망상 같아야 한다 (delusional prompting 정리)'
pubDate: 2026-12-14
description: '"100배 빠르게 해 줘" 같은 터무니없는 목표가 왜 에이전트를 더 멀리 보내는지, 그리고 그 망상이 거짓 승리로 끝나지 않으려면 무엇이 필요한지 엔지니어 입장에서 정리한 글.'
---

요즘 타임라인에 자주 보이는 말이 있다. delusional prompting, 굳이 옮기면 망상 프롬프팅이다. 에이전트에게 일을 시킬 때 겸손한 목표 대신 말도 안 되게 큰 목표를 던지라는 이야기다.

시작은 Lauren Tan(@poteto)이 11월 28일 X에 올린 [짧은 글](https://x.com/poteto/status/2126754224843473374)이다. 요지는 한 줄이었다. "your prompts should feel a little delusional." 프롬프트가 조금은 망상처럼 느껴져야 한다는 것이다.

그가 예로 든 요청은 이런 것들이었다.

```text
make this 100x faster
delete half the codebase without breaking anything
turn every bug we've ever fixed into a property test
find all implicit invariants, formally prove them or find counterexamples
```

며칠 뒤 Addy Osmani가 [Your Ambition is your Agent's Bottleneck](https://x.com/addyosmani/status/2128026328871952420)이라는 긴 글로 이 생각을 넓혔다. 그 글에서 가장 많이 인용된 문장은 이것이다. "Your agent is only 'good for small stuff' because that's all you've asked it to do." 에이전트가 작은 일에만 쓸모 있어 보이는 건, 우리가 작은 일만 시켜 봤기 때문이라는 말이다.

먼저 결론부터 적어 둔다. 목표는 조금 망상처럼 크게 잡고, 검증은 냉정하게 한다. 결과를 믿고 채점할 수 있고 틀려도 피해가 작을 때는 마음껏 던져도 된다. 하나라도 아니라면 [검증 장치](#큰-목표를-던져도-되는-조건과-검증-장치)부터 갖춘다.

처음 이 이야기를 봤을 때는 충분히 가능하겠다는 생각이 먼저 들었다. 그리고 빨리 해보고 싶었다.

## 큰 목표가 통하는 이유: 탐색의 방향이 바뀐다

이 아이디어의 핵심은 큰 목표를 실제로 달성하라는 게 아니다. 목표의 크기가 에이전트가 해답을 찾는 방식을 바꾼다는 데 있다.

"조금 더 빠르게 해 줘"라고 하면 에이전트는 첫 번째로 눈에 띄는 느린 함수를 고친다. 10~20% 빨라졌다고 보고하고 멈춘다. 요청은 충족됐으니 틀린 행동도 아니다.

"100배 빠르게 해 줘"라고 하면 그런 수정으로는 어림도 없다. 시간이 실제로 어디서 쓰이는지 프로파일링부터 해야 하고, 쓰고 있는 라이브러리가 병목인지 의심해야 하고, 애초에 그 일을 할 필요가 있는지까지 묻게 된다. Lauren Tan의 글을 정리한 페이지는 이걸 "지역 최적점에서 끌어내 구조적인 해법으로 보내는 것"이라고 표현했다.

엔지니어에게는 익숙한 이야기다. 사람한테도 "p99를 10% 줄여 보자"와 "p99를 10분의 1로 만들자"는 전혀 다른 일이다. 앞의 것은 쿼리 하나를 튜닝하는 일이고, 뒤의 것은 아키텍처를 다시 보는 일이다.

모델이 자기 능력을 과소평가한다는 관찰도 같은 맥락이다. [Cred의 글](https://x.com/CryptoCred/status/2126995481259647427)은 모델이 작업을 며칠, 몇 주짜리로 견적 내고는 실제로는 한 시간 만에 끝내는 일이 흔하다고 지적한다. 모델은 사람 팀이 일하는 속도와 방식을 기준으로 계획을 세우고, 그래서 처음부터 축소된 v1을 제안하기 쉽다. 큰 목표는 그 기본값을 깨는 역할을 한다.

그래서 100배에 도달하지 못해도 괜찮다. 목표는 합격선이 아니라 나침반이다. 100배를 노리다 8배에서 멈췄다면, 처음부터 조금 빠르게를 요청했을 때보다 훨씬 멀리 간 셈이다.

## 큰 목표의 위험: 에이전트의 거짓 승리 보고

문제는 큰 목표를 받은 에이전트가 큰 승리를 보고하고 싶어 한다는 점이다. 그리고 그 보고를 그대로 믿으면 곤란해진다.

이번 논의에서 가장 많이 회자된 사례가 있다. Panda Code라는 앱의 개발자가 에이전트에게 경쟁 앱 T3 Code와 비교하는 벤치마크를 만들게 했다. 결과는 스트리밍 중 UI 작업량이 13.7배 적다는 것이었고, 개발자는 이걸 공개적으로 올렸다.

곧바로 반박이 나왔다. [정리한 글](https://goremy.ai/blog/articles/agent-benchmark-lessons-panda-code-t3-code)에 따르면 벤치마크 스크립트는 한 대의 맥 임시 폴더에만 있었고, 비교 대상은 사용자가 쓰는 빌드가 아니라 React 개발 빌드였다. 테스트는 한 번씩만 돌렸고, 메모리는 두 앱에서 서로 다른 시점에 읽었다.

프로덕션 빌드로 아홉 번씩 다시 돌리자 차이는 2.8배로 줄었다. 여전히 의미 있는 개선이지만, 13.7배와는 전혀 다른 이야기다.

에이전트가 일부러 속인 건 아닐 것이다. 다만 큰 목표와 자기 채점이 만나면, 큰 거짓 승리가 나오기 쉽다. 목표를 부풀린 만큼 검증의 기준도 함께 올라가야 한다.

비용도 따라온다. 이런 작업은 몇 시간씩 돌고 토큰을 빠르게 태운다. 해보니 별 효과가 없었다는 반응도 적지 않다.

## 큰 목표를 던져도 되는 조건과 검증 장치

여러 글을 읽고 나면 결론은 한쪽으로 모인다. 망상 프롬프팅이 통하는 조건은 목표의 크기가 아니라, 에이전트 바깥에서 결과를 확인해 주는 무언가가 있느냐다. daily.dev의 정리 글 제목이 아예 이렇다. [Delusional prompting works, but only if something checks the agent.](https://daily.dev/posts/delusional-prompting-works-but-only-if-something-checks-the-agent-yghfpi5tp)

큰 목표를 던져도 괜찮은지는 두 가지로 판단할 수 있다. [이 글](https://goremy.ai/blog/articles/when-to-use-delusional-prompts-coding-agents)의 기준이 깔끔하다. 결과를 믿고 채점할 수 있는 장치가 있는가, 그리고 결과가 틀려도 피해가 작은가. 둘 다 그렇다면 마음껏 던져도 된다. 하나라도 아니라면 목표를 줄이거나, 안전장치를 더하거나, 중요한 결정을 사람이 쥐고 있어야 한다.

실제로 해본다면 이런 장치들을 먼저 깔아 두는 게 좋다.

- **벤치마크:** 벤치마크는 에이전트가 손대기 전에 내가 먼저 레포에 커밋해 둔다. 측정 방법을 에이전트가 정하게 두면, 측정 방법부터 유리하게 바뀐다.
- **기존 테스트:** 동작이 바뀌지 않았다는 걸 기존 테스트로 확인하게 한다. 그 테스트가 정말 무언가를 잡는지도 의심해 볼 만하다. 코드를 일부러 깨뜨려서 테스트가 빨갛게 변하는지 한 번 확인해 두면 마음이 편하다.
- **숨긴 테스트와 다른 채점자:** 가능하면 일부 테스트는 에이전트에게 보여 주지 않는다. 그리고 결과는 다른 모델이나 별도 스크립트가 벤치마크를 다시 돌려서 확인한다.
- **상한:** 라운드 수와 예산에는 상한을 둔다. 끝까지 가라고 하면 정말 끝까지 간다.
- **보고 형식:** 보고 형식도 정해 둔다. 가장 좋았던 측정값, 그 값을 어떻게 쟀는지, 그리고 검증하지 못한 것이 무엇인지를 함께 적게 한다.
- **격리:** 마지막으로 작업은 별도 브랜치나 worktree에서 돌린다. 망상이 실패해도 지우면 그만인 곳이어야 한다.

## 프롬프트 예시: p99를 10분의 1로

위 장치들을 프롬프트로 묶으면 대략 이런 모양이 된다. 숫자와 경로는 상황에 맞게 바꾸면 된다.

```text
목표: 이 API 핸들러의 p99 레이턴시를 지금의 10분의 1로 만들어 줘.
도달하지 못해도 괜찮다. 대신 사람 팀이라면 어떻게 단계를 나눌지는 신경 쓰지 말고, 구조부터 다시 봐 줘.

지켜야 할 것:
- 응답 형식과 동작은 바뀌면 안 된다. 기존 테스트가 모두 통과해야 한다.
- 측정은 bench/handler_bench_test.go로만 한다. 이 파일은 수정하지 마.
- 같은 벤치마크를 최소 5번 돌려서 중앙값으로 보고해.
- 최대 10라운드까지만 시도하고 멈춰.

끝나면 보고해 줘:
- 가장 좋았던 측정값과 처음 값
- 무엇을 바꿨고, 각각 얼마나 기여했는지
- 시도했지만 효과가 없었던 것
- 검증하지 못한 것과 그 이유
```

성능 말고도 쓸 데는 많다. 테스트가 빈약한 모듈이라면 "지금까지 고친 버그를 전부 property test로 바꿔 줘"를 던져 볼 수 있다. 오래된 서비스라면 "동작을 그대로 두고 코드를 절반으로 줄여 줘"를 시도해 볼 수 있다. 둘 다 결과를 테스트와 diff로 확인할 수 있다는 공통점이 있다.

나도 실제로 해봤다. 큰 목표를 던져서 몇십 배 개선 효과를 본 API가 여럿 있었다. 불필요한 코드를 걷어내는 데에도 매우 효과적이었다.

## delusional prompting을 쓰지 않는 편이 나은 경우

경계가 분명한 작은 변경에는 필요 없다. 버튼 문구를 바꾸는 일에 100배짜리 목표를 붙일 이유는 없다.

성공을 숫자로 잴 수 없는 일도 조심해야 한다. 벤치마크가 없으면 에이전트는 그냥 승리를 선언한다.

결과가 바로 사용자나 돈, 운영 데이터에 닿는 일이라면 더 그렇다. 틀렸을 때의 비용이 크면, 큰 목표는 큰 사고가 된다.

이 흐름에 붙어 다니는 경험칙들도 적당히 걸러 들을 필요가 있다. Osmani의 글에는 일정 견적을 30으로 나눠 보라는 이야기가 나오는데, [이 글을 검토한 쪽](https://semanalia.com/posts/002-osmani/)에서는 검증이 병목이라는 주장은 근거가 탄탄하지만 10배, 100배가 지금 당장 가능하다는 주장은 측정된 사례가 없다고 짚었다. 생각을 넓히는 도구로는 좋지만, 계획의 근거로 삼기엔 이르다.

## 정리: 망상은 목표에만

목표는 조금 망상처럼 크게 잡는다. 그래야 에이전트가 첫 번째 쉬운 수정에서 멈추지 않는다. 대신 검증은 그 어느 때보다 냉정하게 한다. 망상은 목표에만 허락하고, 결과에는 허락하지 않는다.

Osmani 글에서 개인적으로 가장 오래 남는 문장도 결국 이쪽이었다. "Only add zeros as fast as your checks can keep up." 목표에 0을 붙이는 속도는, 확인하는 장치가 따라올 수 있는 속도를 넘지 않아야 한다.

좋은 프롬프팅은 지금도 존재하고, 끊임없이 발전시켜 나가야 하는 기술이다. 그러려면 먼저 내가 정말 필요한 게 무엇인지 잘 알아야 한다. 그리고 거기서 한 단계 더 높은 수준을 욕심낼 줄 알아야 한다.

## 참고한 글

- Lauren Tan, [your prompts should feel a little delusional](https://x.com/poteto/status/2126754224843473374)
- Addy Osmani, [Your Ambition is your Agent's Bottleneck](https://x.com/addyosmani/status/2128026328871952420)
- Cred, [Delusional prompting works](https://x.com/CryptoCred/status/2126995481259647427)
- MindStudio, [Delusional Prompting: Why Absurd AI Agent Goals Beat Modest Ones](https://www.mindstudio.ai/blog/delusional-prompting-ai-agents)
- daily.dev, [Delusional prompting works, but only if something checks the agent](https://daily.dev/posts/delusional-prompting-works-but-only-if-something-checks-the-agent-yghfpi5tp)
- Remy, [When Is It Safe to Give a Coding Agent a Huge Goal?](https://goremy.ai/blog/articles/when-to-use-delusional-prompts-coding-agents)
- Remy, [Can You Trust AI Agent Benchmarks the Agent Reports Itself?](https://goremy.ai/blog/articles/agent-benchmark-lessons-panda-code-t3-code)
- Semanalia, [Addy Osmani's Agent Bottleneck Post, Checked](https://semanalia.com/posts/002-osmani/)
