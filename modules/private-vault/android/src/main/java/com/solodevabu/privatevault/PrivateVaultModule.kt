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
import android.provider.MediaStore
import android.view.WindowManager
import androidx.annotation.RequiresApi
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.DigestInputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

class PrivateVaultModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
  private val store get() = store(context)
  private val deviceKey get() = DeviceKey(File(directory(context), "device.key"))

  private lateinit var screenLock: AppContextActivityResultLauncher<String, Boolean>
  private lateinit var createDocument: AppContextActivityResultLauncher<Document, Uri?>
  private lateinit var openDocument: AppContextActivityResultLauncher<String, Uri?>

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
    }

    AsyncFunction("getStatus") {
      mapOf(
        "exists" to store.exists,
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
      VaultSession.open(vaultKey)
      return@Coroutine code
    }

    AsyncFunction("unlock") Coroutine { reason: String ->
      VaultSession.open(deviceKey.load(confirm(reason)))
    }

    AsyncFunction("recover") Coroutine { code: String, reason: String ->
      val vaultKey = withCode { VaultFormat.openRecovery(store.readRecovery(), code) }
      deviceKey.save(vaultKey, confirm(reason))
      VaultSession.open(vaultKey)
    }

    AsyncFunction("lock") { VaultSession.lock() }

    AsyncFunction("getRecoveryCode") {
      VaultSession.withKey { VaultFormat.readRecoveryCode(store.readRecovery(), it) }
    }

    AsyncFunction("list") Coroutine { -> io { VaultSession.withKey(::list) } }

    AsyncFunction("add") Coroutine { uri: String, name: String, takenAt: Double ->
      io { VaultSession.withKey { add(it, Uri.parse(uri), name, takenAt.toLong()) } }
    }

    AsyncFunction("remove") Coroutine { ids: List<String> -> io { ids.forEach(store::remove) } }

    AsyncFunction("saveToPhotos") Coroutine { id: String ->
      val meta = io { VaultSession.withKey { JSONObject(String(store.readMeta(it, id).first)) } }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        io { VaultSession.withKey { saveToPhotos(it, id, meta) } }
      } else {
        // Older versions would need access to all files, so the person picks the place instead.
        val document = Document(meta.getString("name"), meta.getString("type"))
        VaultSession.withKey { vaultKey ->
          val target = pick { createDocument.launch(document) }
          io { deleteOnFailure(target) { writeChecked(vaultKey, id, target) } }
        }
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

  private fun confirm(reason: String): suspend (javax.crypto.Cipher?) -> Unit = { cipher ->
    Authenticator.confirm(appContext.throwingActivity, reason, cipher, screenLock)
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

  @RequiresApi(Build.VERSION_CODES.Q)
  private fun saveToPhotos(vaultKey: ByteArray, id: String, meta: JSONObject) {
    val values = ContentValues().apply {
      put(MediaStore.Images.Media.DISPLAY_NAME, meta.getString("name"))
      put(MediaStore.Images.Media.MIME_TYPE, meta.getString("type"))
      put(MediaStore.Images.Media.DATE_TAKEN, meta.getLong("takenAt"))
      put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Screenshots")
      put(MediaStore.Images.Media.IS_PENDING, 1)
    }
    val photos = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    val target = context.contentResolver.insert(photos, values)
      ?: throw IOException("Could not save the picture")
    try {
      writeChecked(vaultKey, id, target)
      val done = ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }
      context.contentResolver.update(target, done, null, null)
    } catch (error: Exception) {
      context.contentResolver.delete(target, null, null)
      throw error
    }
  }

  /** Writes a decrypted picture and reads it back, because the vault copy is deleted afterwards. */
  private fun writeChecked(vaultKey: ByteArray, id: String, target: Uri) {
    val written = output(target).use { store.copyContent(vaultKey, id, it) }
    val digest = sha256()
    DigestInputStream(input(target), digest).use { stream ->
      val buffer = ByteArray(VaultFormat.CHUNK)
      while (stream.read(buffer) >= 0) { /* Only computes the hash. */ }
    }
    if (!digest.digest().contentEquals(written)) throw IOException("The picture was not saved completely")
  }

  private inline fun deleteOnFailure(target: Uri, body: () -> Unit) {
    try {
      body()
    } catch (error: Exception) {
      runCatching { android.provider.DocumentsContract.deleteDocument(context.contentResolver, target) }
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

  internal companion object {
    private var shared: VaultStore? = null

    fun directory(context: Context) = File(context.filesDir, "vault").apply { mkdirs() }

    @Synchronized
    fun store(context: Context): VaultStore =
      shared ?: VaultStore(directory(context)).also { shared = it }
  }
}
