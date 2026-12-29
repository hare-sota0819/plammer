import { useState, type ReactNode } from 'react';
import { Repeat2 } from 'lucide-react';
import { cleanRepeat, repeatText, sameRepeat, weekday } from '../electron/repeat.mjs';
import type { Repeat } from './types';
import DateInput from './DateInput';
import { ChoiceRow, DateRow, Select, type Option } from './PhoneField';
import { usePhone } from './phone';
import { getWeekStart } from './utils';

const NAMES = '일월화수목금토';
const UNITS: [Repeat['every'], string, string][] = [
  ['day', '일', '일마다'],
  ['week', '주', '주마다'],
  ['month', '개월', '개월마다'],
  ['year', '년', '년마다'],
];
const rule = (every: Repeat['every'], more: Partial<Repeat> = {}): Repeat => ({
  every,
  interval: 1,
  until: '',
  ...more,
});
/** The ways offered first for something on `day`: how most things come round. */
function usual(day: string): [string, Repeat][] {
  const name = weekday(day),
    work = name > 0 && name < 6;
  const all: Repeat[] = [
    rule('day'),
    ...(work ? [rule('week', { days: [1, 2, 3, 4, 5] })] : []),
    rule('week', { days: [name] }),
    rule('week', { interval: 2, days: [name] }),
    rule('month'),
    rule('month', { nth: true }),
    rule('year'),
  ];
  return all.map((one) => [JSON.stringify(one), one]);
}

/**
 * How something comes round again: the usual ways in one list, and every other one set by hand
 * under it, with the last day where there is one.
 */
export default function RepeatField({
  value,
  day,
  onChange,
  disabled,
  line,
  none = '안 함',
}: {
  value: Repeat | null;
  /** The day it is on, which the usual ways go by. */
  day: string;
  onChange: (repeat: Repeat | null) => void;
  disabled?: boolean;
  /** Draws one row in the desktop window: its label and what is in it. */
  line: (label: string, children: ReactNode, more?: boolean) => ReactNode;
  none?: string;
}) {
  const phone = usePhone(),
    ways = usual(day),
    plain = value && { ...value, until: '' },
    known = plain && ways.find(([, way]) => sameRepeat(way, plain)),
    [open, setOpen] = useState(false),
    byHand = !!value && (open || !known);
  const until = value?.until || '';
  const choose = (key: string) => {
    if (!key) {
      setOpen(false);
      return onChange(null);
    }
    if (key === 'own') {
      setOpen(true);
      return onChange(value || rule('week', { days: [weekday(day)] }));
    }
    setOpen(false);
    if (key !== 'now') onChange({ ...(JSON.parse(key) as Repeat), until });
  };
  const options: Option[] = [
    { value: '', label: none },
    ...ways.map(([key, way]) => ({ value: key, label: repeatText(way, day) })),
    { value: 'own', label: '직접 정하기' },
  ];
  const chosen = !value ? '' : byHand ? 'own' : known![0];
  const patch = (more: Partial<Repeat>) => {
    const next = { ...value!, ...more };
    if (next.every !== 'week') delete next.days;
    if (next.every !== 'month') delete next.nth;
    onChange(cleanRepeat(next, day));
  };
  const steps = value && (
    <div className="repeat-every num">
      <button
        type="button"
        aria-label="더 자주"
        disabled={disabled || value.interval <= 1}
        onClick={() => patch({ interval: value.interval - 1 })}
      >
        −
      </button>
      <b>{value.interval}</b>
      <button
        type="button"
        aria-label="더 드물게"
        disabled={disabled || value.interval >= 99}
        onClick={() => patch({ interval: value.interval + 1 })}
      >
        +
      </button>
      <Select
        name="반복 단위"
        value={value.every}
        disabled={disabled}
        onChange={(every) => patch({ every: every as Repeat['every'] })}
        options={UNITS.map(([every, , words]) => ({ value: every, label: words }))}
      />
    </div>
  );
  const first = getWeekStart();
  const days = value?.every === 'week' && (
    <div className="repeat-days" role="group" aria-label="반복할 요일">
      {Array.from({ length: 7 }, (_, index) => (index + first) % 7).map((name) => {
        const on = !!value.days?.includes(name);
        return (
          <button
            type="button"
            key={name}
            aria-pressed={on}
            aria-label={`${NAMES[name]}요일`}
            disabled={disabled}
            onClick={() => {
              const next = on ? value.days!.filter((one) => one !== name) : [...value.days!, name];
              if (next.length) patch({ days: next });
            }}
          >
            {NAMES[name]}
          </button>
        );
      })}
    </div>
  );
  const nth = value?.every === 'month' && (
    <div className="segmented repeat-nth" role="group" aria-label="매월 언제">
      {[false, true].map((on) => (
        <button
          type="button"
          key={String(on)}
          aria-pressed={!!value.nth === on}
          disabled={disabled}
          onClick={() => patch({ nth: on })}
        >
          {repeatText(rule('month', { nth: on }), day).replace('매월 ', '')}
        </button>
      ))}
    </div>
  );
  if (phone)
    return (
      <>
        <ChoiceRow
          label="반복"
          title="반복"
          icon={<Repeat2 size={20} />}
          required
          disabled={disabled}
          value={chosen}
          onChange={choose}
          options={
            chosen === 'own'
              ? options.map((option) =>
                  option.value === 'own'
                    ? { ...option, label: repeatText(plain, day), note: '직접' }
                    : option,
                )
              : options
          }
        />
        {byHand && (
          <div className="field repeat-row">
            <span>간격</span>
            {steps}
          </div>
        )}
        {byHand && days && <div className="repeat-row wide">{days}</div>}
        {byHand && nth && <div className="repeat-row wide">{nth}</div>}
        {value && (
          <DateRow
            label="반복 끝나는 날"
            title="반복 끝나는 날"
            empty="계속"
            min={day}
            disabled={disabled}
            value={until}
            onChange={(next) => patch({ until: next })}
          />
        )}
      </>
    );
  return (
    <>
      {line(
        '반복',
        <Select
          name="반복"
          value={chosen}
          disabled={disabled}
          onChange={choose}
          options={options}
        />,
      )}
      {byHand && line('간격', steps, true)}
      {byHand && days && line('', days, true)}
      {byHand && nth && line('', nth, true)}
      {value &&
        line(
          '끝나는 날',
          <DateInput
            label="반복 끝나는 날"
            empty="계속"
            min={day}
            disabled={disabled}
            value={until}
            onChange={(next) => patch({ until: next })}
          />,
          true,
        )}
    </>
  );
}
