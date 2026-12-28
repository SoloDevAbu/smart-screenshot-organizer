// Run with scripts/ci/test-swift.sh. Checks the parts of the vault that do not need a phone.
import CryptoKit
import Foundation

func check(_ condition: Bool, _ message: String, line: Int = #line) {
  if condition { return }
  print("FAILED (line \(line)): \(message)")
  exit(1)
}

func fails(_ expected: VaultFileError, line: Int = #line, _ body: () throws -> Void) {
  do {
    try body()
    check(false, "Expected \(expected)", line: line)
  } catch {
    check(error as? VaultFileError == expected, "Expected \(expected), got \(error)", line: line)
  }
}

let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: folder) }

let key = SymmetricKey(data: Data(0..<32))
let otherKey = SymmetricKey(size: .bits256)
let code = "0123456789ABCDEFGHJKMNPQRSTV"
let meta = Data(#"{"name":"secret-name.png"}"#.utf8)
let thumbnail = Data("small picture".utf8)
let vault = folder.appendingPathComponent("vault")
let store = try VaultStore(directory: vault)
try store.saveRecovery(try VaultFormat.writeRecovery(key, code: code))

func put(_ content: Data) throws -> String {
  let source = folder.appendingPathComponent("source")
  try content.write(to: source)
  return try store.add(key, meta: meta, thumbnail: thumbnail, from: source)
}

// Returns exactly what was put in, at every chunk border.
let chunk = VaultFormat.chunkSize
for size in [0, 1, chunk - 1, chunk, chunk + 1, 2 * chunk, 2 * chunk + 5] {
  let content = size == 0 ? Data() : VaultFormat.randomBytes(size)
  let id = try put(content)
  check(try store.readContent(key, id) == content, "Content of \(size) bytes")
  check(try store.readThumbnail(key, id) == thumbnail, "Thumbnail")
  let saved = try store.readMeta(key, id)
  check(saved.meta == meta && saved.size == size, "Details of \(size) bytes")
  fails(.damaged) { _ = try store.readMeta(otherKey, id) }
}

// Notices every kind of change, and a cut exactly between two chunks.
let id = try put(VaultFormat.randomBytes(chunk + 100))
let file = vault.appendingPathComponent("items/\(id)")
let good = try Data(contentsOf: file)
for position in [6, 25, 60, 100, good.count - 200, good.count - 1] {
  var bad = good
  bad[position] ^= 1
  try bad.write(to: file)
  fails(.damaged) {
    _ = try store.readThumbnail(key, id)
    _ = try store.readContent(key, id)
  }
}
try good.dropLast(116).write(to: file)
fails(.damaged) { _ = try store.readContent(key, id) }
try good.write(to: file)

// The recovery code returns the key, however it is typed.
let recovery = try store.readRecovery()
check(recovery.count == VaultFormat.recoverySize, "Recovery size")
check(
  try VaultFormat.openRecovery(recovery, code: " oi23-4567 89ab-cdef ghjk-mnpq rstv") == key,
  "Recovery code")
check(try VaultFormat.readRecoveryCode(recovery, key) == code, "Reading the recovery code")
fails(.wrongRecoveryCode) { _ = try VaultFormat.openRecovery(recovery, code: "") }
fails(.wrongRecoveryCode) {
  _ = try VaultFormat.openRecovery(recovery, code: VaultFormat.newRecoveryCode())
}

// A backup restores into another vault, once. Damaged items do not stop the others.
let backup = folder.appendingPathComponent("backup")
try store.writeBackup(to: backup)
let count = try store.ids().count
let other = try VaultStore(directory: folder.appendingPathComponent("other"))
check(
  try other.restoreBackup(otherKey, code: code, from: backup) == .init(added: count), "Restore")
check(try other.readContent(otherKey, id) == store.readContent(key, id), "Restored content")
check(
  try other.restoreBackup(otherKey, code: code, from: backup) == .init(skipped: count), "Repeat")
var broken = try Data(contentsOf: backup)
broken[5 + VaultFormat.recoverySize + 8 + 60] ^= 1
try broken.write(to: backup)
let third = try VaultStore(directory: folder.appendingPathComponent("third"))
check(
  try third.restoreBackup(otherKey, code: code, from: backup)
    == .init(added: count - 1, damaged: 1), "Damaged backup")

// An empty file does not cut a backup short, and a backup repairs damaged items.
try store.writeBackup(to: backup)
try Data().write(to: file)
let short = folder.appendingPathComponent("short")
try store.writeBackup(to: short)
let fifth = try VaultStore(directory: folder.appendingPathComponent("fifth"))
check(
  try fifth.restoreBackup(otherKey, code: code, from: short) == .init(added: count - 1), "Empty file")
check(
  try store.restoreBackup(key, code: code, from: backup) == .init(added: 1, skipped: count - 1),
  "Repair")

try Data("Not a backup".utf8).write(to: backup)
fails(.notABackup) { _ = try third.restoreBackup(otherKey, code: code, from: backup) }

// The Kotlin test opens the same file, which proves that both systems share one format.
let sample = URL(fileURLWithPath: CommandLine.arguments[1])
let fourth = try VaultStore(directory: folder.appendingPathComponent("fourth"))
check(try fourth.restoreBackup(otherKey, code: code, from: sample) == .init(added: 1), "Sample")
let sampleId = "000102030405060708090a0b0c0d0e0f"
check(try fourth.ids() == [sampleId], "Sample id")
check(try fourth.readMeta(otherKey, sampleId).meta == Data(#"{"name":"sample.png"}"#.utf8), "Meta")
check(try fourth.readThumbnail(otherKey, sampleId) == Data("thumbnail".utf8), "Sample thumbnail")
check(
  try fourth.readContent(otherKey, sampleId) == Data(repeating: 65, count: 70_000), "Sample content")

print("Vault files: all checks passed")
