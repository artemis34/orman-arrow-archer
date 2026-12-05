import { Capacitor } from "@capacitor/core";

/** Native shell integration (Capacitor iOS/Android). Every call is a no-op
 * in a browser, and every plugin failure is swallowed: the game must keep
 * running even if one native feature is missing on a device. */
export const nativeApp = Capacitor.isNativePlatform();
export const nativePlatform = Capacitor.getPlatform();

// Each plugin loads on its own, so one missing plugin never disables the rest.
const plugins = nativeApp
  ? Promise.allSettled([
      import("@capacitor/app"),
      import("@capacitor/haptics"),
      import("@capacitor/splash-screen"),
      import("@capacitor-community/keep-awake"),
    ]).then(([app, haptics, splash, awake]) => ({
      App: app.value?.App,
      Haptics: haptics.value?.Haptics,
      ImpactStyle: haptics.value?.ImpactStyle,
      SplashScreen: splash.value?.SplashScreen,
      KeepAwake: awake.value?.KeepAwake,
    }))
  : null;
const quietly = async (call) => {
  try {
    await call(await plugins);
  } catch {
    /* An optional native feature is unavailable on this device. */
  }
};

/** A short tap on hits. iOS WebViews have no navigator.vibrate. */
export function haptic() {
  if (!nativeApp) {
    navigator.vibrate?.(18);
    return;
  }
  quietly(({ Haptics, ImpactStyle }) =>
    Haptics.impact({ style: ImpactStyle.Light }),
  );
}

/** Keep the screen on during a match; let it sleep in menus. */
export function keepAwake(on) {
  if (nativeApp)
    quietly(({ KeepAwake }) =>
      on ? KeepAwake.keepAwake() : KeepAwake.allowSleep(),
    );
}

/** Hide the launch screen once the first frame is ready. */
export function hideSplash() {
  if (nativeApp) quietly(({ SplashScreen }) => SplashScreen.hide());
}

/** Android back button and app background/foreground events.
 * `onBack` returns true when it handled the press (closed a panel, left a
 * match); otherwise the app is sent to the background instead of closing. */
export function setupNativeShell({ onBack, onBackground }) {
  if (!nativeApp) return;
  quietly(async ({ App }) => {
    await App.addListener("backButton", () => {
      if (!onBack()) App.minimizeApp();
    });
    await App.addListener("appStateChange", ({ isActive }) => {
      if (!isActive) onBackground();
    });
  });
}
