import Foundation
import CryptoKit
import Darwin

enum UpdateInstaller {
    enum Failure: LocalizedError {
        case invalidManifest, invalidSignature, invalidArchive, notAnUpgrade
        case unsupportedLocation, invalidApplication, invalidCodeSignature, invalidArchitecture
        case changedApplication, backupFailed, replacementFailed, rollbackFailed, fileOperationFailed
        var errorDescription: String? {
            switch self {
            case .invalidManifest: return "更新清单格式或版本无效。"
            case .invalidSignature: return "无法验证更新发布签名。"
            case .invalidArchive: return "安装包的校验值或结构无效。"
            case .notAnUpgrade: return "更新的版本号和构建号必须高于当前版本。"
            case .unsupportedLocation: return "请先将拾页本地版安装到可写的「应用程序」文件夹。"
            case .invalidApplication: return "安装包不是拾页本地版。"
            case .invalidCodeSignature: return "应用程序的 macOS 代码签名验证失败。"
            case .invalidArchitecture: return "应用程序缺少 Apple 芯片或 Intel 构建。"
            case .changedApplication: return "校验后应用程序发生变化，请重新检查更新。"
            case .backupFailed: return "无法备份当前应用程序。"
            case .replacementFailed: return "无法替换应用程序，原有版本已保留。"
            case .rollbackFailed: return "无法自动恢复应用程序，请使用历史版本备份恢复。"
            case .fileOperationFailed: return "无法准备更新文件。"
            }
        }
    }

    static let archiveLimit = 32 * 1024 * 1024
    private static let expandedLimit = 256 * 1024 * 1024
    private static let appName = "拾页本地版.app"
    private static let identifier = "org.tipolab.notes.local"
    private static let files = FileManager.default

    private struct Manifest: Decodable {
        let version: String
        let build: Int
        let size: Int
        let sha256: String
        let signature: String
    }

    fileprivate struct Identity: Equatable {
        let dev: dev_t
        let ino: ino_t
        init(_ s: stat) { dev = s.st_dev; ino = s.st_ino }
    }

    fileprivate struct App: Equatable {
        let version: String
        let build: Int
        let identity: Identity
        let fingerprint: Data
    }

    final class Prepared {
        let version: String
        let build: Int
        let backup: URL
        fileprivate let current: URL
        fileprivate let stage: URL
        fileprivate let candidate: URL
        fileprivate let stageIdentity: Identity
        fileprivate let previous: App
        fileprivate let replacement: App
        fileprivate var swapped = false
        fileprivate var finished = false
        fileprivate var needsRecovery = false
        fileprivate init(current: URL, stage: URL, candidate: URL, backup: URL,
                         stageIdentity: Identity, previous: App, replacement: App) {
            self.current = current; self.stage = stage; self.candidate = candidate; self.backup = backup
            self.stageIdentity = stageIdentity; self.previous = previous; self.replacement = replacement
            version = replacement.version; build = replacement.build
        }
    }

    static func prepare(archive: Data, manifest: Data, expectedVersion: String,
                        current: URL, publicKey: Data) throws -> Prepared {
        let release = try verify(manifest: manifest, archive: archive, version: expectedVersion, publicKey: publicKey)
        let current = try validateLocation(current)
        let previous = try inspect(current)
        guard let old = parts(previous.version), let new = parts(release.version),
              old.lexicographicallyPrecedes(new), release.build > previous.build else { throw Failure.notAnUpgrade }
        try validateZIP(archive)
        let stage = try makeStage(current.deletingLastPathComponent())
        let identity = Identity(try info(stage))
        var succeeded = false
        defer { if !succeeded { remove(stage, identity: identity) } }
        let archiveURL = stage.appendingPathComponent("release.zip")
        let extraction = stage.appendingPathComponent("extracted", isDirectory: true)
        let candidate = extraction.appendingPathComponent(appName, isDirectory: true)
        do {
            try archive.write(to: archiveURL, options: .withoutOverwriting)
            try files.createDirectory(at: extraction, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
            try command("/usr/bin/ditto", ["-x", "-k", archiveURL.path, extraction.path], .invalidArchive)
            guard try files.contentsOfDirectory(atPath: extraction.path) == [appName] else { throw Failure.invalidArchive }
            let replacement = try inspect(candidate)
            guard replacement.version == release.version, replacement.build == release.build,
                  replacement.identity.dev == previous.identity.dev else { throw Failure.invalidApplication }
            try files.removeItem(at: archiveURL)
            let backup = try createBackup(current, stage: stage, previous: previous)
            succeeded = true
            return Prepared(current: current, stage: stage, candidate: candidate, backup: backup,
                            stageIdentity: identity, previous: previous, replacement: replacement)
        } catch let error as Failure { throw error }
        catch { throw Failure.fileOperationFailed }
    }

    static func install(_ p: Prepared) throws {
        guard !p.finished, !p.swapped, !p.needsRecovery else { throw Failure.changedApplication }
        try checkStage(p)
        _ = try validateLocation(p.current)
        guard try inspect(p.current) == p.previous, try inspect(p.candidate) == p.replacement else { throw Failure.changedApplication }
        guard swap(p.current, p.candidate) else { throw Failure.replacementFailed }
        p.swapped = true
        do {
            guard try inspect(p.current) == p.replacement, Identity(try info(p.candidate)) == p.previous.identity else { throw Failure.changedApplication }
        } catch {
            guard swap(p.current, p.candidate) else { p.needsRecovery = true; throw Failure.rollbackFailed }
            p.swapped = false
            throw Failure.replacementFailed
        }
    }

    static func rollback(_ p: Prepared) throws {
        guard !p.finished else { throw Failure.rollbackFailed }
        guard p.swapped else { return }
        try checkStage(p)
        _ = try validateLocation(p.current)
        guard try inspect(p.current) == p.replacement, try inspect(p.candidate) == p.previous,
              swap(p.current, p.candidate) else { p.needsRecovery = true; throw Failure.rollbackFailed }
        p.swapped = false
        p.needsRecovery = false
    }

    static func discard(_ p: Prepared) {
        guard !p.finished, !p.needsRecovery else { return }
        remove(p.stage, identity: p.stageIdentity)
        p.finished = true
    }

    private static func verify(manifest: Data, archive: Data, version: String, publicKey: Data) throws -> Manifest {
        guard manifest.count <= 8192, String(data: manifest, encoding: .utf8) != nil,
              let release = try? JSONDecoder().decode(Manifest.self, from: manifest),
              parts(release.version) != nil, release.version == version,
              release.build > 0, release.size > 0, release.size <= archiveLimit,
              release.sha256.utf8.count == 64,
              release.sha256.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else { throw Failure.invalidManifest }
        let message = Data("\(identifier)\n\(release.version)\n\(release.build)\n\(release.size)\n\(release.sha256)\n".utf8)
        guard let key = try? Curve25519.Signing.PublicKey(rawRepresentation: publicKey),
              let signature = Data(base64Encoded: release.signature),
              key.isValidSignature(signature, for: message) else { throw Failure.invalidSignature }
        guard archive.count == release.size,
              SHA256.hash(data: archive).map({ String(format: "%02x", $0) }).joined() == release.sha256 else { throw Failure.invalidArchive }
        return release
    }

    private static func parts(_ version: String) -> [Int]? {
        let parts = version.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3 else { return nil }
        let numbers = parts.compactMap { part -> Int? in
            guard !part.isEmpty, part.utf8.allSatisfy({ (48...57).contains($0) }),
                  part == "0" || part.first != "0" else { return nil }
            return Int(part)
        }
        return numbers.count == 3 ? numbers : nil
    }

    private static func info(_ url: URL) throws -> stat {
        var value = stat()
        guard lstat(url.path, &value) == 0 else { throw Failure.fileOperationFailed }
        return value
    }

    private static func directory(_ value: stat) -> Bool { value.st_mode & S_IFMT == S_IFDIR }
    private static func regular(_ value: stat) -> Bool { value.st_mode & S_IFMT == S_IFREG }

    private static func validateLocation(_ proposed: URL) throws -> URL {
        guard proposed.isFileURL else { throw Failure.unsupportedLocation }
        let current = proposed.standardizedFileURL
        let parent = current.deletingLastPathComponent()
        #if INSTALLER_TESTING
        var allowed = false
        if ["/private/tmp", "/tmp"].contains(parent.deletingLastPathComponent().path), parent.lastPathComponent.hasPrefix("TipoNotesLocalInstallerTest-"),
           let value = try? info(parent), directory(value), value.st_uid == geteuid(), value.st_mode & 0o777 == 0o700 { allowed = true }
        #else
        let allowed = parent.path == "/Applications" || parent.path == files.homeDirectoryForCurrentUser.appendingPathComponent("Applications").path
        #endif
        guard allowed, current.lastPathComponent == appName,
              current.resolvingSymlinksInPath().path == current.path,
              let appInfo = try? info(current), let parentInfo = try? info(parent),
              directory(appInfo), directory(parentInfo), appInfo.st_dev == parentInfo.st_dev,
              parentInfo.st_mode & 0o002 == 0, access(current.path, W_OK) == 0,
              access(parent.path, W_OK | X_OK) == 0 else { throw Failure.unsupportedLocation }
        return current
    }

    private static func makeStage(_ parent: URL) throws -> URL {
        var template = Array(parent.appendingPathComponent(".tiponotes-local-update.XXXXXX").path.utf8CString)
        return try template.withUnsafeMutableBufferPointer { buffer in
            guard let path = mkdtemp(buffer.baseAddress!) else { throw Failure.fileOperationFailed }
            return URL(fileURLWithPath: String(cString: path), isDirectory: true)
        }
    }

    private static func checkStage(_ p: Prepared) throws {
        guard let value = try? info(p.stage), directory(value), value.st_uid == geteuid(),
              value.st_mode & 0o777 == 0o700, Identity(value) == p.stageIdentity,
              p.candidate.deletingLastPathComponent().resolvingSymlinksInPath().path == p.candidate.deletingLastPathComponent().path else { throw Failure.changedApplication }
    }

    private static func remove(_ stage: URL, identity: Identity) {
        if let value = try? info(stage), directory(value), Identity(value) == identity {
            try? files.removeItem(at: stage)
        }
    }

    private static func inspect(_ app: URL) throws -> App {
        let appInfo = try info(app)
        guard directory(appInfo), app.resolvingSymlinksInPath().path == app.path else { throw Failure.invalidApplication }
        let fingerprint = try fingerprint(app)
        let plist = app.appendingPathComponent("Contents/Info.plist")
        let executable = app.appendingPathComponent("Contents/MacOS/TipoNotesLocal")
        let server = app.appendingPathComponent("Contents/MacOS/notes-server")
        guard let data = try? Data(contentsOf: plist),
              let values = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
              values["CFBundleIdentifier"] as? String == identifier,
              values["CFBundleExecutable"] as? String == "TipoNotesLocal",
              values["CFBundlePackageType"] as? String == "APPL",
              let version = values["CFBundleShortVersionString"] as? String, parts(version) != nil,
              let buildString = values["CFBundleVersion"] as? String,
              let build = Int(buildString), build > 0, String(build) == buildString,
              let executableInfo = try? info(executable), regular(executableInfo),
              let serverInfo = try? info(server), regular(serverInfo),
              access(executable.path, X_OK) == 0, access(server.path, X_OK) == 0 else { throw Failure.invalidApplication }
        try command("/usr/bin/codesign", ["--verify", "--deep", "--strict", app.path], .invalidCodeSignature)
        try command("/usr/bin/lipo", [executable.path, "-verify_arch", "arm64", "x86_64"], .invalidArchitecture)
        try command("/usr/bin/codesign", ["--verify", "--strict", server.path], .invalidCodeSignature)
        try command("/usr/bin/lipo", [server.path, "-verify_arch", "arm64", "x86_64"], .invalidArchitecture)
        return App(version: version, build: build, identity: Identity(appInfo), fingerprint: fingerprint)
    }

    private static func fingerprint(_ app: URL) throws -> Data {
        var failed = false
        guard let enumerator = files.enumerator(at: app, includingPropertiesForKeys: nil, errorHandler: { _, _ in failed = true; return false }) else { throw Failure.invalidApplication }
        var entries: [URL] = []
        for case let item as URL in enumerator {
            entries.append(item)
            guard entries.count <= 4096 else { throw Failure.invalidApplication }
        }
        guard !failed else { throw Failure.invalidApplication }
        var hasher = SHA256()
        var total = 0
        for item in entries.sorted(by: { $0.path < $1.path }) {
            let relative = String(item.path.dropFirst(app.path.count + 1))
            let value = try info(item)
            guard value.st_mode & 0o6022 == 0, directory(value) || (regular(value) && value.st_nlink == 1) else { throw Failure.invalidApplication }
            hasher.update(data: Data("\(relative)\0\(value.st_mode)\0\(directory(value) ? 0 : value.st_size)\0".utf8))
            if regular(value) {
                guard value.st_size >= 0, value.st_size <= expandedLimit - total else { throw Failure.invalidApplication }
                total += Int(value.st_size)
                let data = try Data(contentsOf: item, options: .uncached)
                guard data.count == value.st_size, Identity(try info(item)) == Identity(value) else { throw Failure.changedApplication }
                hasher.update(data: data)
            }
        }
        return Data(hasher.finalize())
    }

    private static func createBackup(_ current: URL, stage: URL, previous: App) throws -> URL {
        let history = current.deletingLastPathComponent().appendingPathComponent("拾页本地版历史版本", isDirectory: true)
        let temporary = stage.appendingPathComponent("backup.zip")
        let backup = history.appendingPathComponent("拾页本地版-\(previous.version)-\(previous.build)-\(UUID().uuidString).zip")
        do {
            if mkdir(history.path, 0o700) != 0 && errno != EEXIST { throw Failure.backupFailed }
            let value = try info(history)
            guard directory(value), value.st_uid == geteuid(), value.st_mode & 0o022 == 0,
                  history.resolvingSymlinksInPath().path == history.path else { throw Failure.backupFailed }
            try command("/usr/bin/ditto", ["-c", "-k", "--keepParent", current.path, temporary.path], .backupFailed)
            let backupInfo = try info(temporary)
            guard regular(backupInfo), backupInfo.st_size > 0,
                  try inspect(current) == previous,
                  renamex_np(temporary.path, backup.path, UInt32(RENAME_EXCL)) == 0 else { throw Failure.backupFailed }
            return backup
        } catch { throw Failure.backupFailed }
    }

    private static func swap(_ first: URL, _ second: URL) -> Bool {
        renamex_np(first.path, second.path, UInt32(RENAME_SWAP)) == 0
    }

    private static func command(_ path: String, _ args: [String], _ failure: Failure) throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = args
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        do { try process.run() } catch { throw failure }
        process.waitUntilExit()
        guard process.terminationReason == .exit, process.terminationStatus == 0 else { throw failure }
    }

    /// Validate the release ZIP before extraction. Only one app with regular files and
    /// directories is accepted. Every local entry must agree with the central directory.
    private static func validateZIP(_ archive: Data) throws {
        let bytes = [UInt8](archive)
        func integer(_ at: Int, _ count: Int) -> Int {
            var value = 0
            for index in 0..<count { value |= Int(bytes[at + index]) << (8 * index) }
            return value
        }
        guard bytes.count >= 22 else { throw Failure.invalidArchive }
        let end = bytes.count - 22
        guard integer(end, 4) == 0x06054b50, integer(end + 4, 4) == 0, integer(end + 20, 2) == 0 else { throw Failure.invalidArchive }
        let count = integer(end + 10, 2)
        let centralStart = integer(end + 16, 4)
        let centralSize = integer(end + 12, 4)
        guard count > 0, count <= 4096, count == integer(end + 8, 2),
              centralStart + centralSize == end else { throw Failure.invalidArchive }
        var cursor = centralStart
        var expanded = 0
        var names = Set<String>()
        var ranges: [Range<Int>] = []
        for _ in 0..<count {
            guard cursor + 46 <= end, integer(cursor, 4) == 0x02014b50 else { throw Failure.invalidArchive }
            let flags = integer(cursor + 8, 2)
            let method = integer(cursor + 10, 2)
            let checksum = integer(cursor + 16, 4)
            let compressed = integer(cursor + 20, 4)
            let size = integer(cursor + 24, 4)
            let nameLength = integer(cursor + 28, 2)
            let next = cursor + 46 + nameLength + integer(cursor + 30, 2) + integer(cursor + 32, 2)
            let mode = integer(cursor + 38, 4) >> 16
            let local = integer(cursor + 42, 4)
            guard next <= end, flags & ~0x80E == 0, method == 0 || method == 8,
                  integer(cursor + 34, 2) == 0, size <= expandedLimit - expanded,
                  local + 30 <= centralStart, integer(local, 4) == 0x04034b50,
                  integer(local + 6, 2) == flags, integer(local + 8, 2) == method,
                  integer(local + 26, 2) == nameLength else { throw Failure.invalidArchive }
            expanded += size
            let nameBytes = bytes[(cursor + 46)..<(cursor + 46 + nameLength)]
            guard local + 30 + nameLength <= centralStart,
                  nameBytes.elementsEqual(bytes[(local + 30)..<(local + 30 + nameLength)]),
                  let name = String(bytes: nameBytes, encoding: .utf8),
                  !name.unicodeScalars.contains(where: { $0.value < 32 || $0.value == 127 || $0 == "\\" || $0 == ":" }) else { throw Failure.invalidArchive }
            let folder = name.hasSuffix("/")
            let plain = folder ? String(name.dropLast()) : name
            let components = plain.split(separator: "/", omittingEmptySubsequences: false)
            guard components.first == Substring(appName), !components.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." }),
                  (folder && mode & 0o170000 == 0o040000) || (!folder && components.count > 1 && mode & 0o170000 == 0o100000),
                  mode & 0o6022 == 0,
                  names.insert(plain.precomposedStringWithCanonicalMapping.lowercased()).inserted else { throw Failure.invalidArchive }
            var localEnd = local + 30 + nameLength + integer(local + 28, 2) + compressed
            guard localEnd <= centralStart else { throw Failure.invalidArchive }
            if flags & 8 != 0 {
                if localEnd + 4 <= centralStart && integer(localEnd, 4) == 0x08074b50 { localEnd += 4 }
                guard localEnd + 12 <= centralStart, integer(localEnd, 4) == checksum,
                      integer(localEnd + 4, 4) == compressed, integer(localEnd + 8, 4) == size else { throw Failure.invalidArchive }
                localEnd += 12
            } else {
                guard integer(local + 14, 4) == checksum, integer(local + 18, 4) == compressed,
                      integer(local + 22, 4) == size else { throw Failure.invalidArchive }
            }
            ranges.append(local..<localEnd)
            cursor = next
        }
        var offset = 0
        for range in ranges.sorted(by: { $0.lowerBound < $1.lowerBound }) {
            guard range.lowerBound == offset else { throw Failure.invalidArchive }
            offset = range.upperBound
        }
        guard offset == centralStart, cursor == end else { throw Failure.invalidArchive }
    }
}
