import { useEffect, useMemo, useRef, useState } from 'react';
import { arrangeProjects } from './order';
import { usePhone } from './phone';
import { dayRecord, isBlank, type StickerNames } from './sticker-data';
import { drawSticker, STICKERS, type StickerInk, type StickerStyle } from './sticker-draw';
import type { Snapshot } from './types';
import { Modal } from './ui';
import { dayName, errors } from './utils';
import './sticker.css';

const api = window.focusdesk;
/** The designs that are offered, the first one shown to begin with. One alone is not asked about. */
const OFFERED: StickerStyle[] = ['capsule'];
/** Pixels for each of the picture's own units: sharp at the full width of a story. */
const SCALE = 2;

const NAMES: [StickerNames, string][] = [
    ['none', '숨김'],
    ['project', '프로젝트'],
    ['task', '업무'],
  ],
  INKS: [StickerInk, string][] = [
    ['light', '밝게'],
    ['dark', '어둡게'],
  ],
  GROUNDS = [
    ['light', '밝은 사진'],
    ['dark', '어두운 사진'],
    ['clear', '투명'],
  ] as const;

function Pick<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: [T, string][];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="segmented" role="group" aria-label={label}>
        {options.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The picture as large as there is room for it, made smaller well: a page's own shrinking is rough. */
function preview(picture: HTMLCanvasElement, place: HTMLElement) {
  const { clientWidth, clientHeight } = place,
    by = Math.min(clientWidth / picture.width, clientHeight / picture.height),
    canvas = document.createElement('canvas'),
    ink = canvas.getContext('2d')!;
  canvas.width = Math.round(picture.width * by * devicePixelRatio);
  canvas.height = Math.round(picture.height * by * devicePixelRatio);
  canvas.style.aspectRatio = `${picture.width} / ${picture.height}`;
  canvas.style.height = `${Math.round(picture.height * by)}px`;
  ink.imageSmoothingQuality = 'high';
  ink.drawImage(picture, 0, 0, canvas.width, canvas.height);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '스티커 미리보기');
  place.replaceChildren(canvas);
}

/** A day's focus as a picture to lay over a photo: seen on one first, then shared, saved or copied. */
export default function Sticker({
  data,
  now,
  day,
  close,
  toast,
}: {
  data: Snapshot;
  now: number;
  day: string;
  close: () => void;
  toast: (message: string) => void;
}) {
  const phone = usePhone(),
    stage = useRef<HTMLDivElement>(null);
  // Taken once, when it is opened: a running session does not draw it anew every second.
  const [source] = useState(() => ({
      now,
      data: { ...data, projects: arrangeProjects(data.projects, data.settings.projectSort) },
    })),
    [style, setStyle] = useState<StickerStyle>(OFFERED[0]),
    [names, setNames] = useState<StickerNames>('none'),
    [inks, setInks] = useState<Partial<Record<StickerStyle, StickerInk>>>({}),
    [ground, setGround] = useState<(typeof GROUNDS)[number][0]>('light'),
    [made, setMade] = useState<Blob | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const record = useMemo(
      () => dayRecord(source.data, day, source.now, { names }),
      [source, day, names],
    ),
    blank = isBlank(record),
    own = STICKERS.find((one) => one.id === style)?.ink,
    ink = inks[style] || own || 'light',
    fileName = `${__APP_FILE__}-${day}.png`;
  // Made ahead of the press: a browser only shares and copies what is ready when it is asked to.
  useEffect(() => {
    if (blank) return;
    let gone = false;
    setMade(null);
    drawSticker(record, { style, names, ink, scale: SCALE }).then(
      (canvas) => {
        if (gone) return;
        if (stage.current) preview(canvas, stage.current);
        canvas.toBlob((blob) => !gone && setMade(blob), 'image/png');
      },
      (problem) => !gone && setError(errors(problem)),
    );
    return () => {
      gone = true;
    };
  }, [record, style, names, ink, blank]);

  const attempt = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (problem) {
      setError(errors(problem));
    } finally {
      setBusy(false);
    }
  };
  const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
  const save = () =>
      attempt(async () => {
        const saved = await api.command('sticker:save', { day, bytes: await bytesOf(made!) });
        if (saved) toast('스티커를 저장했어요.');
      }),
    copy = () =>
      attempt(async () => {
        await api.command('sticker:copy', { bytes: await bytesOf(made!) });
        toast('스티커를 복사했어요.');
      }),
    share = () => {
      const files = [new File([made!], fileName, { type: 'image/png' })];
      if (!navigator.canShare?.({ files })) return save();
      return attempt(() =>
        navigator.share({ files }).catch((problem: Error) => {
          // Closing the list of apps is no failure.
          if (problem.name !== 'AbortError') throw new Error('공유 창을 열지 못했어요.');
        }),
      );
    };
  const ready = !!made && !busy && !blank;
  return (
    <Modal title="기록 스티커" size="form" className="sticker" onClose={close}>
      <p className="sticker-day">{dayName(day)}</p>
      <div className="sticker-stage" data-ground={blank ? undefined : ground}>
        {blank ? (
          <p>이날은 집중한 기록이 없어요.</p>
        ) : (
          <>
            <div ref={stage} className="sticker-picture" />
            <div className="sticker-grounds" role="group" aria-label="미리보기 배경">
              {GROUNDS.map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  aria-label={name}
                  title={name}
                  aria-pressed={ground === id}
                  data-ground={id}
                  onClick={() => setGround(id)}
                />
              ))}
            </div>
          </>
        )}
      </div>
      {!blank && (
        <div className={phone ? 'field-rows' : 'sticker-rows'}>
          {OFFERED.length > 1 && (
            <Pick
              label="모양"
              options={STICKERS.filter((one) => OFFERED.includes(one.id)).map((one) => [
                one.id,
                one.label,
              ])}
              value={style}
              onChange={setStyle}
            />
          )}
          <Pick label="이름" options={NAMES} value={names} onChange={setNames} />
          {own && (
            <Pick
              label="글자"
              options={INKS}
              value={ink}
              onChange={(next) => setInks({ ...inks, [style]: next })}
            />
          )}
        </div>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        {phone ? (
          <>
            <button type="button" className="secondary" disabled={!ready} onClick={save}>
              이미지 저장
            </button>
            <button type="button" className="primary" disabled={!ready} onClick={share}>
              공유
            </button>
          </>
        ) : (
          <>
            <button type="button" className="secondary" disabled={!ready} onClick={copy}>
              복사
            </button>
            <button type="button" className="primary" disabled={!ready} onClick={save}>
              PNG 저장
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
