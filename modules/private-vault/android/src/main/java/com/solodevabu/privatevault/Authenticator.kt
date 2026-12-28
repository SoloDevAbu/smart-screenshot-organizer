package com.solodevabu.privatevault

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.hardware.biometrics.BiometricManager.Authenticators
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import androidx.annotation.RequiresApi
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import javax.crypto.Cipher
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** Android's own fingerprint, face or screen lock prompt. */
internal object Authenticator {
  fun isAvailable(context: Context) = keyguard(context).isDeviceSecure

  /** Returns after a successful check, with the now unlocked [cipher]. */
  suspend fun confirm(
    activity: Activity,
    reason: String,
    cipher: Cipher?,
    screenLock: AppContextActivityResultLauncher<String, Boolean>
  ): Cipher? = withContext(Dispatchers.Main) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      prompt(activity, reason, cipher)
    } else {
      if (!screenLock.launch(reason)) throw cancelledError()
      cipher
    }
  }

  @RequiresApi(Build.VERSION_CODES.R)
  private suspend fun prompt(activity: Activity, reason: String, cipher: Cipher?): Cipher? =
    suspendCancellableCoroutine { continuation ->
      val prompt = BiometricPrompt.Builder(activity)
        .setTitle(reason)
        .setAllowedAuthenticators(Authenticators.BIOMETRIC_STRONG or Authenticators.DEVICE_CREDENTIAL)
        .setConfirmationRequired(false)
        .build()
      val callback = object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          if (continuation.isActive) continuation.resume(result.cryptoObject?.cipher)
        }

        override fun onAuthenticationError(code: Int, message: CharSequence) {
          val error = when (code) {
            BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED,
            BiometricPrompt.BIOMETRIC_ERROR_CANCELED -> cancelledError()
            else -> VaultException("ERR_VAULT_AUTHENTICATION", message.toString())
          }
          if (continuation.isActive) continuation.resumeWithException(error)
        }
      }
      val signal = CancellationSignal()
      continuation.invokeOnCancellation { signal.cancel() }
      if (cipher == null) {
        prompt.authenticate(signal, activity.mainExecutor, callback)
      } else {
        prompt.authenticate(BiometricPrompt.CryptoObject(cipher), signal, activity.mainExecutor, callback)
      }
    }

  /** The screen lock page of Android 10 and older. It also accepts an enrolled fingerprint. */
  object ScreenLock : AppContextActivityResultContract<String, Boolean> {
    @Suppress("DEPRECATION") // The replacement needs Android 11.
    override fun createIntent(context: Context, input: String): Intent =
      requireNotNull(keyguard(context).createConfirmDeviceCredentialIntent(input, null)) {
        "The phone has no screen lock"
      }

    override fun parseResult(input: String, resultCode: Int, intent: Intent?) =
      resultCode == Activity.RESULT_OK
  }

  private fun keyguard(context: Context) =
    context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
}
