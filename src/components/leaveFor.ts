import { navigate, type Screen } from '../useHashRoute';
import { ignoreTaps } from './ignoreTaps';

/**
 * Go to another screen from a button that has a button of the new screen at the same place. The screen
 * changes at once, so the second tap of a double tap would press that one.
 */
export function leaveFor(screen: Screen): void {
  navigate(screen);
  ignoreTaps(); // not in an effect: the cleanup of the old screen would end it at once
}
