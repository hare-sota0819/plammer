import { useState, type CSSProperties } from 'react';
import { isMac } from './platform';
import { isWeb } from './phone';
import { webGuide } from './WebGuide';
import { Marked } from './ui';
import { WaterStage } from './WelcomeStage';

const mod = isMac ? '⌘' : 'Ctrl+';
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
        isMac
          ? '오른쪽 목록에서 + 버튼을 누르면 시간표에 놓여요.'
          : '업무를 시간표로 끌어다 놓거나 오른쪽 목록의 + 버튼을 누르면 캡슐로 놓여요. 끌면 옮겨지고, 아래 끝을 끌면 길이가 바뀌어요.',
      ],
      [
        '매주 하는 일은 반복으로',
        '업무에 마감일을 정하고 ‘반복’을 고르면, 끝낼 때마다 다음 차례로 넘어가요.',
      ],
      [
        '끝내고 치우기',
        `동그라미를 누르면 완료예요. 우클릭하면 미루기, 옮기기, 삭제가 나와요. 잘못했으면 ${mod}Z로 되돌리고, 삭제한 것은 아카이브에 30일 동안 남아요.`,
      ],
      [
        '잘 짠 프로젝트는 링크로',
        '프로젝트를 우클릭해 ‘구성 링크 보내기’를 누르면 업무와 단계가 링크 하나에 담겨요. 받은 링크는 새 프로젝트 창의 ‘링크로 받기’에 붙여 넣어요.',
      ],
    ],
    tip: `${mod}K를 누르면 업무, 일정, 기록을 한 칸에서 찾아요. 단축키는 ${mod}/로 모두 볼 수 있어요.`,
  },
  {
    title: '일정은 달력에서 바로 넣어요',
    mark: '일정',
    short: '일정',
    description: 'Google 캘린더를 연결하지 않아도 돼요.',
    steps: [
      [
        '빈 날 누르기',
        '달력의 빈 날이나 주 보기의 빈 시간을 누르면 적는 칸이 떠요. 며칠에 걸친 일은 그만큼 끌면 돼요.',
      ],
      [
        '매주 듣는 수업은 반복으로',
        '‘반복’에서 요일과 끝나는 날을 정해요. 고치거나 삭제할 때 이 일정만인지, 이후 모두인지 물어봐요.',
      ],
      [
        '수업을 들으며 집중하기',
        '하루 화면에서 지금 일정의 시작 버튼을 누르면 일정이 끝날 때까지 재고, 그 캡슐이 차올라요. 기록은 실제로 시작하고 끝낸 시각으로 남아요. 그 시간에 다른 업무를 해도 일정 안에 같이 적혀요.',
      ],
      [
        '색과 프로젝트 정하기',
        '일정을 열어 색을 고르세요. +를 누르면 아무 색이나 돼요. 프로젝트를 정하면 집중한 시간이 그 프로젝트에 더해져요.',
      ],
      [
        'Google 캘린더와 함께 쓰기',
        '설정에서 연결하면 Google 일정도 여기서 만들고 고치고 삭제할 수 있어요. 계정은 여러 개도 돼요.',
      ],
    ],
    tip: '끌면 다른 날로 옮겨지고, Alt를 누른 채 놓으면 하나 더 생겨요. 얼마나 전에 알릴지는 설정의 ‘알림’에서 정해요.',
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
      [
        '이름은 나중에',
        '업무를 안 골라도 바로 잴 수 있어요. 끝난 뒤 쪽지에서 무엇을 했는지 적거나, 하루 화면의 ‘이름 없는 기록’에서 한꺼번에 적어요. 여러 일을 했으면 기록 메뉴의 ‘둘로 나누기’로 나눠요.',
      ],
      ['재는 방법 두 가지', '뽀모도로는 정한 시간만큼 줄어들고, 자율 측정은 멈출 때까지 늘어나요.'],
      [
        '잘못 멈췄거나 깜빡했을 때',
        '끝난 뒤 나오는 쪽지의 ‘이어서 재기’로 이어 재고, 안 잰 시간은 시간표 위 ‘기록 추가’로 넣어요.',
      ],
      [
        '기록 꺼내 쓰기',
        '하루 화면 날짜 옆 스티커 버튼은 그날 집중한 시간을 사진 위에 얹는 그림으로 만들어요. 통계의 ‘주간보고 초안’은 한 주를 프로젝트별 글로 적어 줘요.',
      ],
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
function Preview({ about, onDone }: { about: string; onDone: () => void }) {
  if (about === '프로젝트')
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
  if (about === '일정')
    return (
      <div className="guide-preview guide-week" aria-hidden="true">
        {['월', '화', '수', '목', '금', '토', '일'].map((name, index) => (
          <p key={name}>
            {name}
            <b>{index + 4}</b>
            {(index === 1 || index === 3) && <span>화학</span>}
          </p>
        ))}
        <i>시험 기간</i>
      </div>
    );
  // The same small timer the first run lets be tried.
  if (about === '시간 측정')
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
      <Preview about={page.short} onDone={() => setTried(true)} />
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
