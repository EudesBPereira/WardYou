import { router } from "expo-router";

/**
 * Opens a tab screen from anywhere without stacking a second copy of the tabs.
 *
 * expo-router needs a different call depending on where the person is: with a
 * detail screen on top, `navigate` pushes ANOTHER tab navigator (two SOS screens,
 * two alarms, two PINs), so we go back with `dismissTo`; already inside the tabs,
 * `dismissTo` is silently ignored and only `navigate` switches tabs.
 */
let insideTabs = false;

/** AuthGate reports the first segment of the current route. */
export function noteCurrentRoute(firstSegment: string | undefined): void {
  insideTabs = firstSegment === "(tabs)";
}

export function openTab(href: string | { pathname: string; params: Record<string, string> }): void {
  if (insideTabs) router.navigate(href as never);
  else router.dismissTo(href as never);
}
