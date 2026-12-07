// The home screen and lock screen widget: one button that opens Jammy listening (jammy://talk).
// iOS doesn't let a widget use the microphone, so a tap always opens the app.

/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: 'widget',
  name: 'JammyWidget',
  displayName: 'Jammy',
  bundleIdentifier: '.widget',
  deploymentTarget: '16.0',
  frameworks: ['SwiftUI', 'WidgetKit'],
  colors: {
    $widgetBackground: '#060912',
    $accent: '#5CC8FF',
  },
};
