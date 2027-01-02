import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ignoreTaps } from './ignoreTaps';

const pressed = vi.fn();
let button: HTMLButtonElement;
let start: number;
let stop: () => void;

beforeEach(() => {
  pressed.mockClear();
  button = document.createElement('button');
  button.addEventListener('click', pressed);
  document.body.append(button);
  start = new Event('now').timeStamp;
  stop = ignoreTaps();
});

afterEach(() => {
  stop();
  button.remove();
});

/** Send a click now, from a touch `late` ms after the start. `detail` 0 is a key press. */
function tap(late: number, detail = 1) {
  const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail });
  Object.defineProperty(click, 'timeStamp', { value: start + late });
  button.dispatchEvent(click);
}

it('ignores a second tap, and takes a later one', () => {
  tap(300);
  expect(pressed).not.toHaveBeenCalled();
  tap(600);
  expect(pressed).toHaveBeenCalledOnce();
});

it('takes a key press at once', () => {
  tap(50, 0);
  expect(pressed).toHaveBeenCalledOnce();
});

it('ignores a second tap that waited while a slow phone drew the new page', async () => {
  await new Promise((resolve) => setTimeout(resolve, 500));
  tap(150);
  expect(pressed).not.toHaveBeenCalled();
});
