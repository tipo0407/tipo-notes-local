import AppKit
import WebKit
import UniformTypeIdentifiers
import PDFKit
import CoreText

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
                const host = document.getElementById('notePrint')
                if (document.body.classList.contains('locked') || !host || window.noteReader?.busy() !== true) return ''
                return host.dataset.anthology === 'true' ? 'anthology' : 'note'
                """, arguments: [:], in: nil, in: .page) { result in
                guard case let .success(allowed) = result, let kind = allowed as? String, ["anthology","note"].contains(kind),
                      !view.isLoading else { finish("failed"); return }
                Task { @MainActor in
                    do {
                        try await render(view, to: url, numbered: kind == "anthology")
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

    static func render(_ view: WKWebView, to destination: URL, numbered: Bool = false) async throws {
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
        if numbered {
            let pagination = dir.appendingPathComponent("numbered.pdf")
            try addPageNumbers(from: url, to: pagination)
            try Data(contentsOf: pagination).write(to: destination, options: .atomic)
        } else {
            try Data(contentsOf: url).write(to: destination, options: .atomic)
        }
    }

    // Draw page numbers in the existing bottom print margin as actual PDF text.
    // The Quartz page copy preserves the vector content of the WebKit PDF.
    static func addPageNumbers(from source: URL, to target: URL) throws {
        guard let document = CGPDFDocument(source as CFURL), document.numberOfPages > 0,
              let first = document.page(at: 1) else { throw CocoaError(.fileReadCorruptFile) }
        var firstBox = first.getBoxRect(.mediaBox)
        guard let context = CGContext(target as CFURL, mediaBox: &firstBox, nil) else {
            throw CocoaError(.fileWriteUnknown)
        }
        let font = CTFontCreateWithName("Helvetica" as CFString, 9, nil)
        let attributes: [NSAttributedString.Key:Any] = [
            NSAttributedString.Key(kCTFontAttributeName as String): font,
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0.32, alpha: 1)
        ]
        for number in 1...document.numberOfPages {
            guard let page = document.page(at: number) else { throw CocoaError(.fileReadCorruptFile) }
            var box = page.getBoxRect(.mediaBox)
            let mediaBox = Data(bytes: &box, count: MemoryLayout<CGRect>.size)
            context.beginPDFPage([kCGPDFContextMediaBox as String: mediaBox] as CFDictionary)
            context.saveGState()
            context.concatenate(page.getDrawingTransform(.mediaBox, rect: box, rotate: 0, preserveAspectRatio: true))
            context.drawPDFPage(page)
            context.restoreGState()
            let line = CTLineCreateWithAttributedString(NSAttributedString(string: String(number), attributes: attributes))
            let width = CTLineGetTypographicBounds(line, nil, nil, nil)
            context.textMatrix = .identity
            context.textPosition = CGPoint(x: box.midX - width/2, y: box.minY + 14)
            CTLineDraw(line, context)
            context.endPDFPage()
        }
        context.closePDF()
    }
}
