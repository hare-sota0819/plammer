import { Fragment } from 'react';
import { Modal } from './ui';
import { isMac } from './platform';

const mod = isMac ? '⌘' : 'Ctrl';
const LISTS: [string, [string, ...string[][]][]][] = [
  [
    '만들기',
    [
      ['새 업무', [mod, 'N']],
      ['새 일정', [mod, 'Shift', 'N']],
      ['선택한 업무 수정', [mod, 'E']],
    ],
  ],
  [
    '찾기와 옮겨 가기',
    [
      ['무엇이든 찾기', [mod, 'K']],
      ['이 화면에서 업무 찾기', [mod, 'F']],
      ['다른 업무로 바꾸기', [mod, 'P']],
      ['오늘 · 달력 · 모든 업무 · 통계 · 아카이브', [mod, '1 – 5']],
      [
        '보던 화면으로 뒤로, 앞으로',
        isMac ? ['⌘', '['] : ['Alt', '←'],
        isMac ? ['⌘', ']'] : ['Alt', '→'],
      ],
      ['프로젝트 목록 여닫기', [mod, 'B']],
      ['글자 크게, 작게, 원래대로', [mod, '+'], [mod, '−'], [mod, '0']],
      ['설정', [mod, ',']],
    ],
  ],
  [
    '하루와 달력에서',
    [
      ['하루, 한 주, 한 달 넘기기', ['←'], ['→']],
      ['오늘로', ['T']],
      ['일정이나 계획을 복제해서 놓기', ['Alt']],
      ['열어 둔 것 삭제', ['Delete']],
    ],
  ],
  [
    '되돌리기',
    [
      ['되돌리기', [mod, 'Z']],
      ['다시 실행', [mod, 'Shift', 'Z']],
    ],
  ],
  [
    '모든 업무에서',
    [
      ['하나씩 더 고르기', [mod, '클릭']],
      ['여기까지 고르기', ['Shift', '클릭']],
      ['모두 고르기', [mod, 'A']],
    ],
  ],
];

/** Every key there is, by what it is for. */
export default function Shortcuts({ close, global }: { close: () => void; global: string[] }) {
  return (
    <Modal title="단축키" size="form" onClose={close}>
      <div className="keys-list">
        {LISTS.map(([name, rows]) => (
          <section key={name}>
            <h3>{name}</h3>
            <dl>
              {rows.map(([label, ...ways]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {ways.map((keys, index) => (
                      <Fragment key={keys.join()}>
                        {index > 0 && <span>/</span>}
                        {keys.map((key) => (
                          <kbd key={key}>{key}</kbd>
                        ))}
                      </Fragment>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        {global.length > 0 && (
          <section>
            <h3>다른 프로그램을 쓰는 중에도</h3>
            <dl>
              {global.map((line) => {
                const [label, keys] = line.split('|');
                return (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      {keys.split('+').map((key) => (
                        <kbd key={key}>{key}</kbd>
                      ))}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        )}
      </div>
    </Modal>
  );
}
