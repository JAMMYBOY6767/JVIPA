import AVFoundation
import ExpoModulesCore
import UIKit

/// Jammy Mobile's audio: one place that owns the iOS audio session.
///
/// - Push-to-talk records 16 kHz mono 16-bit PCM (what JARVIS's Whisper takes), whole, and hands it
///   back when the button is released. Nothing is written to disk.
/// - JARVIS's reply arrives as 16-bit PCM pieces; they're queued on an AVAudioPlayerNode.
/// - Your music keeps playing: the session always mixes, and ducks (gets quieter) while we record or
///   speak. When we're done the session is deactivated with notifyOthersOnDeactivation, which
///   brings the music back up.
/// - "headphones" mic mode lets iOS use a Bluetooth headset's mic (it switches the headset to call
///   quality while recording). "phone" mode records with the iPhone's own mic and keeps the
///   headphones in stereo.
///
/// State is touched on the main queue only; the mic tap (audio thread) only appends under a lock.
public final class JammyAudioModule: Module {
  private let session = AVAudioSession.sharedInstance()
  private let recEngine = AVAudioEngine()
  private let micFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!
  private let maxRecordBytes = 16000 * 2 * 35  // the PC refuses anything longer anyway
  private var converter: AVAudioConverter?
  private var recording = false
  private var micMode = "headphones"
  private let recLock = NSLock()
  private var recorded = Data()

  private var playEngine: AVAudioEngine?
  private var player: AVAudioPlayerNode?
  private var playFormat: AVAudioFormat?
  private var playRate: Double = 0
  private var pending = 0
  private var ending = false
  private var generation = 0

  private var observers: [NSObjectProtocol] = []

  public func definition() -> ModuleDefinition {
    Name("JammyAudio")

    Events("onLevel", "onPlaybackDone", "onRouteChange", "onInterruption")

    OnCreate {
      DispatchQueue.main.async { self.observe() }
    }

    OnDestroy {
      self.observers.forEach { NotificationCenter.default.removeObserver($0) }
      self.observers = []
    }

    AsyncFunction("requestMicPermission") { (promise: Promise) in
      if #available(iOS 17.0, *) {
        AVAudioApplication.requestRecordPermission { ok in promise.resolve(ok) }
      } else {
        self.session.requestRecordPermission { ok in promise.resolve(ok) }
      }
    }.runOnQueue(.main)

    AsyncFunction("setMicMode") { (mode: String) in
      self.micMode = mode == "phone" ? "phone" : "headphones"
    }.runOnQueue(.main)

    AsyncFunction("route") { () -> [String: String] in
      return self.describeRoute()
    }.runOnQueue(.main)

    AsyncFunction("startRecording") { () throws in
      try self.startRecording()
    }.runOnQueue(.main)

    // The whole recording, base64 of 16 kHz mono little-endian int16. "" if nothing was recorded.
    AsyncFunction("stopRecording") { () -> String in
      return self.stopRecording()
    }.runOnQueue(.main)

    AsyncFunction("cancelRecording") { () in
      _ = self.stopRecording()
    }.runOnQueue(.main)

    // One piece of JARVIS's reply: little-endian int16 mono at `rate` Hz.
    AsyncFunction("play") { (data: Data, rate: Double) throws in
      try self.play(data, rate: rate)
    }.runOnQueue(.main)

    // No more pieces for this reply: onPlaybackDone fires once what's queued has played.
    AsyncFunction("finishPlayback") { () in
      self.ending = true
      if self.pending == 0 { self.playbackDone() }
    }.runOnQueue(.main)

    AsyncFunction("stopPlayback") { () in
      self.stopPlayback()
    }.runOnQueue(.main)

    // appOnly: open only if an installed app claims the link (iOS universal links). Resolves
    // whether iOS opened it, so the caller can say what really happened.
    AsyncFunction("openURL") { (url: String, appOnly: Bool, promise: Promise) in
      guard let u = URL(string: url) else {
        promise.resolve(false)
        return
      }
      let options: [UIApplication.OpenExternalURLOptionsKey: Any] = appOnly ? [.universalLinksOnly: true] : [:]
      UIApplication.shared.open(u, options: options) { ok in promise.resolve(ok) }
    }.runOnQueue(.main)
  }

  // MARK: recording

  private func startRecording() throws {
    if recording { return }
    if player != nil { stopPlayback() }  // talking over JARVIS interrupts him
    var opts: AVAudioSession.CategoryOptions = [.duckOthers, .defaultToSpeaker]
    if micMode == "headphones" {
      opts.insert(.allowBluetooth)
    } else {
      opts.insert(.allowBluetoothA2DP)
    }
    try session.setCategory(.playAndRecord, mode: .default, options: opts)
    try session.setActive(true)
    if micMode == "phone", let mic = session.availableInputs?.first(where: { $0.portType == .builtInMic }) {
      try? session.setPreferredInput(mic)
    } else {
      try? session.setPreferredInput(nil)
    }
    let input = recEngine.inputNode
    let inFormat = input.outputFormat(forBus: 0)
    guard inFormat.sampleRate > 0, inFormat.channelCount > 0,
          let conv = AVAudioConverter(from: inFormat, to: micFormat) else {
      deactivateIfIdle()
      throw MicUnavailableException()
    }
    converter = conv
    recLock.lock()
    recorded = Data()
    recLock.unlock()
    input.removeTap(onBus: 0)
    input.installTap(onBus: 0, bufferSize: 4096, format: inFormat) { [weak self] buf, _ in
      self?.take(buf)
    }
    recEngine.prepare()
    do {
      try recEngine.start()
    } catch {
      input.removeTap(onBus: 0)
      deactivateIfIdle()
      throw error
    }
    recording = true
  }

  /// Audio thread: convert to 16 kHz mono int16, keep it, report the level for the orb.
  private func take(_ buf: AVAudioPCMBuffer) {
    guard let conv = converter else { return }
    let ratio = micFormat.sampleRate / buf.format.sampleRate
    let capacity = AVAudioFrameCount(Double(buf.frameLength) * ratio + 64)
    guard let out = AVAudioPCMBuffer(pcmFormat: micFormat, frameCapacity: capacity) else { return }
    var fed = false
    var err: NSError?
    conv.convert(to: out, error: &err) { _, status in
      if fed {
        status.pointee = .noDataNow
        return nil
      }
      fed = true
      status.pointee = .haveData
      return buf
    }
    let n = Int(out.frameLength)
    guard err == nil, n > 0, let ch = out.int16ChannelData else { return }
    let samples = ch[0]
    var sum: Float = 0
    for i in 0..<n {
      let v = Float(samples[i]) / 32768
      sum += v * v
    }
    recLock.lock()
    if recorded.count < maxRecordBytes {
      recorded.append(Data(bytes: samples, count: n * 2))
    }
    recLock.unlock()
    sendEvent("onLevel", ["rms": Double((sum / Float(n)).squareRoot())])
  }

  private func stopRecording() -> String {
    guard recording else { return "" }
    recording = false
    recEngine.inputNode.removeTap(onBus: 0)
    recEngine.stop()
    converter = nil
    recLock.lock()
    let data = recorded
    recorded = Data()
    recLock.unlock()
    deactivateIfIdle()
    return data.base64EncodedString()
  }

  // MARK: playback

  private func startPlayer(rate: Double) throws {
    teardownPlayer()
    if !recording {
      try session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
      try session.setActive(true)
    }
    guard let fmt = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false) else {
      throw PlaybackException()
    }
    let engine = AVAudioEngine()
    let node = AVAudioPlayerNode()
    engine.attach(node)
    engine.connect(node, to: engine.mainMixerNode, format: fmt)
    engine.prepare()
    try engine.start()
    playEngine = engine
    player = node
    playFormat = fmt
    playRate = rate
  }

  private func play(_ data: Data, rate: Double) throws {
    if player == nil || playRate != rate {
      try startPlayer(rate: rate)
    }
    guard let node = player, let fmt = playFormat else { return }
    let n = data.count / 2
    guard n > 0, let buf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(n)),
          let dst = buf.floatChannelData?[0] else { return }
    buf.frameLength = AVAudioFrameCount(n)
    data.withUnsafeBytes { raw in
      for i in 0..<n {
        let s = Int16(littleEndian: raw.loadUnaligned(fromByteOffset: i * 2, as: Int16.self))
        dst[i] = Float(s) / 32768
      }
    }
    pending += 1
    let gen = generation
    node.scheduleBuffer(buf) { [weak self] in
      DispatchQueue.main.async { self?.pieceDone(gen) }
    }
    if !node.isPlaying {
      node.play()
    }
  }

  private func pieceDone(_ gen: Int) {
    guard gen == generation else { return }  // from a reply that was stopped
    pending = max(0, pending - 1)
    if pending == 0 && ending {
      playbackDone()
    }
  }

  private func playbackDone() {
    ending = false
    teardownPlayer()
    deactivateIfIdle()
    sendEvent("onPlaybackDone", [:])
  }

  private func stopPlayback() {
    teardownPlayer()
    deactivateIfIdle()
  }

  private func teardownPlayer() {
    generation += 1
    pending = 0
    ending = false
    player?.stop()
    playEngine?.stop()
    player = nil
    playEngine = nil
    playFormat = nil
    playRate = 0
  }

  private func deactivateIfIdle() {
    guard !recording, player == nil else { return }
    // brings the ducked music back up
    try? session.setActive(false, options: .notifyOthersOnDeactivation)
  }

  // MARK: routes and interruptions

  private func describeRoute() -> [String: String] {
    let route = session.currentRoute
    let out = route.outputs.first
    let inp = route.inputs.first
    return [
      "output": out?.portType.rawValue ?? "",
      "outputName": out?.portName ?? "",
      "input": inp?.portType.rawValue ?? "",
      "inputName": inp?.portName ?? "",
    ]
  }

  private func observe() {
    let nc = NotificationCenter.default
    observers.append(nc.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] note in
      guard let self = self else { return }
      let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt ?? 0
      let reason = AVAudioSession.RouteChangeReason(rawValue: raw)
      var body: [String: Any] = self.describeRoute()
      body["lost"] = reason == .oldDeviceUnavailable
      if reason == .oldDeviceUnavailable && self.player != nil {
        self.stopPlayback()  // headphones gone: don't carry on out loud
      }
      self.sendEvent("onRouteChange", body)
    })
    observers.append(nc.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
      guard let self = self else { return }
      let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt ?? 0
      let began = AVAudioSession.InterruptionType(rawValue: raw) == .began
      if began {
        _ = self.stopRecording()
        self.stopPlayback()
      }
      self.sendEvent("onInterruption", ["began": began])
    })
  }
}

final class MicUnavailableException: Exception {
  override var reason: String {
    "The microphone isn't available right now."
  }
}

final class PlaybackException: Exception {
  override var reason: String {
    "Couldn't set up audio playback."
  }
}
