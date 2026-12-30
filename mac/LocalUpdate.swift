import AppKit
import CryptoKit
import Darwin
import WebKit

enum LocalUpdate {
    enum Problem: Error {
        case invalid, network, busy, launchFailed, serviceStillRunning
    }

    enum Asset: String {
        case manifest = "mac-update.json"
        case archive = "Tipo-Notes-Local-macOS.zip"

        var url: URL {
            URL(string: "https://github.com/tipo0407/tipo-notes-local/releases/latest/download/" + rawValue)!
        }

        var limit: Int {
            self == .manifest ? 8192 : UpdateInstaller.archiveLimit
        }

        var timeout: TimeInterval { self == .manifest ? 20 : 120 }

        // GitHub serves release assets via signed media URLs. Only its fixed
        // repository's release paths and production release-asset hosts are
        // allowed, including every intermediate redirect.
        func permits(_ url: URL) -> Bool {
            guard url.scheme == "https", url.port == nil || url.port == 443,
                  url.user == nil, url.password == nil, url.fragment == nil else { return false }
            if url.host == "github.com" {
                guard url.query == nil else { return false }
                let prefix = "/tipo0407/tipo-notes-local/releases/"
                if url.path == prefix + "latest/download/" + rawValue { return true }
                let components = url.pathComponents
                return components.count == 7 &&
                    components[1] == "tipo0407" && components[2] == "tipo-notes-local" &&
                    components[3] == "releases" && components[4] == "download" &&
                    components[5].range(of: #"^v?[0-9]+\.[0-9]+\.[0-9]+$"#, options: .regularExpression) != nil &&
                    components[6] == rawValue
            }
            guard ["release-assets.githubusercontent.com", "objects.githubusercontent.com"].contains(url.host ?? "") else {
                return false
            }
            return url.path.hasPrefix("/github-production-release-asset/") ||
                url.path.hasPrefix("/github-production-release-asset-2e65be/")
        }

        func request(_ url: URL) -> URLRequest {
            var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
            request.httpShouldHandleCookies = false
            request.setValue("application/octet-stream, application/json", forHTTPHeaderField: "Accept")
            return request
        }
    }

    static let releases = URL(string: "https://github.com/tipo0407/tipo-notes-local/releases/latest")!

    struct Manifest: Decodable {
        let version: String
        let build: Int
        let size: Int
        let sha256: String
        let signature: String

        func isNewer(than current: String, build currentBuild: Int) throws -> Bool {
            guard let old = LocalUpdate.parts(current), let new = LocalUpdate.parts(version),
                  currentBuild > 0 else { throw Problem.invalid }
            if !old.lexicographicallyPrecedes(new) {
                if old == new && build > currentBuild { throw Problem.invalid }
                return false
            }
            guard build > currentBuild else { throw Problem.invalid }
            return true
        }
    }

    static func parts(_ version: String) -> [Int]? {
        let components = version.split(separator: ".", omittingEmptySubsequences: false)
        guard components.count == 3, components.allSatisfy({
            !$0.isEmpty && $0.utf8.count <= 6 && ($0.count == 1 || $0.first != "0") &&
            $0.utf8.allSatisfy { (48...57).contains($0) }
        }) else { return nil }
        return components.compactMap { Int($0) }
    }

    static func publicKey() -> Data? {
        guard let url = Bundle.main.url(forResource: "UpdatePublicKey", withExtension: "txt"),
              let keyText = try? String(contentsOf: url, encoding: .utf8),
              let key = Data(base64Encoded: keyText.trimmingCharacters(in: .whitespacesAndNewlines)),
              (try? Curve25519.Signing.PublicKey(rawRepresentation: key)) != nil else { return nil }
        return key
    }

    static func manifest(_ bytes: Data, publicKey: Data) throws -> Manifest {
        guard bytes.count <= Asset.manifest.limit, let release = try? JSONDecoder().decode(Manifest.self, from: bytes),
              parts(release.version) != nil, release.build > 0, release.size > 0,
              release.size <= Asset.archive.limit, release.sha256.utf8.count == 64,
              release.sha256.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }),
              let publicKey = try? Curve25519.Signing.PublicKey(rawRepresentation: publicKey),
              let signature = Data(base64Encoded: release.signature) else { throw Problem.invalid }
        let message = Data("org.tipolab.notes.local\n\(release.version)\n\(release.build)\n\(release.size)\n\(release.sha256)\n".utf8)
        guard publicKey.isValidSignature(signature, for: message) else { throw Problem.invalid }
        return release
    }

    static func fetch(_ asset: Asset) async throws -> Data {
        try await withCheckedThrowingContinuation { continuation in
            Transfer(asset: asset, completion: continuation).start()
        }
    }

    // The delegate receives each bounded chunk on a serial queue. A fresh
    // ephemeral session and fresh redirect request never retain or forward
    // user credentials or cookies.
    private final class Transfer: NSObject, URLSessionDataDelegate, @unchecked Sendable {
        let asset: Asset
        private var completion: CheckedContinuation<Data, Error>?
        private var data = Data()
        private var redirects = 0
        private var rejected = false

        init(asset: Asset, completion: CheckedContinuation<Data, Error>) {
            self.asset = asset
            self.completion = completion
        }

        func start() {
            let configuration = URLSessionConfiguration.ephemeral
            configuration.httpCookieStorage = nil
            configuration.httpShouldSetCookies = false
            configuration.urlCredentialStorage = nil
            configuration.urlCache = nil
            configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
            configuration.timeoutIntervalForRequest = asset.timeout
            configuration.timeoutIntervalForResource = asset.timeout
            let queue = OperationQueue()
            queue.maxConcurrentOperationCount = 1
            let session = URLSession(configuration: configuration, delegate: self, delegateQueue: queue)
            session.dataTask(with: asset.request(asset.url)).resume()
        }

        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                        completionHandler: @escaping (URLRequest?) -> Void) {
            redirects += 1
            guard redirects <= 5, let url = request.url, asset.permits(url) else {
                rejected = true
                completionHandler(nil)
                return
            }
            completionHandler(asset.request(url))
        }

        func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
            answer(challenge, completionHandler)
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
                        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
            answer(challenge, completionHandler)
        }

        private func answer(_ challenge: URLAuthenticationChallenge,
                            _ completion: (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
            if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust {
                completion(.performDefaultHandling, nil)
            } else {
                completion(.cancelAuthenticationChallenge, nil)
            }
        }

        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
            guard let http = response as? HTTPURLResponse, let url = http.url, asset.permits(url),
                  http.statusCode == 200, http.expectedContentLength <= Int64(asset.limit),
                  http.mimeType != "text/html" else {
                rejected = true
                completionHandler(.cancel)
                return
            }
            completionHandler(.allow)
        }

        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive bytes: Data) {
            guard !rejected, bytes.count <= asset.limit - data.count else {
                rejected = true
                dataTask.cancel()
                return
            }
            data.append(bytes)
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
            defer {
                completion = nil
                session.finishTasksAndInvalidate()
            }
            guard let completion else { return }
            if rejected {
                completion.resume(throwing: Problem.invalid)
            } else if error != nil || data.isEmpty {
                completion.resume(throwing: Problem.network)
            } else {
                completion.resume(returning: data)
            }
        }
    }

    @MainActor static func evaluate(_ view: WKWebView, _ script: String) async -> Bool {
        await withCheckedContinuation { continuation in
            view.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) {
                if case let .success(value) = $0 {
                    continuation.resume(returning: value as? Bool == true)
                } else {
                    continuation.resume(returning: false)
                }
            }
        }
    }

    @MainActor static func ready(_ view: WKWebView) async -> Bool {
        guard let session = CGSessionCopyCurrentDictionary() as? [String: Any],
              session["CGSSessionScreenIsLocked"] as? Bool != true else { return false }
        return await evaluate(view, """
            if (typeof window.tipoCanInstallUpdate !== 'function') return false;
            const response = await fetch('/api/status', {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000)});
            if (!response.ok || (await response.json()).sessions !== 1) return false;
            return (await window.tipoCanInstallUpdate()) === true;
            """)
    }

    @MainActor static func lock(_ view: WKWebView) async -> Bool {
        await evaluate(view, """
            if (typeof window.tipoSetUpdateLock !== 'function' || typeof window.tipoPrepareUpdate !== 'function') return false;
            return window.tipoSetUpdateLock(true) === true && (await window.tipoPrepareUpdate()) === true;
            """)
    }

    @MainActor static func unlock(_ view: WKWebView) async {
        _ = await evaluate(view, "return (await window.tipoSetUpdateLock?.(false)) === true;")
    }

    @MainActor static func healthy(_ view: WKWebView, version: String) async -> Bool {
        // No notes or credentials are requested by the launch readiness probe.
        guard let versionData = try? JSONEncoder().encode(version),
              let quotedVersion = String(data: versionData, encoding: .utf8) else { return false }
        return await evaluate(view, """
            const response = await fetch('/api/status', {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000)});
            if (!response.ok) return false;
            const status = await response.json();
            return status.version === \(quotedVersion) && status.sessions === 0 && typeof status.ready === 'boolean' &&
                typeof window.tipoCanInstallUpdate === 'function';
            """)
    }

    // Temporary rendezvous between the old and the distinct new application
    // process. The replacement stays hidden until the old process commits the
    // update after verifying the new local service and page are ready.
    struct Handoff {
        let id: UUID
        let directory: URL

        private init(id: UUID) {
            self.id = id
            directory = FileManager.default.temporaryDirectory.appendingPathComponent("TipoNotesLocalUpdate-" + id.uuidString, isDirectory: true)
        }

        static func create() throws -> Self {
            let handoff = Self(id: UUID())
            try FileManager.default.createDirectory(at: handoff.directory, withIntermediateDirectories: false,
                                                    attributes: [.posixPermissions: 0o700])
            guard handoff.validDirectory else { throw Problem.launchFailed }
            return handoff
        }

        static func incoming() -> Self? {
            let arguments = CommandLine.arguments
            guard arguments.count == 4, arguments[1] == "--tipo-local-replacing",
                  let id = UUID(uuidString: arguments[2]), let pid = Int32(arguments[3]), pid > 1,
                  let previous = NSRunningApplication(processIdentifier: pid),
                  previous.bundleIdentifier == Bundle.main.bundleIdentifier,
                  previous.bundleURL?.standardizedFileURL == Bundle.main.bundleURL.standardizedFileURL else { return nil }
            let handoff = Self(id: id)
            return handoff.validDirectory ? handoff : nil
        }

        private var validDirectory: Bool {
            var info = stat()
            return lstat(directory.path, &info) == 0 && info.st_mode & S_IFMT == S_IFDIR &&
                info.st_uid == getuid() && info.st_mode & 0o077 == 0
        }

        enum Signal: String {
            case ready, commit, abort
        }

        func send(_ signal: Signal, pid: Int32) throws {
            guard validDirectory else { throw Problem.launchFailed }
            try Data(String(pid).utf8).write(to: directory.appendingPathComponent(signal.rawValue), options: .withoutOverwriting)
        }

        func has(_ signal: Signal, pid: Int32) -> Bool {
            guard validDirectory else { return false }
            let file = directory.appendingPathComponent(signal.rawValue)
            var info = stat()
            guard lstat(file.path, &info) == 0, info.st_mode & S_IFMT == S_IFREG,
                  info.st_uid == getuid(), info.st_size > 0, info.st_size <= 16,
                  let bytes = try? Data(contentsOf: file) else { return false }
            return bytes == Data(String(pid).utf8)
        }

        func remove() {
            if validDirectory { try? FileManager.default.removeItem(at: directory) }
        }
    }

    @MainActor static func launch(_ handoff: Handoff, at url: URL) async throws -> NSRunningApplication {
        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        config.activates = false
        config.arguments = ["--tipo-local-replacing", handoff.id.uuidString, String(ProcessInfo.processInfo.processIdentifier)]
        let app = try await NSWorkspace.shared.openApplication(at: url, configuration: config)
        guard app.processIdentifier != ProcessInfo.processInfo.processIdentifier,
              app.bundleURL?.standardizedFileURL == url.standardizedFileURL,
              app.bundleIdentifier == Bundle.main.bundleIdentifier, !app.isTerminated else { throw Problem.launchFailed }
        return app
    }

    @MainActor static func wait(_ app: NSRunningApplication, for handoff: Handoff) async -> Bool {
        let end = DispatchTime.now() + 28
        while DispatchTime.now() < end && !app.isTerminated {
            if handoff.has(.ready, pid: app.processIdentifier) { return true }
            try? await Task.sleep(nanoseconds: 100_000_000)
        }
        return false
    }

    @MainActor static func waitForExit(_ app: NSRunningApplication) async -> Bool {
        let end = DispatchTime.now() + 25
        while DispatchTime.now() < end && !app.isTerminated {
            try? await Task.sleep(nanoseconds: 100_000_000)
        }
        return app.isTerminated
    }
}
