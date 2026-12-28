/** Digits only, as many as a number of minutes or hours can need. */
const digits = (text: string, most: number) => text.replace(/\D/g, '').slice(0, most);

/** Hours and minutes, typed: how long something took. */
export function HoursMinutes({
  hours,
  minutes,
  disabled,
  onChange,
}: {
  hours: string;
  minutes: string;
  disabled?: boolean;
  onChange: (value: { hours: string; minutes: string }) => void;
}) {
  return (
    <div className="length-field">
      <input
        aria-label="시간"
        inputMode="numeric"
        placeholder="0"
        value={hours}
        disabled={disabled}
        onChange={(event) => onChange({ hours: digits(event.target.value, 2), minutes })}
      />
      <span>시간</span>
      <input
        aria-label="분"
        inputMode="numeric"
        placeholder="0"
        value={minutes}
        disabled={disabled}
        onChange={(event) => onChange({ hours, minutes: digits(event.target.value, 3) })}
      />
      <span>분</span>
    </div>
  );
}

/** Any number of minutes, beside the usual lengths. */
export function MinutesInput({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <>
      <input
        aria-label="길이 직접 적기 (분)"
        inputMode="numeric"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(digits(event.target.value, 4))}
      />
      <span>분</span>
    </>
  );
}
