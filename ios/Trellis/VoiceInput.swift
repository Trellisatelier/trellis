import AVFAudio
import Speech
import SwiftUI

/// One native dictation at a time. Only confirmed text crosses into the workspace.
@MainActor @Observable final class VoiceInput {
    enum Phase { case requesting, listening, finishing, stopped }
    var presented = false
    private(set) var phase = Phase.requesting
    private(set) var transcript = ""
    private(set) var problem = ""
    private(set) var settings = false
    private(set) var started = Date()

    private var token: String?
    private var reply: CheckedContinuation<String, Never>?
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var recognition: SFSpeechRecognitionTask?
    private var engine: AVAudioEngine?
    private var timer: Task<Void, Never>?
    private var generation = 0

    func dictate(_ id: String) async -> String {
        guard !id.isEmpty, reply == nil else { return "" }
        phase = .requesting
        problem = ""
        transcript = ""
        settings = false
        token = id
        return await withCheckedContinuation { continuation in
            reply = continuation
            presented = true
        }
    }

    func cancel(_ id: String) {
        if token == id { dismiss() }
    }

    func dismiss(insert: Bool = false) {
        reset()
        presented = false
        token = nil
        reply?.resume(returning: insert ? transcript : "")
        reply = nil
        transcript = ""
    }

    func start() async {
        guard presented, reply != nil, phase == .requesting || phase == .stopped else { return }
        reset()
        let ticket = generation
        phase = .requesting
        problem = ""
        settings = false
        transcript = ""
        let permission = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { @Sendable status in continuation.resume(returning: status) }
        }
        guard ticket == generation else { return }
        guard permission == .authorized else {
            settings = permission == .denied
            stop("Allow speech recognition for Trellis Companion in Settings, or use the keyboard.")
            return
        }
        guard let recognizer = SFSpeechRecognizer(), recognizer.supportsOnDeviceRecognition else {
            stop("On-device speech recognition is unavailable for this language. Try keyboard dictation instead.")
            return
        }
        let microphone = await AVAudioApplication.requestRecordPermission()
        guard ticket == generation else { return }
        guard microphone else {
            settings = true
            stop("Allow microphone access for Trellis Companion in Settings to dictate.")
            return
        }
        guard recognizer.isAvailable else { stop("Speech recognition is unavailable. Try again later."); return }

        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.record, mode: .measurement)
            try session.setActive(true)
            let engine = AVAudioEngine()
            self.engine = engine
            let input = engine.inputNode
            let format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else { stop("No microphone is available."); return }
            let request = SFSpeechAudioBufferRecognitionRequest()
            request.requiresOnDeviceRecognition = true
            request.shouldReportPartialResults = true
            request.addsPunctuation = true
            self.request = request
            self.recognizer = recognizer
            input.installTap(onBus: 0, bufferSize: 1024, format: format, block: Self.audioTap(request))
            recognition = recognizer.recognitionTask(with: request) { @Sendable [weak self] result, error in
                let words = result?.bestTranscription.formattedString
                let final = result?.isFinal == true || error != nil
                Task { @MainActor in
                    guard let self, self.generation == ticket else { return }
                    if let words, !words.isEmpty { self.transcript = words }
                    if final { self.stop() }
                }
            }
            engine.prepare()
            try engine.start()
            started = Date()
            phase = .listening
            timer = Task { [weak self] in
                try? await Task.sleep(for: .seconds(300))
                if !Task.isCancelled { self?.finish() }
            }
        } catch {
            stop("Couldn’t start the microphone. Check your audio connection and try again.")
        }
    }

    // The audio render callback runs outside the main actor and must consume each buffer immediately.
    nonisolated private static func audioTap(_ request: SFSpeechAudioBufferRecognitionRequest) -> AVAudioNodeTapBlock {
        { buffer, _ in request.append(buffer) }
    }

    func finish() {
        guard phase == .listening else { return }
        phase = .finishing
        releaseMicrophone()
        request?.endAudio()
        timer?.cancel()
        timer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { self?.stop() }
        }
    }

    private func stop(_ message: String = "") {
        reset()
        problem = message.isEmpty && transcript.isEmpty ? "No words were heard. Try speaking closer to the microphone." : message
        phase = .stopped
    }

    private func releaseMicrophone() {
        guard let engine else { return }
        if request != nil { engine.inputNode.removeTap(onBus: 0) }
        engine.stop()
        self.engine = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func reset() {
        generation += 1
        timer?.cancel()
        timer = nil
        releaseMicrophone()
        recognition?.cancel()
        recognition = nil
        request = nil
        recognizer = nil
    }
}

struct DictationSheet: View {
    let voice: VoiceInput

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                switch voice.phase {
                case .requesting: ProgressView("Preparing microphone…")
                case .listening:
                    HStack {
                        Image(systemName: "waveform").foregroundStyle(.red).symbolEffect(.variableColor.iterative)
                        Text("Listening").bold()
                        Text(voice.started, style: .timer).monospacedDigit().fixedSize()
                    }
                case .finishing: ProgressView("Finishing…")
                case .stopped:
                    if !voice.problem.isEmpty { Text(voice.problem).multilineTextAlignment(.center) }
                    else { Text("Review your words").font(.headline) }
                }
                ScrollViewReader { proxy in
                    ScrollView {
                        Text(voice.transcript.isEmpty ? "Your words will appear here." : voice.transcript)
                            .foregroundStyle(voice.transcript.isEmpty ? .secondary : .primary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        Color.clear.frame(height: 1).id("end")
                    }.onChange(of: voice.transcript) { proxy.scrollTo("end", anchor: .bottom) }
                }
                HStack {
                    if voice.phase == .listening {
                        Button("Done speaking", systemImage: "stop.fill") { voice.finish() }.buttonStyle(.borderedProminent)
                    } else if voice.phase == .stopped {
                        if voice.settings {
                            Button("Open Settings") {
                                voice.dismiss()
                                UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!)
                            }
                        } else {
                            Button("Try again") { Task { await voice.start() } }.buttonStyle(.bordered)
                        }
                        if !voice.transcript.isEmpty {
                            Button("Insert text") { voice.dismiss(insert: true) }.buttonStyle(.borderedProminent)
                        }
                    }
                }.controlSize(.large)
            }
            .padding()
            .navigationTitle("Voice input")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { voice.dismiss() } } }
            .task { await voice.start() }
            .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.interruptionNotification)) { _ in
                voice.finish()
            }
        }
    }
}
