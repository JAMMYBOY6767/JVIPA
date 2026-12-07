// "Talk to JARVIS": the orb on the home screen, a small button on the lock screen. Tapping either
// opens jammy://talk, and Jammy starts listening. Nothing here talks to the PC or the microphone.

import SwiftUI
import WidgetKit

private let talkURL = URL(string: "jammy://talk")!
private let night = Color(red: 6 / 255, green: 9 / 255, blue: 18 / 255)
private let core = Color(red: 92 / 255, green: 200 / 255, blue: 255 / 255)
private let glow = Color(red: 31 / 255, green: 111 / 255, blue: 168 / 255)

struct TalkEntry: TimelineEntry {
  let date: Date
}

/// The widget never changes, so it has one entry and never asks to be refreshed.
struct TalkProvider: TimelineProvider {
  func placeholder(in context: Context) -> TalkEntry { TalkEntry(date: Date()) }

  func getSnapshot(in context: Context, completion: @escaping (TalkEntry) -> Void) {
    completion(TalkEntry(date: Date()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<TalkEntry>) -> Void) {
    completion(Timeline(entries: [TalkEntry(date: Date())], policy: .never))
  }
}

struct Orb: View {
  var body: some View {
    ZStack {
      Circle()
        .fill(RadialGradient(colors: [glow.opacity(0.6), glow.opacity(0)], center: .center,
                             startRadius: 0, endRadius: 46))
      Circle()
        .fill(RadialGradient(colors: [Color.white, core, glow], center: .center, startRadius: 1, endRadius: 24))
        .frame(width: 44, height: 44)
    }
  }
}

struct TalkView: View {
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: "waveform").font(.system(size: 22, weight: .semibold))
      }
      .widgetURL(talkURL)
      .accessibilityLabel("Talk to JARVIS")
      .widgetBackground(Color.clear)
    case .accessoryRectangular:
      HStack(spacing: 6) {
        Image(systemName: "waveform")
        Text("Talk to JARVIS").font(.headline)
      }
      .widgetURL(talkURL)
      .widgetBackground(Color.clear)
    default:
      VStack(spacing: 8) {
        Orb().frame(width: 86, height: 86)
        Text("Talk to JARVIS")
          .font(.system(size: 14, weight: .semibold))
          .foregroundColor(Color(white: 0.9))
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .widgetURL(talkURL)
      .accessibilityLabel("Talk to JARVIS")
      .widgetBackground(night)
    }
  }
}

extension View {
  /// iOS 17 asks widgets for their background this way; iOS 16 takes a plain one.
  @ViewBuilder func widgetBackground(_ color: Color) -> some View {
    if #available(iOSApplicationExtension 17.0, *) {
      containerBackground(color, for: .widget)
    } else {
      background(color)
    }
  }
}

struct TalkWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "JammyTalk", provider: TalkProvider()) { _ in
      TalkView()
    }
    .configurationDisplayName("Talk to JARVIS")
    .description("Opens Jammy listening. Speak, then pause, and it sends.")
    .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular])
  }
}

@main
struct JammyWidgets: WidgetBundle {
  var body: some Widget {
    TalkWidget()
  }
}
