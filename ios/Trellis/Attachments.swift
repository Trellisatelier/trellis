import SwiftUI
import UniformTypeIdentifiers
import PhotosUI
import ImageIO

// Only keep the selected image while its form is open. Re-encode the pixels so
// the JPEG sent to the Mac doesn't carry camera location or other EXIF metadata.
final class PhotoCopies: Sendable {
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    deinit { try? FileManager.default.removeItem(at: folder) }

    func stage(_ bytes: Data) async throws -> URL {
        try await Task.detached(priority: .userInitiated) { [self] in
            let options: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 4096
            ]
            guard bytes.count <= 50_000_000, let source = CGImageSourceCreateWithData(bytes as CFData, nil),
                  let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
                throw CompanionError.message("Choose a still photo up to 50 MB.")
            }
            let output = NSMutableData()
            guard let writer = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil) else {
                throw CompanionError.message("Couldn’t prepare this image.")
            }
            CGImageDestinationAddImage(writer, image, [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary)
            guard CGImageDestinationFinalize(writer) else { throw CompanionError.message("Couldn’t save this image.") }
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let url = folder.appending(path: "Photo-\(UUID().uuidString.prefix(8)).jpg")
            try (output as Data).write(to: url, options: [.atomic, .completeFileProtection])
            return url
        }.value
    }
}

struct Attachments: View {
    @Binding var files: [URL]
    var single = false
    @State private var picking = false
    @State private var photo: PhotosPickerItem?
    let copies: PhotoCopies
    @Binding var preparing: Bool
    @State private var problem: String?

    var body: some View {
        Section {
            ForEach(files, id: \.self) { file in
                HStack {
                    Label(file.lastPathComponent, systemImage: "doc")
                    Spacer()
                    Button { files.removeAll { $0 == file } } label: {
                        Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                    }.buttonStyle(.borderless).accessibilityLabel("Remove \(file.lastPathComponent)")
                }
            }
            if files.isEmpty || !single {
                Button { picking = true } label: {
                    Label(single ? "Choose a file" : "Attach files", systemImage: "paperclip")
                }.disabled(preparing)
                PhotosPicker(selection: $photo, matching: .images) {
                    Label("Choose a photo", systemImage: "photo")
                }.disabled(preparing)
                if preparing { ProgressView("Preparing photo…") }
            }
            if let problem { Text(problem).foregroundStyle(.red) }
        } footer: {
            Text("Up to 50 MB per file. Photos are sent as JPEGs up to 4,096 pixels on the longest side. Use Files for originals.")
        }
        .task(id: photo) {
            guard let photo else { return }
            preparing = true
            problem = nil
            defer { preparing = false; self.photo = nil }
            do {
                guard let bytes = try await photo.loadTransferable(type: Data.self) else {
                    throw CompanionError.message("Couldn’t read this photo.")
                }
                let url = try await copies.stage(bytes)
                try Task.checkCancellation()
                files.append(url)
            } catch { if !Task.isCancelled { problem = error.localizedDescription } }
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: [.data], allowsMultipleSelection: !single) { result in
            do {
                problem = nil
                for url in try result.get() where !files.contains(url) { files.append(url) }
            } catch { problem = error.localizedDescription }
        }
    }
}

struct AttachmentSheet: View {
    let single: Bool
    let copies: PhotoCopies
    let confirm: ([URL]) -> Void
    @State private var files: [URL] = []
    @State private var preparing = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Attachments(files: $files, single: single, copies: copies, preparing: $preparing)
            }
            .navigationTitle(single ? "Choose an input" : "Add files")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Send to Mac") { confirm(files); dismiss() }.disabled(files.isEmpty || preparing)
                }
            }
        }
    }
}
