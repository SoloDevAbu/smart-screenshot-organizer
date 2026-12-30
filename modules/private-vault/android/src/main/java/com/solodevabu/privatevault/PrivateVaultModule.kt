package com.solodevabu.privatevault

import android.app.Activity
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PersistableBundle
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.view.WindowManager
import androidx.annotation.RequiresApi
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileDescriptor
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.security.DigestInputStream
import java.util.concurrent.ConcurrentHashMap
import javax.crypto.Cipher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

class PrivateVaultModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
  private val store get() = store(context)
  private val codeSeen get() = File(directory(context), "code-seen")
  private val deviceKey get() = DeviceKey(File(directory(context), "device.key"))

  private lateinit var screenLock: AppContextActivityResultLauncher<String, Boolean>
  private lateinit var createDocument: AppContextActivityResultLauncher<Document, Uri?>
  private lateinit var openDocument: AppContextActivityResultLauncher<String, Uri?>
  private lateinit var openFolder: AppContextActivityResultLauncher<String, Uri?>

  /** Copies whose originals may still be there, and the addresses of those. */
  private val undoable = ConcurrentHashMap<String, Uri>()
  /** From the moment the person last confirmed. */
  @Volatile private var ticket = 0

  private val onLock: () -> Unit = { sendEvent("onLock") }

  override fun definition() = ModuleDefinition {
    Name("PrivateVault")
    Events("onLock")

    OnCreate { VaultSession.addLockListener(onLock) }
    OnDestroy {
      VaultSession.lock()
      VaultSession.removeLockListener(onLock)
    }
    OnActivityEntersBackground { VaultSession.lock() }

    RegisterActivityContracts {
      screenLock = registerForActivityResult(Authenticator.ScreenLock)
      createDocument = registerForActivityResult(CreateDocument)
      openDocument = registerForActivityResult(OpenDocument)
      openFolder = registerForActivityResult(OpenFolder)
    }

    AsyncFunction("getStatus") {
      mapOf(
        "exists" to store.exists,
        "isCodeSeen" to codeSeen.exists(),
        "isOpen" to VaultSession.isOpen,
        "canAuthenticate" to Authenticator.isAvailable(context)
      )
    }

    AsyncFunction("create") Coroutine { reason: String ->
      if (store.exists) throw VaultException("ERR_VAULT_EXISTS", "There is already a vault")
      val vaultKey = VaultFormat.randomBytes(VaultFormat.KEY_SIZE)
      deviceKey.save(vaultKey, confirm(reason))
      val code = VaultFormat.newRecoveryCode()
      io { store.saveRecovery(VaultFormat.writeRecovery(vaultKey, code)) }
      VaultSession.open(vaultKey, ticket)
      return@Coroutine code
    }

    AsyncFunction("unlock") Coroutine { reason: String ->
      VaultSession.open(deviceKey.load(confirm(reason)), ticket)
    }

    AsyncFunction("recover") Coroutine { code: String, reason: String ->
      val vaultKey = withCode { VaultFormat.openRecovery(store.readRecovery(), code) }
      deviceKey.save(vaultKey, confirm(reason))
      VaultSession.open(vaultKey, ticket)
    }

    AsyncFunction("lock") { VaultSession.lock() }

    AsyncFunction("getRecoveryCode") {
      VaultSession.withKey { VaultFormat.readRecoveryCode(store.readRecovery(), it) }
    }

    AsyncFunction("setCodeSeen") { codeSeen.createNewFile() }

    AsyncFunction("list") Coroutine { -> io { VaultSession.withKey(::list) } }

    AsyncFunction("add") Coroutine { uri: String, name: String, takenAt: Double ->
      val original = Uri.parse(uri)
      io { VaultSession.withKey { add(it, original, name, takenAt.toLong()) } }.also { undoable[it] = original }
    }

    AsyncFunction("undoAdd") Coroutine { ids: List<String> ->
      io {
        for (id in ids) {
          val original = undoable.remove(id) ?: continue
          // Up to Android 10, a deleted file can still be in the photo library's list. The copy is
          // then the only one left.
          if (runCatching { input(original).use { it.read() } }.getOrDefault(-1) >= 0) store.remove(id)
        }
      }
    }

    AsyncFunction("remove") Coroutine { ids: List<String> ->
      if (!VaultSession.isOpen) throw lockedError()
      io { ids.forEach(store::remove) }
    }

    AsyncFunction("moveOut") Coroutine { ids: List<String> ->
      VaultSession.withKey { vaultKey ->
        // Older versions would need access to all files, so the person picks a folder instead.
        val folder = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) pick { openFolder.launch("") } else null
        return@Coroutine io { moveOut(vaultKey, ids, folder) }
      }
    }

    AsyncFunction("exportBackup") Coroutine { name: String ->
      val target = pick { createDocument.launch(Document(name, "application/octet-stream")) }
      io {
        deleteOnFailure(target) {
          output(target).use(store::writeBackup)
        }
      }
    }

    AsyncFunction("pickBackup") Coroutine { -> pick { openDocument.launch("*/*") }.toString() }

    // Android opens the chosen file itself, so there is no copy.
    AsyncFunction("discardBackup") { }

    AsyncFunction("restoreBackup") Coroutine { uri: String, code: String ->
      val result = io {
        VaultSession.withKey { key ->
          withCode { input(Uri.parse(uri)).buffered(VaultFormat.CHUNK).use { store.restoreBackup(key, code, it) } }
        }
      }
      mapOf("added" to result.added, "skipped" to result.skipped, "damaged" to result.damaged)
    }

    /** Keeps the vault out of screenshots, screen recordings and the list of recent apps. */
    AsyncFunction("setScreenProtected") Coroutine { isProtected: Boolean ->
      withContext(Dispatchers.Main) {
        val window = appContext.throwingActivity.window
        if (isProtected) {
          window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
          window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
      }
    }

    AsyncFunction("copySecret") { text: String ->
      val clip = ClipData.newPlainText("", text)
      // Keeps the text out of Android's clipboard preview.
      clip.description.extras = PersistableBundle().apply {
        putBoolean(
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ClipDescription.EXTRA_IS_SENSITIVE
          } else {
            "android.content.extra.IS_SENSITIVE"
          },
          true
        )
      }
      (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(clip)
    }

    View(VaultImageView::class) {
      Events("onFail")
      Prop("itemId") { view: VaultImageView, id: String -> view.itemId = id }
      Prop("isFull") { view: VaultImageView, isFull: Boolean -> view.isFull = isFull }
      OnViewDidUpdateProps { view: VaultImageView -> view.update() }
      OnViewDestroys { view: VaultImageView -> view.clear() }
    }
  }

  private fun confirm(reason: String): suspend (Cipher?) -> Cipher? = { cipher ->
    Authenticator.confirm(appContext.throwingActivity, reason, cipher, screenLock)
      .also { ticket = VaultSession.ticket() }
  }

  private suspend fun <T> io(body: () -> T): T = withContext(Dispatchers.IO) { body() }

  private suspend fun pick(launch: suspend () -> Uri?): Uri =
    withContext(Dispatchers.Main) { launch() } ?: throw cancelledError()

  private inline fun <T> withCode(body: () -> T): T = try {
    body()
  } catch (error: WrongRecoveryCodeException) {
    throw VaultException("ERR_VAULT_WRONG_CODE", "This recovery code does not match", error)
  }

  private fun list(vaultKey: ByteArray): List<Map<String, Any>> = store.ids().map { id ->
    try {
      val (meta, size) = store.readMeta(vaultKey, id)
      val fields = JSONObject(String(meta))
      mapOf(
        "id" to id,
        "name" to fields.getString("name"),
        "takenAt" to fields.getDouble("takenAt"),
        "width" to fields.getInt("width"),
        "height" to fields.getInt("height"),
        "byteSize" to size.toDouble(),
        "isDamaged" to false
      )
    } catch (error: Exception) {
      // Still listed, so that it can be seen and deleted.
      mapOf(
        "id" to id, "name" to "", "takenAt" to 0.0, "width" to 0, "height" to 0,
        "byteSize" to 0.0, "isDamaged" to true
      )
    }
  }

  private fun add(vaultKey: ByteArray, uri: Uri, name: String, takenAt: Long): String {
    val preview = VaultImages.preview(context, uri)
    val meta = JSONObject()
      .put("name", name)
      .put("type", preview.type)
      .put("takenAt", takenAt)
      .put("width", preview.width)
      .put("height", preview.height)
    return store.add(vaultKey, meta.toString().toByteArray(), preview.thumbnail) { input(uri) }
  }

  /** One by one, so that a failure in between leaves each picture in exactly one place. */
  private fun moveOut(vaultKey: ByteArray, ids: List<String>, folder: Uri?): Map<String, Any?> {
    val moved = ArrayList<String>()
    var problem: String? = null
    try {
      for (id in ids) {
        val meta = JSONObject(String(store.readMeta(vaultKey, id).first))
        val target = if (folder == null) newPhoto(meta) else newDocument(folder, meta)
        deleteOnFailure(target) {
          writeChecked(vaultKey, id, target)
          if (folder == null) showPhoto(target)
        }
        store.remove(id)
        moved.add(id)
      }
    } catch (error: Exception) {
      problem = error.localizedMessage ?: "Could not save the picture"
    }
    return mapOf("moved" to moved, "problem" to problem)
  }

  /** A new entry in the photo library, which other apps cannot see before [showPhoto]. */
  @RequiresApi(Build.VERSION_CODES.Q)
  private fun newPhoto(meta: JSONObject): Uri {
    val values = ContentValues().apply {
      put(MediaStore.Images.Media.DISPLAY_NAME, meta.getString("name"))
      put(MediaStore.Images.Media.MIME_TYPE, meta.getString("type"))
      put(MediaStore.Images.Media.DATE_TAKEN, meta.getLong("takenAt"))
      put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Screenshots")
      put(MediaStore.Images.Media.IS_PENDING, 1)
    }
    val photos = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    return context.contentResolver.insert(photos, values) ?: throw IOException("Could not save the picture")
  }

  @RequiresApi(Build.VERSION_CODES.Q)
  private fun showPhoto(photo: Uri) {
    val values = ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }
    context.contentResolver.update(photo, values, null, null)
  }

  private fun newDocument(folder: Uri, meta: JSONObject): Uri {
    val parent = DocumentsContract.buildDocumentUriUsingTree(folder, DocumentsContract.getTreeDocumentId(folder))
    return DocumentsContract.createDocument(
      context.contentResolver, parent, meta.getString("type"), meta.getString("name")
    ) ?: throw IOException("Could not save the picture")
  }

  /** Writes a decrypted picture and reads it back, because the vault copy is deleted afterwards. */
  private fun writeChecked(vaultKey: ByteArray, id: String, target: Uri) {
    val written = output(target).use { stream ->
      store.copyContent(vaultKey, id, stream).also {
        if (stream is FileOutputStream) waitForDisk(stream.fd)
      }
    }
    val digest = sha256()
    DigestInputStream(input(target), digest).use { stream ->
      val buffer = ByteArray(VaultFormat.CHUNK)
      while (stream.read(buffer) >= 0) { /* Only computes the hash. */ }
    }
    if (!digest.digest().contentEquals(written)) throw IOException("The picture was not saved completely")
  }

  /** Until then a picture may only be in memory, and an empty battery would lose it. */
  private fun waitForDisk(file: FileDescriptor) {
    try {
      Os.fsync(file)
    } catch (error: ErrnoException) {
      // Some places that a person can choose, such as online storage, have no disk to wait for.
      if (error.errno != OsConstants.EINVAL && error.errno != OsConstants.EROFS) throw error
    }
  }

  private inline fun deleteOnFailure(target: Uri, body: () -> Unit) {
    try {
      body()
    } catch (error: Exception) {
      runCatching {
        if (DocumentsContract.isDocumentUri(context, target)) {
          DocumentsContract.deleteDocument(context.contentResolver, target)
        } else {
          context.contentResolver.delete(target, null, null)
        }
      }
      throw error
    }
  }

  private fun input(uri: Uri): InputStream =
    context.contentResolver.openInputStream(uri) ?: throw IOException("The file is not available")

  private fun output(uri: Uri) =
    context.contentResolver.openOutputStream(uri, "wt") ?: throw IOException("The file cannot be written")

  data class Document(val name: String, val type: String) : java.io.Serializable

  private object CreateDocument : AppContextActivityResultContract<Document, Uri?> {
    override fun createIntent(context: Context, input: Document): Intent =
      Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
        .setType(input.type).putExtra(Intent.EXTRA_TITLE, input.name)

    override fun parseResult(input: Document, resultCode: Int, intent: Intent?) =
      intent?.data.takeIf { resultCode == Activity.RESULT_OK }
  }

  private object OpenDocument : AppContextActivityResultContract<String, Uri?> {
    override fun createIntent(context: Context, input: String): Intent =
      Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(input)

    override fun parseResult(input: String, resultCode: Int, intent: Intent?) =
      intent?.data.takeIf { resultCode == Activity.RESULT_OK }
  }

  private object OpenFolder : AppContextActivityResultContract<String, Uri?> {
    override fun createIntent(context: Context, input: String) = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)

    override fun parseResult(input: String, resultCode: Int, intent: Intent?) =
      intent?.data.takeIf { resultCode == Activity.RESULT_OK }
  }

  internal companion object {
    private var shared: VaultStore? = null

    fun directory(context: Context) = File(context.filesDir, "vault").apply { mkdirs() }

    @Synchronized
    fun store(context: Context): VaultStore =
      shared ?: VaultStore(directory(context)).also { shared = it }
  }
}
