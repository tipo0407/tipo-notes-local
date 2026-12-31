import AppKit
import WebKit
import UniformTypeIdentifiers
import PDFKit

/// Only an explicit user-selected destination is writable. Render into a
/// temporary PDF first so a failed WebKit print cannot destroy an older file.
@MainActor enum DocumentPDF {
    static func present(_ message: String, view: WKWebView, window: NSWindow, enabled: Bool) {
        let parts = message.split(separator: ":", maxSplits: 2, omittingEmptySubsequences: false)
        guard parts.count == 3, parts[0] == "exportPDF", UUID(uuidString: String(parts[1])) != nil else { return }
        let id = String(parts[1])
        func finish(_ result: String) {
            view.callAsyncJavaScript("window.tipoPrintFinished?.(id, result)",
                arguments: ["id": id, "result": result], in: nil, in: .page, completionHandler: nil)
        }
        guard enabled, window.attachedSheet == nil, !view.isLoading else { finish("failed"); return }
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.pdf]
        panel.canCreateDirectories = true
        let title = String(parts[2].prefix(90)).components(separatedBy: CharacterSet(charactersIn: "/:\\").union(.controlCharacters)).joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
        panel.nameFieldStringValue = (title.isEmpty ? "Note" : title) + ".pdf"
        panel.beginSheetModal(for: window) { response in
            guard response == .OK, let url = panel.url else { finish("cancelled"); return }
            view.callAsyncJavaScript("""
                return !document.body.classList.contains('locked') &&
                  !!document.getElementById('notePrint') && window.noteReader?.busy() === true
                """, arguments: [:], in: nil, in: .page) { result in
                guard case let .success(allowed) = result, allowed as? Bool == true,
                      !view.isLoading else { finish("failed"); return }
                Task { @MainActor in
                    do {
                        try await render(view, to: url)
                        finish("saved")
                    } catch { finish("failed") }
                }
            }
        }
    }

    @MainActor private final class PrintCompletion: NSObject {
        private var continuation: CheckedContinuation<Bool, Never>?

        func run(_ operation: NSPrintOperation, for window: NSWindow) async -> Bool {
            await withCheckedContinuation { continuation in
                self.continuation = continuation
                operation.runModal(for: window, delegate: self,
                    didRun: #selector(finished(_:success:contextInfo:)), contextInfo: nil)
            }
        }

        @objc private func finished(_ operation: NSPrintOperation, success: Bool, contextInfo: UnsafeMutableRawPointer?) {
            continuation?.resume(returning: success)
            continuation = nil
        }
    }

    static func render(_ view: WKWebView, to destination: URL) async throws {
        guard let window = view.window else { throw CocoaError(.fileWriteUnknown) }
        // WebKit printing must begin outside a JavaScript reply callback.
        await Task.yield()
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        defer { try? FileManager.default.removeItem(at: dir) }
        let url = dir.appendingPathComponent("note.pdf")
        let info = NSPrintInfo()
        info.paperSize = NSSize(width: 595.28, height: 841.89)
        info.topMargin = 32
        info.bottomMargin = 32
        info.leftMargin = 32
        info.rightMargin = 32
        info.horizontalPagination = .fit
        info.verticalPagination = .automatic
        info.isHorizontallyCentered = false
        info.isVerticallyCentered = false
        info.jobDisposition = .save
        info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = url
        let printJob = view.printOperation(with: info)
        printJob.showsPrintPanel = false
        printJob.showsProgressPanel = false
        let completion = PrintCompletion()
        guard await completion.run(printJob, for: window),
              let pdf = PDFDocument(url: url), pdf.pageCount > 0 else {
            throw CocoaError(.fileWriteUnknown)
        }
        try Data(contentsOf: url).write(to: destination, options: .atomic)
    }
}
