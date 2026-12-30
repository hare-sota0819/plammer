import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Copy,
  FolderInput,
  Download,
  FolderPlus,
  LayoutTemplate,
  Link,
  Flag,
  Hourglass,
  ListMinus,
  ListPlus,
  Pencil,
  Play,
  Plus,
  Save,
  Scissors,
  Sunrise,
  Target,
  Timer,
  Trash2,
  Undo2,
} from 'lucide-react';
import { OVERLAY, placeInWindow, swallowTap } from './overlay';
import { useDimmed, usePhone, usePullDown, useSlideOut } from './phone';

// On a phone a line of a menu starts with a small picture of what it does. The first that fits
// the line's words is the one drawn.
const ICONS: [RegExp, ReactNode][] = [
  [/삭제|지우기|비우기/, <Trash2 />],
  [/^길이/, <Hourglass />],
  [/^중요도/, <Flag />],
  [/복제/, <Copy />],
  [/프로젝트로/, <FolderInput />],
  [/새 목표/, <Target />],
  [/새 일정/, <CalendarDays />],
  [/보관 해제|되살리/, <ArchiveRestore />],
  [/보관/, <Archive />],
  [/완료 취소/, <Undo2 />],
  [/완료/, <CircleCheck />],
  [/바로 시작/, <Play />],
  [/큐에서 빼기/, <ListMinus />],
  [/큐|새 업무|업무 추가/, <ListPlus />],
  [/시간 계획/, <CalendarClock />],
  [/집중 기록 추가/, <Timer />],
  [/새 프로젝트/, <FolderPlus />],
  [/계획 열기|날짜 정하기|마감일/, <CalendarDays />],
  [/위로/, <ArrowUp />],
  [/아래로/, <ArrowDown />],
  [/미루기/, <Sunrise />],
  [/구성 저장/, <Save />],
  [/구성 불러오기/, <LayoutTemplate />],
  [/구성 링크/, <Link />],
  [/내보내기/, <Download />],
  [/나누기/, <Scissors />],
  [/수정|바꾸기|고치기|이름 붙이기/, <Pencil />],
  [/^새 |추가/, <Plus />],
  [/열기/, <ArrowUpRight />],
];
const picture = (label: string) => ICONS.find(([words]) => words.test(label))?.[1];

/** One line of a menu. `null` draws a dividing line; `heading` names the group below it. */
export type MenuEntry =
  | {
      label: string;
      onSelect?: () => void;
      /** Another list, beside this one, to choose from. */
      more?: MenuEntry[];
      disabled?: boolean;
      /** A dot of this colour before the words: a project. */
      color?: string;
      /** What stands before the words instead: a workspace's mark. */
      mark?: ReactNode;
      /** A second, quieter line. */
      note?: string;
      /** The keys that do the same. */
      keys?: string;
      /** Draws a tick, for choices where one of several is in force. */
      checked?: boolean;
      /** Deletes something: drawn in red. */
      danger?: boolean;
    }
  | { heading: string }
  | null;
export type MenuState = { x: number; y: number; label: string; items: MenuEntry[] };

/** Where a menu opens for a right-click, or under the element when it was asked for by keyboard. */
export function menuPoint(event: MouseEvent) {
  if (event.clientX || event.clientY) return { x: event.clientX, y: event.clientY };
  const rect = event.currentTarget.getBoundingClientRect();
  return { x: rect.left + 24, y: rect.bottom };
}

type Choice = Exclude<MenuEntry, { heading: string } | null>;

export default function ContextMenu({ menu, close }: { menu: MenuState; close: () => void }) {
  const box = useRef<HTMLDivElement>(null),
    phone = usePhone(),
    // The list opened out of one of the lines, and that line.
    [open, setOpen] = useState<{ entry: Choice; at: HTMLElement; byKey: boolean } | null>(null),
    rest = useRef(0);
  usePullDown(box, box, close, phone);
  useSlideOut(box, phone);
  useDimmed(phone);
  useLayoutEffect(() => {
    const panel = box.current;
    if (!panel) return;
    const before = document.activeElement as HTMLElement | null;
    panel.showPopover?.();
    const at = placeInWindow(
      { width: panel.offsetWidth, height: panel.offsetHeight },
      { left: menu.x, top: menu.y },
    );
    panel.style.left = `${at.left}px`;
    panel.style.top = `${at.top}px`;
    panel.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
    const outside = (event: Event) => {
      if (panel.contains(event.target as Node)) return;
      close();
      // On a phone the page behind is dimmed: that tap only puts the menu away.
      if (phone) swallowTap();
    };
    // The page moving under a menu leaves it pointing at nothing; its own lines may be scrolled.
    const scrolled = (event: Event) => {
      if (!phone && !(event.target instanceof Node && panel.contains(event.target))) close();
    };
    const resized = () => {
      if (!phone) close();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', resized);
    window.addEventListener('blur', close);
    return () => {
      clearTimeout(rest.current);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', resized);
      window.removeEventListener('blur', close);
      // Back to where the keyboard was, unless something else has taken the focus meanwhile.
      if (!document.activeElement || document.activeElement === document.body) before?.focus?.();
    };
  }, [menu]);
  const keys = (event: KeyboardEvent) => {
    const at = document.activeElement as HTMLElement,
      list = at.closest<HTMLElement>('[role="menu"]') || box.current!,
      inner = list !== box.current;
    if (event.key === 'Escape' || event.key === 'Tab' || (event.key === 'ArrowLeft' && open)) {
      event.preventDefault();
      event.stopPropagation();
      // The list beside it goes first, and the caret back to the line it came from.
      if (!open || event.key === 'Tab') return close();
      const { at: line } = open;
      setOpen(null);
      return line.focus();
    }
    if (event.key === 'ArrowRight' && !inner && at.getAttribute('aria-haspopup')) {
      event.preventDefault();
      return at.click();
    }
    const buttons = [...list.querySelectorAll<HTMLElement>('button:not(:disabled)')].filter(
      (button) => button.closest('[role="menu"]') === list,
    );
    const index = buttons.indexOf(at);
    const next =
      event.key === 'ArrowDown'
        ? buttons[(index + 1) % buttons.length]
        : event.key === 'ArrowUp'
          ? buttons[(index - 1 + buttons.length) % buttons.length]
          : event.key === 'Home'
            ? buttons[0]
            : event.key === 'End'
              ? buttons.at(-1)
              : null;
    if (!next) return;
    event.preventDefault();
    next.focus();
  };
  const line = (item: Choice, index: number, inner: boolean) => (
    <button
      type="button"
      key={index}
      className={
        [
          item.danger && 'danger',
          item.note && 'tall',
          !inner && open?.entry === item && 'open',
          item.color && 'pc',
        ]
          .filter(Boolean)
          .join(' ') || undefined
      }
      style={item.color ? ({ '--pc': item.color } as CSSProperties) : undefined}
      role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={item.checked}
      aria-haspopup={item.more ? 'menu' : undefined}
      aria-expanded={item.more ? open?.entry === item : undefined}
      disabled={item.disabled}
      onPointerEnter={(event) => {
        if (phone || inner || event.pointerType !== 'mouse') return;
        // Resting on a line opens its list, and leaving for another puts it away, but not while the
        // pointer only crosses a line on its way there.
        const at = event.currentTarget;
        clearTimeout(rest.current);
        rest.current = window.setTimeout(
          () => setOpen(item.more ? { entry: item, at, byKey: false } : null),
          open ? 180 : 110,
        );
      }}
      onClick={(event) => {
        clearTimeout(rest.current);
        // Pressed with the keys, a click comes from no place on the screen.
        if (item.more)
          return setOpen({ entry: item, at: event.currentTarget, byKey: !event.detail });
        close();
        item.onSelect?.();
      }}
    >
      {phone && (item.checked === undefined || item.mark) ? (
        <i className="menu-picture" aria-hidden="true">
          {item.mark || (item.color ? <b className="menu-dot" /> : picture(item.label))}
        </i>
      ) : (
        <i>{item.checked ? phone ? <Check /> : '✓' : ''}</i>
      )}
      {!phone && item.mark}
      {!(phone && item.checked === undefined) && item.color && <b className="menu-dot" />}
      <span>
        {item.label}
        {item.note && <small>{item.note}</small>}
      </span>
      {phone && item.mark && item.checked && <Check className="menu-tick" aria-hidden="true" />}
      {item.keys && !phone && <kbd>{item.keys}</kbd>}
      {item.more && <ChevronRight className="menu-go" aria-hidden="true" />}
    </button>
  );
  const lines = (items: MenuEntry[], inner = false) =>
    items.map((item, index) =>
      item === null ? (
        <hr key={index} />
      ) : 'heading' in item ? (
        <small key={index}>{item.heading}</small>
      ) : (
        line(item, index, inner)
      ),
    );
  // A phone goes on to the next list in the same sheet; a window opens it beside the line.
  const shown = phone && open ? open.entry.more! : menu.items;
  return (
    <div
      ref={box}
      popover="manual"
      className="context-menu"
      role="menu"
      aria-label={menu.label}
      onKeyDown={keys}
      onContextMenu={(event) => event.preventDefault()}
      {...{ [OVERLAY]: '' }}
    >
      {/* A phone's menu comes up as a sheet, away from what it is for: it says what that is. */}
      {phone && open ? (
        <button type="button" className="menu-title menu-back" onClick={() => setOpen(null)}>
          <ChevronLeft aria-hidden="true" />
          {open.entry.label}
        </button>
      ) : (
        <p className="menu-title" aria-hidden="true">
          {menu.label}
        </p>
      )}
      {phone
        ? // A phone draws each group between the dividing lines as a block of its own.
          groups(shown).map((items, group) => (
            <div className="menu-group" key={`${open ? 'in' : ''}${group}`}>
              {lines(items, !!open)}
            </div>
          ))
        : lines(menu.items)}
      {!phone && open && (
        <Beside
          key={open.entry.label}
          at={open.at}
          label={open.entry.label}
          byKey={open.byKey}
          enter={() => clearTimeout(rest.current)}
        >
          {lines(open.entry.more!, true)}
        </Beside>
      )}
    </div>
  );
}

/** The list that belongs to one line of a menu, next to that line. */
function Beside({
  at,
  label,
  byKey,
  enter,
  children,
}: {
  at: HTMLElement;
  label: string;
  byKey: boolean;
  enter: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = box.current;
    if (!panel) return;
    panel.showPopover?.();
    const line = at.getBoundingClientRect(),
      right = line.right + 2,
      room = right + panel.offsetWidth <= innerWidth - 8;
    panel.style.left = `${room ? right : Math.max(8, line.left - 2 - panel.offsetWidth)}px`;
    panel.style.top = `${Math.max(40, Math.min(line.top - 6, innerHeight - 8 - panel.offsetHeight))}px`;
    if (byKey) panel.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
  }, [at]);
  return (
    <div
      ref={box}
      popover="manual"
      className="context-menu beside"
      role="menu"
      aria-label={label}
      onPointerEnter={enter}
    >
      {children}
    </div>
  );
}

/** The entries between dividing lines, each run as its own list. */
function groups(items: MenuEntry[]) {
  const out: MenuEntry[][] = [[]];
  for (const item of items) item === null ? out.push([]) : out.at(-1)!.push(item);
  return out.filter((group) => group.length);
}
