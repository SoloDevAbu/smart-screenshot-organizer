package com.solodevabu.privatevault

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.UnrecoverableKeyException
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec

/**
 * The vault key, encrypted by a key that never leaves the phone's secure hardware. The hardware
 * only uses that key after a fingerprint, face or screen lock check, so skipping the app's lock
 * screen gains nothing.
 *
 * New fingerprints do not matter to it. Removing the phone's screen lock does: Android then
 * destroys the key, and the recovery code is needed.
 */
internal class DeviceKey(private val file: File) {
  /** [confirm] asks the person, and returns the cipher it was given once their answer unlocked it. */
  suspend fun save(vaultKey: ByteArray, confirm: suspend (Cipher?) -> Cipher?) {
    val key = createKey()
    val cipher = authorize(key, confirm) { it.init(Cipher.ENCRYPT_MODE, key) }
    val sealed = cipher.doFinal(vaultKey)
    val temporary = File(file.path + ".tmp")
    FileOutputStream(temporary).use {
      it.write(cipher.iv + sealed)
      it.fd.sync()
    }
    if (!temporary.renameTo(file)) throw IOException("Could not save the vault key")
  }

  /** Throws [keyLostError] if only the recovery code can help. */
  suspend fun load(confirm: suspend (Cipher?) -> Cipher?): ByteArray {
    val key = findKey()
    if (key == null || !file.isFile) throw keyLostError()
    val saved = file.readBytes()
    if (saved.size != IV_SIZE + VaultFormat.KEY_SIZE + TAG_BITS / 8) throw keyLostError()
    try {
      val cipher = authorize(key, confirm) {
        it.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, saved, 0, IV_SIZE))
      }
      return cipher.doFinal(saved, IV_SIZE, saved.size - IV_SIZE)
    } catch (error: KeyPermanentlyInvalidatedException) {
      throw keyLostError(error)
    } catch (error: AEADBadTagException) {
      throw keyLostError(error)
    }
  }

  private suspend fun authorize(
    key: SecretKey,
    confirm: suspend (Cipher?) -> Cipher?,
    init: (Cipher) -> Unit
  ): Cipher {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    if (isTimed(key)) {
      confirm(null)
      init(cipher)
      return cipher
    }
    init(cipher)
    return confirm(cipher) ?: throw cancelledError()
  }

  private fun findKey(): SecretKey? = try {
    KeyStore.getInstance(PROVIDER).apply { load(null) }.getKey(ALIAS, null) as? SecretKey
  } catch (error: UnrecoverableKeyException) {
    null
  }

  private fun createKey(): SecretKey {
    val spec = KeyGenParameterSpec.Builder(
      ALIAS,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    )
      .setKeySize(256)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setUserAuthenticationRequired(true)
      .setInvalidatedByBiometricEnrollment(false)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      // 0 seconds: one check allows one use.
      spec.setUserAuthenticationParameters(
        0,
        KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL
      )
    } else {
      // Older versions can only combine a PIN with a time limit.
      @Suppress("DEPRECATION")
      spec.setUserAuthenticationValidityDurationSeconds(TIMED_SECONDS)
    }
    // Replaces any earlier key with this name.
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER)
      .apply { init(spec.build()) }.generateKey()
  }

  /** Read from the key itself: it keeps its kind when the phone is updated to a newer Android. */
  private fun isTimed(key: SecretKey): Boolean = try {
    val info = SecretKeyFactory.getInstance(key.algorithm, PROVIDER)
      .getKeySpec(key, KeyInfo::class.java) as KeyInfo
    info.userAuthenticationValidityDurationSeconds > 0
  } catch (error: GeneralSecurityException) {
    Build.VERSION.SDK_INT < Build.VERSION_CODES.R
  }

  private companion object {
    const val PROVIDER = "AndroidKeyStore"
    const val ALIAS = "private-vault"
    const val IV_SIZE = 12
    const val TAG_BITS = 128
    const val TIMED_SECONDS = 10
  }
}
