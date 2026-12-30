import Foundation
import CryptoKit
import Darwin

#if INSTALLER_TESTING
@main struct InstallerTests {
    static let files = FileManager.default

    static func run(_ path: String, _ args: [String]) throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = args
        try process.run()
        process.waitUntilExit()
        precondition(process.terminationStatus == 0, "failed: \(path)")
    }

    static func app(at root: URL, version: String, build: Int, executable: URL,
                    server: URL? = nil, includeServer: Bool = true,
                    identifier: String = "org.tipolab.notes.local") throws -> URL {
        let app = root.appendingPathComponent("拾页本地版.app")
        let contents = app.appendingPathComponent("Contents")
        let macOS = contents.appendingPathComponent("MacOS")
        try files.createDirectory(at: macOS, withIntermediateDirectories: true)
        let values: [String: String] = ["CFBundleIdentifier": identifier, "CFBundleExecutable": "TipoNotesLocal",
                                       "CFBundlePackageType": "APPL", "CFBundleShortVersionString": version,
                                       "CFBundleVersion": String(build), "CFBundleName": "拾页本地版"]
        try PropertyListSerialization.data(fromPropertyList: values, format: .xml, options: 0)
            .write(to: contents.appendingPathComponent("Info.plist"))
        try files.copyItem(at: executable, to: macOS.appendingPathComponent("TipoNotesLocal"))
        if includeServer {
            let serverURL = macOS.appendingPathComponent("notes-server")
            try files.copyItem(at: server ?? executable, to: serverURL)
            try run("/usr/bin/codesign", ["--force", "--sign", "-", "--timestamp=none", serverURL.path])
        }
        try run("/usr/bin/codesign", ["--force", "--sign", "-", "--timestamp=none", app.path])
        return app
    }

    static func archive(_ app: URL, at destination: URL) throws -> Data {
        try run("/usr/bin/ditto", ["-c", "-k", "--norsrc", "--keepParent", app.path, destination.path])
        return try Data(contentsOf: destination)
    }

    static func manifest(_ data: Data, key: Curve25519.Signing.PrivateKey, version: String, build: Int,
                         identifier: String = "org.tipolab.notes.local") throws -> Data {
        let sha = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        let signed = Data("\(identifier)\n\(version)\n\(build)\n\(data.count)\n\(sha)\n".utf8)
        let signature = try key.signature(for: signed).base64EncodedString()
        return try JSONSerialization.data(withJSONObject: ["version": version, "build": build,
                                                 "size": data.count, "sha256": sha, "signature": signature])
    }

    static func version(_ app: URL) throws -> String {
        let plist = app.appendingPathComponent("Contents/Info.plist")
        let values = try PropertyListSerialization.propertyList(from: Data(contentsOf: plist), format: nil) as! [String: Any]
        return values["CFBundleShortVersionString"] as! String
    }

    static func reject(_ expected: UpdateInstaller.Failure, _ block: () throws -> Void) throws {
        do {
            try block()
            preconditionFailure("expected rejection: \(expected)")
        } catch let actual as UpdateInstaller.Failure {
            precondition(actual == expected, "expected \(expected), got \(actual)")
        }
    }

    static func main() throws {
        var template = Array("/private/tmp/TipoNotesLocalInstallerTest-XXXXXX".utf8CString)
        let directory = template.withUnsafeMutableBufferPointer { buffer in
            URL(fileURLWithPath: String(cString: mkdtemp(buffer.baseAddress!)!), isDirectory: true)
        }
        defer { try? files.removeItem(at: directory) }
        let cSource = directory.appendingPathComponent("fixture.c")
        let executable = directory.appendingPathComponent("fixture")
        try Data("int main(void) { return 0; }\n".utf8).write(to: cSource)
        try run("/usr/bin/clang", ["-arch", "arm64", "-arch", "x86_64", cSource.path, "-o", executable.path])
        let current = try app(at: directory, version: "1.4.0", build: 15, executable: executable)
        let newApp = try app(at: directory.appendingPathComponent("release"), version: "1.4.1", build: 16, executable: executable)
        let zip = try archive(newApp, at: directory.appendingPathComponent("new.zip"))
        let key = Curve25519.Signing.PrivateKey()
        let publicKey = key.publicKey.rawRepresentation
        let valid = try manifest(zip, key: key, version: "1.4.1", build: 16)

        func prepare(_ bytes: Data? = nil, _ signedManifest: Data? = nil, expected: String = "1.4.1",
                     target: URL? = nil, signingKey: Data? = nil) throws -> UpdateInstaller.Prepared {
            try UpdateInstaller.prepare(archive: bytes ?? zip, manifest: signedManifest ?? valid, expectedVersion: expected,
                                        current: target ?? current, publicKey: signingKey ?? publicKey)
        }

        var tampered = zip
        tampered[tampered.startIndex] ^= 1
        try reject(.invalidArchive) { _ = try prepare(tampered) }
        try reject(.invalidSignature) { _ = try prepare(signingKey: Curve25519.Signing.PrivateKey().publicKey.rawRepresentation) }
        try reject(.invalidManifest) { _ = try prepare(expected: "1.4.2") }
        let otherIdentifier = try manifest(zip, key: key, version: "1.4.1", build: 16, identifier: "org.example.other")
        try reject(.invalidSignature) { _ = try prepare(zip, otherIdentifier) }
        let malformed = Data("not a ZIP file".utf8)
        let malformedManifest = try manifest(malformed, key: key, version: "1.4.1", build: 16)
        try reject(.invalidArchive) { _ = try prepare(malformed, malformedManifest) }
        let downgrade = try manifest(zip, key: key, version: "1.3.9", build: 16)
        try reject(.notAnUpgrade) { _ = try prepare(zip, downgrade, expected: "1.3.9") }
        let reusedBuild = try manifest(zip, key: key, version: "1.4.1", build: 15)
        try reject(.notAnUpgrade) { _ = try prepare(zip, reusedBuild) }
        try reject(.unsupportedLocation) { _ = try prepare(target: newApp) }
        let renamed = directory.appendingPathComponent("预览.app")
        try files.createSymbolicLink(at: renamed, withDestinationURL: current)
        try reject(.unsupportedLocation) { _ = try prepare(target: renamed) }

        let wrongVersion = try manifest(zip, key: key, version: "1.4.2", build: 17)
        try reject(.invalidApplication) { _ = try prepare(zip, wrongVersion, expected: "1.4.2") }

        func rejectApp(_ expected: UpdateInstaller.Failure, _ app: URL, name: String) throws {
            let archiveData = try archive(app, at: directory.appendingPathComponent(name + ".zip"))
            let release = try manifest(archiveData, key: key, version: "1.4.1", build: 16)
            try reject(expected) { _ = try prepare(archiveData, release) }
        }

        let missingServer = try app(at: directory.appendingPathComponent("missing"), version: "1.4.1",
                                    build: 16, executable: executable, includeServer: false)
        try rejectApp(.invalidApplication, missingServer, name: "missing-server")
        let wrongIdentifier = try app(at: directory.appendingPathComponent("wrong-id"), version: "1.4.1",
                                       build: 16, executable: executable, identifier: "org.example.other")
        try rejectApp(.invalidApplication, wrongIdentifier, name: "wrong-identifier")
        let thinExecutable = directory.appendingPathComponent("fixture-arm64")
        try run("/usr/bin/lipo", [executable.path, "-thin", "arm64", "-output", thinExecutable.path])
        let thinServer = try app(at: directory.appendingPathComponent("thin-server"), version: "1.4.1",
                                  build: 16, executable: executable, server: thinExecutable)
        try rejectApp(.invalidArchitecture, thinServer, name: "thin-server")
        let thinMain = try app(at: directory.appendingPathComponent("thin-main"), version: "1.4.1",
                                build: 16, executable: thinExecutable, server: executable)
        try rejectApp(.invalidArchitecture, thinMain, name: "thin-main")
        let alteredSignature = try app(at: directory.appendingPathComponent("altered"), version: "1.4.1",
                                        build: 16, executable: executable)
        let alteredPlist = alteredSignature.appendingPathComponent("Contents/Info.plist")
        let alteredData = try Data(contentsOf: alteredPlist) + Data("\n".utf8)
        try alteredData.write(to: alteredPlist)
        try rejectApp(.invalidCodeSignature, alteredSignature, name: "altered-signature")

        let prepared = try prepare()
        precondition(files.fileExists(atPath: prepared.backup.path), "missing backup")
        precondition(prepared.backup.deletingLastPathComponent().lastPathComponent == "拾页本地版历史版本",
                     "backup is not in the local app's own history directory")
        try UpdateInstaller.install(prepared)
        let afterInstall = try version(current)
        precondition(afterInstall == "1.4.1", "did not install release")
        try UpdateInstaller.rollback(prepared)
        let afterRollback = try version(current)
        precondition(afterRollback == "1.4.0", "did not restore original")
        try UpdateInstaller.install(prepared)
        UpdateInstaller.discard(prepared)
        precondition(files.fileExists(atPath: prepared.backup.path), "lost backup after discard")
        let afterDiscard = try version(current)
        precondition(afterDiscard == "1.4.1", "discard changed installed app")
        let restored = directory.appendingPathComponent("restored")
        try run("/usr/bin/ditto", ["-x", "-k", prepared.backup.path, restored.path])
        let backupVersion = try version(restored.appendingPathComponent("拾页本地版.app"))
        precondition(backupVersion == "1.4.0", "backup version is wrong")

        let another = try app(at: directory.appendingPathComponent("another"), version: "1.4.2", build: 17, executable: executable)
        try files.createSymbolicLink(at: another.appendingPathComponent("Contents/unsafe"), withDestinationURL: cSource)
        let linkZip = try archive(another, at: directory.appendingPathComponent("link.zip"))
        let linkManifest = try manifest(linkZip, key: key, version: "1.4.2", build: 17)
        try reject(.invalidArchive) { _ = try prepare(linkZip, linkManifest, expected: "1.4.2") }
        print("Installer tests passed")
    }
}
#endif
