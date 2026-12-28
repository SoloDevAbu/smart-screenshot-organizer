package com.solodevabu.privatevault

import expo.modules.kotlin.exception.CodedException
import java.util.concurrent.CopyOnWriteArraySet

/** JavaScript reacts to these codes, so they are written out: class names change in release builds. */
internal class VaultException(code: String, message: String, cause: Throwable? = null) :
  CodedException(code, message, cause)

internal fun lockedError() = VaultException("ERR_VAULT_LOCKED", "The vault is locked")
internal fun cancelledError() = VaultException("ERR_VAULT_CANCELLED", "Cancelled")
internal fun keyLostError(cause: Throwable? = null) =
  VaultException("ERR_VAULT_KEY_LOST", "The phone's key for this vault is gone", cause)

/** Holds the vault key while the vault is open. JavaScript never sees the key. */
internal object VaultSession {
  private var key: ByteArray? = null
  private var lockCount = 0
  private val lockListeners = CopyOnWriteArraySet<() -> Unit>()

  val isOpen: Boolean @Synchronized get() = key != null

  /** Take one as soon as the person has confirmed, and pass it to [open]. */
  @Synchronized
  fun ticket(): Int = lockCount

  /** Refuses if the app went to the background since [ticket], so it never opens unseen. */
  @Synchronized
  fun open(vaultKey: ByteArray, ticket: Int) {
    if (ticket != lockCount) {
      vaultKey.fill(0)
      throw lockedError()
    }
    key = vaultKey
  }

  fun lock() {
    val old = synchronized(this) {
      lockCount++
      key.also { key = null }
    } ?: return
    old.fill(0)
    lockListeners.forEach { it() }
  }

  /** Runs [body] with its own copy of the key, so work that has started can finish after a lock. */
  inline fun <T> withKey(body: (ByteArray) -> T): T {
    val copy = copyKey()
    try {
      return body(copy)
    } finally {
      copy.fill(0)
    }
  }

  @Synchronized
  fun copyKey(): ByteArray = key?.copyOf() ?: throw lockedError()

  fun addLockListener(listener: () -> Unit) = lockListeners.add(listener)
  fun removeLockListener(listener: () -> Unit) = lockListeners.remove(listener)
}
