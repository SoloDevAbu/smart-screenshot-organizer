package com.solodevabu.privatevault

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.widget.ImageView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext

/** Shows one vault picture. It is decrypted in memory only, and dropped as soon as the vault locks. */
@SuppressLint("ViewConstructor")
internal class VaultImageView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onFail by EventDispatcher<Unit>()
  private val image = ImageView(context)
  private val lockListener: () -> Unit = { post(::clear) }
  private var job: Job? = null
  private var loaded: Pair<String, Boolean>? = null

  var itemId = ""
  var isFull = false

  override val shouldUseAndroidLayout = true

  init {
    addView(image, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  fun update() {
    val wanted = itemId to isFull
    if (wanted == loaded) return
    clear()
    loaded = wanted
    image.scaleType = if (isFull) ImageView.ScaleType.FIT_CENTER else ImageView.ScaleType.CENTER_CROP
    val store = PrivateVaultModule.store(context)
    VaultSession.addLockListener(lockListener)
    job = scope.launch {
      try {
        // One full picture at a time, and two small ones.
        val bitmap = (if (wanted.second) fullTurn else thumbnailTurns).withPermit {
          decrypt(store, wanted.first, wanted.second)
        }
        withContext(Dispatchers.Main) {
          if (isActive && VaultSession.isOpen) image.setImageBitmap(bitmap)
        }
      } catch (error: CancellationException) {
        throw error
      } catch (error: Exception) {
        withContext(Dispatchers.Main) { onFail(Unit) }
      }
    }
  }

  fun clear() {
    job?.cancel()
    job = null
    loaded = null
    image.setImageDrawable(null)
    VaultSession.removeLockListener(lockListener)
  }

  private suspend fun decrypt(store: VaultStore, id: String, isFull: Boolean): Bitmap =
    runInterruptible(Dispatchers.IO) {
      VaultSession.withKey { key ->
        if (!isFull) return@withKey VaultImages.decodeThumbnail(store.readThumbnail(key, id))
        VaultImages.decodeFull(store.readContent(key, id))
      }
    }

  private companion object {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val fullTurn = Semaphore(1)
    val thumbnailTurns = Semaphore(2)
  }
}
