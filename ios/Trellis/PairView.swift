import SwiftUI
import VisionKit
import AVFoundation

struct Mark: View {
    var body: some View {
        Canvas { context, size in
            context.scaleBy(x: size.width / 36, y: size.height / 36)
            func strands(_ lines: [[CGFloat]], _ color: Color) {
                var path = Path()
                for l in lines {
                    path.move(to: CGPoint(x: l[0], y: l[1]))
                    path.addLine(to: CGPoint(x: l[2], y: l[3]))
                }
                context.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: 4.6, lineCap: .round))
            }
            strands([[3,12,24,33],[12,3,33,24],[3,24,12,33],[24,3,33,12]], .thread.opacity(0.48))
            strands([[3,12,12,3],[3,24,24,3],[12,33,33,12],[24,33,33,24]], .thread)
        }
        .accessibilityHidden(true)
    }
}

private struct PairGraphic: View {
    var body: some View {
        ZStack {
            ForEach(0..<3) { i in
                Circle().stroke(Color.thread.opacity(0.16), style: StrokeStyle(lineWidth: 1, dash: i == 2 ? [4, 5] : []))
                    .frame(width: CGFloat(156 + 46 * i))
            }
            ZStack(alignment: .bottom) {
                RoundedRectangle(cornerRadius: 4).fill(.secondary.opacity(0.5)).frame(width: 44, height: 31)
                Capsule().frame(width: 68, height: 5)
                RoundedRectangle(cornerRadius: 13).fill(.background)
                    .overlay { RoundedRectangle(cornerRadius: 13).strokeBorder(lineWidth: 6) }
                    .overlay { Mark().frame(width: 54, height: 54) }
                    .frame(width: 174, height: 112).padding(.bottom, 22)
            }.offset(x: -14, y: -4)
            RoundedRectangle(cornerRadius: 12).fill(Color.thread)
                .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(.background, lineWidth: 3) }
                .overlay { Image(systemName: "checkmark.circle.fill").font(.system(size: 25)).foregroundStyle(.background) }
                .overlay(alignment: .bottom) { Capsule().fill(.background).frame(width: 19, height: 3).padding(8) }
                .frame(width: 58, height: 104).rotationEffect(.degrees(8)).offset(x: 72, y: 30)
        }
        .frame(height: 250)
        .background(RadialGradient(colors: [Color.thread.opacity(0.19), .clear], center: .center, startRadius: 0, endRadius: 145))
        .accessibilityHidden(true)
    }
}

struct PairView: View {
    @Environment(Session.self) private var session
    @Environment(\.colorScheme) private var scheme
    @State private var cameraError = false
    @State private var scanning = false
    @State private var pending: String?
    @State private var confirmation = false
    @State private var address = ""
    @State private var device = UIDevice.current.model
    private var tablet: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                HStack(spacing: 9) {
                    Mark().frame(width: 28, height: 28)
                    Text("Trellis Companion").font(.title2.bold())
                }.padding(.bottom, 30)
                PairGraphic()
                Text("Connect your Mac").font(.largeTitle.bold()).padding(.top, 25)
                Text("Follow your projects, review drafts and chat with the coordinator from your \(tablet ? "iPad" : "iPhone").")
                    .foregroundStyle(.secondary).padding(.top, 10)
                VStack(alignment: .leading, spacing: 15) {
                    instruction(1, "On your Mac, open **Trellis → Settings → Devices**.")
                    instruction(2, "Choose **Add a device**, then **iOS app**.")
                }
                .padding(18).frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.thread.opacity(0.06), in: RoundedRectangle(cornerRadius: 20))
                .padding(.vertical, 28)
                if session.phase == .pairing {
                    ProgressView("Pairing with your Mac…").padding()
                } else {
                    Button { Task { await scan() } } label: {
                        Label("Scan QR code", systemImage: "qrcode.viewfinder").font(.headline)
                            .foregroundStyle(scheme == .dark ? Color.black : .white)
                            .frame(maxWidth: .infinity).padding(.vertical, 6)
                    }.buttonStyle(.borderedProminent).controlSize(.large)
                    HStack {
                        PasteButton(payloadType: String.self) { if let link = $0.first { review(link) } }
                            .buttonStyle(.bordered)
                        Text("a pairing link").foregroundStyle(.secondary)
                    }.padding(.top, 18)
                    CompanionUpdateLink().padding(.top, 24)
                    Link("Privacy Policy", destination: CompanionUpdates.privacy).frame(minHeight: 44)
                }
            }
            .multilineTextAlignment(.center).frame(maxWidth: 410).padding(24)
            .frame(maxWidth: .infinity)
        }
        .scrollBounceBehavior(.basedOnSize)
        .modifier(CenterShortContent())
        .fullScreenCover(isPresented: $scanning, onDismiss: {
            if cameraError {
                cameraError = false
                session.alert = "The camera stopped scanning. Try again or paste a pairing link."
            } else if let pending { review(pending) }
        }) {
            NavigationStack {
                Scanner { link in
                    cameraError = link == nil
                    pending = link
                    scanning = false
                }
                .ignoresSafeArea(edges: .bottom)
                .navigationTitle("Scan the code on your Mac")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("Cancel") { scanning = false } }
            }
        }
        .sheet(isPresented: $confirmation, onDismiss: { pending = nil }) {
            NavigationStack {
                Form {
                    Section("Mac address") { Label(address, systemImage: "desktopcomputer") }
                    Section("This device") { TextField("Device name", text: $device) }
                    Section {
                        Button("Pair with this Mac") {
                            guard let link = pending else { return }
                            confirmation = false
                            Task { await session.pair(link, name: device.trimmingCharacters(in: .whitespacesAndNewlines), tablet: tablet) }
                        }.disabled(device.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    } footer: { Text("Only pair using a code you generated on your own Mac. This device will be able to read and control your projects.") }
                }
                .navigationTitle("Confirm pairing").navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("Cancel") { confirmation = false } }
            }.presentationDetents([.medium, .large])
        }
    }

    private func instruction(_ number: Int, _ text: LocalizedStringKey) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text("\(number)").font(.subheadline.bold()).foregroundStyle(Color.thread)
                .frame(width: 26, height: 26).background(Color.thread.opacity(0.12), in: Circle())
            Text(text).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
        }
    }

    private func review(_ text: String) {
        do {
            let invite = try Invitation(text)
            pending = text
            address = invite.routes.first?.host ?? ""
            confirmation = true
        } catch { pending = nil; session.alert = error.localizedDescription }
    }

    private func scan() async {
        guard DataScannerViewController.isSupported, await AVCaptureDevice.requestAccess(for: .video),
              DataScannerViewController.isAvailable else {
            session.alert = "Camera scanning is unavailable. Allow camera access in Settings or paste an iOS pairing link."
            return
        }
        scanning = true
    }
}

private struct Scanner: UIViewControllerRepresentable {
    let finish: (String?) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(finish) }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let camera = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], isHighlightingEnabled: true)
        camera.delegate = context.coordinator
        do { try camera.startScanning() }
        catch { Task { finish(nil) } }
        return camera
    }
    func updateUIViewController(_ camera: DataScannerViewController, context: Context) {}
    static func dismantleUIViewController(_ camera: DataScannerViewController, coordinator: Coordinator) { camera.stopScanning() }

    @MainActor final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        var finish: ((String?) -> Void)?
        init(_ finish: @escaping (String?) -> Void) { self.finish = finish }
        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            for case let .barcode(code) in items {
                if let value = code.payloadStringValue { finish?(value); finish = nil; return }
            }
        }
        func dataScanner(_ scanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
            finish?(nil)
            finish = nil
        }
    }
}

private struct CenterShortContent: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 18, *) {
            content.defaultScrollAnchor(.center, for: .alignment)
        } else {
            content
        }
    }
}
