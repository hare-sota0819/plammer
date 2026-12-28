import { useState, type CSSProperties } from 'react';
import { isMac } from './platform';
import { isWeb } from './phone';
import { webGuide } from './WebGuide';
import { Marked } from './ui';
import { WaterStage } from './WelcomeStage';

const desktopPages = [
  {
    title: '프로젝트를 만들고, 할 일을 담아요',
    mark: '프로젝트',
    short: '프로젝트',
    description: '큰 작업은 프로젝트로, 오늘 할 일은 업무로 나눠요.',
    steps: [
      [
        '만들고 담기',
        '왼쪽 ‘프로젝트’ 옆 + 버튼으로 만들고, 프로젝트 옆 + 버튼으로 업무를 담아요. 업무는 이름만 적어도 돼요.',
      ],
      [
        '시간 정하기',
        '오른쪽 목록에서 + 버튼을 누르면 시간표에 캡슐로 놓여요. 끌어서 다른 시각으로 옮길 수 있어요.',
      ],
      [
        '끝내고 치우기',
        '동그라미를 누르면 완료예요. 우클릭하면 수정·오늘 큐·보관 메뉴가 열리고, 보관한 것은 아카이브에 있어요.',
      ],
    ],
    tip: '',
  },
  {
    title: '할 일을 선택하고, 집중을 시작해요',
    mark: '집중',
    short: '시간 측정',
    description: '재생을 눌러 보세요. 30분을 3초로 줄여 드릴게요.',
    steps: [
      [
        '시작하기',
        `업무를 고르고 아래 타이머를 눌러요. 재는 중에 다른 업무를 열어 봐도 계속 재고, ${isMac ? 'Mac이 잠자는' : 'PC가 절전인'} 동안은 빼고 세요.`,
      ],
      ['재는 방법 두 가지', '뽀모도로는 정한 시간만큼 줄어들고, 자율 측정은 멈출 때까지 늘어나요.'],
      ['깜빡한 시간 넣기', '시간표 위 ‘기록 추가’로 나중에 넣을 수 있어요.'],
    ],
    tip: '아래쪽 ‘미니 타이머’를 켜면 다른 창 위에 작은 표시로 남고, 마우스를 올리면 펼쳐져요. 휴식, 하루 목표, 오늘 큐는 설정의 ‘공부 방식’에서 켜요.',
  },
  isMac
    ? {
        title: '미리알림과 캘린더를 연결해요',
        mark: '캘린더',
        short: 'Apple 연동',
        description: '연동은 선택이에요. 연결하지 않아도 모든 집중 기록을 사용할 수 있어요.',
        steps: [
          [
            '이 Mac에서 접근 허용하기',
            '왼쪽 아래 ‘설정 및 연동 → Apple 접근 권한 연결’을 누르고 미리알림·캘린더 접근을 허용해 주세요.',
          ],
          [
            '목록을 선택하고 저장하기',
            '기본 미리알림 목록과 캘린더를 선택한 뒤 ‘저장하고 동기화’를 누르세요. ‘프로젝트별 미리알림 연동’에서 별도 목록과 프로젝트도 연결할 수 있어요.',
          ],
          [
            '업무와 일정 연결하기',
            '연결한 미리알림의 제목·메모·마감일·완료 상태는 양방향 반영돼요. 캘린더 일정은 타임라인에 표시되고, 업무 내용의 ‘작업 시간 예약’으로 일정을 만들 수 있어요.',
          ],
        ],
        tip: '각 Mac에서 직접 권한을 허용해야 해요. 집중 기록은 이 Mac에 저장되며, 다른 Mac으로 옮길 때는 설정의 ‘집중 기록 옮기기’를 사용하세요.',
      }
    : // Apple Reminders/Calendar are macOS-only. Windows explains the tray and local records instead.
      {
        title: '창을 닫아도 기록은 이어져요',
        mark: '기록',
        short: '트레이·보관',
        description: '측정은 트레이에서 계속되고, 기록은 이 PC에 저장돼요.',
        steps: [
          [
            '트레이에서 열고 끄기',
            `트레이 아이콘을 누르면 다시 열리고, 우클릭 메뉴의 ‘${__APP_NAME__} 종료’로 완전히 꺼요. 측정 중에 창을 닫으면 미니 타이머가 나타나요.`,
          ],
          [
            '이 PC에 보관하기',
            '‘설정 → 저장 폴더’로 위치를 열 수 있어요. 앱을 종료한 뒤 폴더를 복사하면 백업이 돼요.',
          ],
          [
            '워크스페이스를 나눠 새로 시작하기',
            '왼쪽 위 워크스페이스 이름을 눌러 새로 만들어요. 지난 것은 그대로 남고, ‘설정 → 워크스페이스’에서 내보내거나 지울 수 있어요.',
          ],
          [
            '다른 기기로 옮기기',
            `‘설정 → 집중 기록 옮기기’에서 내보낸 파일을 다른 기기의 ${__APP_NAME__}에서 가져오면 합쳐져요.`,
          ],
        ],
        tip: '트레이 아이콘이 안 보이면 작업 표시줄의 ‘숨겨진 아이콘 표시(∧)’를 확인하세요. Apple 미리알림·캘린더 연동은 macOS 전용이에요.',
      },
];

// A browser is told its own way around: a phone's when the window is a phone's width.
export const guidePages = isWeb ? webGuide(matchMedia('(max-width: 719px)').matches) : desktopPages;

const example = { '--pc': '#4f83cc' } as CSSProperties;

/** The part of the app a page is about, drawn small. The last page has none: it is not on screen. */
function Preview({ index, onDone }: { index: number; onDone: () => void }) {
  if (index === 0)
    return (
      <div className="guide-preview guide-list" aria-hidden="true">
        <p className="pc" style={example}>
          <i />내 프로젝트
          <b>＋</b>
        </p>
        <span>첫 번째 업무</span>
        <span className="done">완료한 업무</span>
      </div>
    );
  // The same small timer the first run lets be tried.
  if (index === 1)
    return (
      <div className="guide-preview guide-stage">
        <WaterStage use="" onDone={onDone} height={140} />
      </div>
    );
  return null;
}

export function GuidePage({ index }: { index: number }) {
  const page = guidePages[index],
    [tried, setTried] = useState(false);
  return (
    <section className="guide-page" aria-label={page.short}>
      <h2 tabIndex={-1}>
        <Marked text={page.title} word={page.mark} />
      </h2>
      <p className="guide-description" aria-live="polite">
        {tried ? '30분을 3초 만에 끝내셨네요.' : page.description}
      </p>
      <Preview index={index} onDone={() => setTried(true)} />
      <ol className="guide-steps">
        {page.steps.map(([title, body], i) => (
          <li key={title}>
            <span className="num">{i + 1}</span>
            <div>
              <h3>{title}</h3>
              <p>{body}</p>
            </div>
          </li>
        ))}
      </ol>
      {page.tip && <p className="guide-tip">{page.tip}</p>}
    </section>
  );
}

export default function UsageGuide() {
  const [page, setPage] = useState(0);
  return (
    <div className="usage-guide">
      <nav className="guide-tabs segmented" aria-label="안내 항목">
        {guidePages.map((item, index) => (
          <button
            type="button"
            key={item.short}
            aria-pressed={page === index}
            onClick={() => setPage(index)}
          >
            {item.short}
          </button>
        ))}
      </nav>
      <GuidePage index={page} key={page} />
      {page < guidePages.length - 1 && (
        <button type="button" className="primary guide-next" onClick={() => setPage(page + 1)}>
          다음: {guidePages[page + 1].short}
        </button>
      )}
    </div>
  );
}
