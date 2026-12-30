import Foundation
import CryptoKit

@main struct LocalUpdateTests {
    static func main() throws {
        let asset = LocalUpdate.Asset.manifest
        func permits(_ url: String) -> Bool { asset.permits(URL(string: url)!) }
        precondition(permits(asset.url.absoluteString))
        precondition(permits("https://github.com/tipo0407/tipo-notes-local/releases/download/v1.2.3/mac-update.json"))
        precondition(permits("https://release-assets.githubusercontent.com/github-production-release-asset/123/asset?sig=sample"))
        precondition(permits("https://objects.githubusercontent.com/github-production-release-asset-2e65be/123/asset"))
        precondition(!permits("http://github.com/tipo0407/tipo-notes-local/releases/latest/download/mac-update.json"))
        precondition(!permits("https://github.com/tipo0407/another-repo/releases/latest/download/mac-update.json"))
        precondition(!permits("https://github.com/tipo0407/tipo-notes-local/releases/latest/download/another-file.zip"))
        precondition(!permits("https://github.com.evil.example/tipo0407/tipo-notes-local/releases/latest/download/mac-update.json"))
        precondition(!permits("https://evil.example@github.com/tipo0407/tipo-notes-local/releases/latest/download/mac-update.json"))
        precondition(!permits("https://release-assets.githubusercontent.com/unrelated-file"))
        precondition(!permits("https://release-assets.githubusercontent.com:8443/github-production-release-asset/123/asset"))
        precondition(!asset.request(asset.url).httpShouldHandleCookies)
        precondition(asset.request(asset.url).value(forHTTPHeaderField: "Authorization") == nil)
        precondition(asset.limit == 8192)

        let key = Curve25519.Signing.PrivateKey()
        let digest = String(repeating: "a", count: 64)
        let message = Data("org.tipolab.notes.local\n1.2.3\n123\n42\n\(digest)\n".utf8)
        let signature = try key.signature(for: message).base64EncodedString()
        var fixture: [String: Any] = ["version": "1.2.3", "build": 123, "size": 42, "sha256": digest, "signature": signature]
        let data = try JSONSerialization.data(withJSONObject: fixture)
        let release = try LocalUpdate.manifest(data, publicKey: key.publicKey.rawRepresentation)
        let newer = try release.isNewer(than: "1.2.2", build: 122)
        let same = try release.isNewer(than: "1.2.3", build: 123)
        let older = try release.isNewer(than: "1.2.4", build: 124)
        precondition(newer && !same && !older)
        precondition((try? release.isNewer(than: "1.2.2", build: 123)) == nil)
        fixture["size"] = 43
        let changed = try JSONSerialization.data(withJSONObject: fixture)
        precondition((try? LocalUpdate.manifest(changed, publicKey: key.publicKey.rawRepresentation)) == nil)
        precondition((try? LocalUpdate.manifest(data, publicKey: Curve25519.Signing.PrivateKey().publicKey.rawRepresentation)) == nil)
        precondition(LocalUpdate.parts("01.2.3") == nil && LocalUpdate.parts("1.2.3.4") == nil)

        let handoff = try LocalUpdate.Handoff.create()
        defer { handoff.remove() }
        precondition(!handoff.has(.ready, pid: 123))
        try handoff.send(.ready, pid: 123)
        precondition(handoff.has(.ready, pid: 123))
        precondition(!handoff.has(.ready, pid: 456))
        precondition((try? handoff.send(.ready, pid: 456)) == nil)
        try handoff.send(.commit, pid: 123)
        precondition(handoff.has(.commit, pid: 123))
        print("Local update policy, signature, version and rendezvous checks passed")
    }
}
